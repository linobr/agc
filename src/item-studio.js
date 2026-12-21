import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { suggestItem, cutItem } from './item-selection.js';
import { MAX_PROJECT_BYTES } from './project.js';
import { addUnderside, alignUnderside } from './item-underside.js';
import { encodeItemGLB, validateItemGLB } from './item-glb.js';
import { initShelf, saveItem, itemLabel } from './item-shelf.js';
import './item-studio.css';

const $=id=>document.getElementById(id);
const mm=x=>Number((x*1000).toFixed(3));
const planes=[
  ['Left','min','x'],['Right','max','x'],['Back','min','z'],['Front','max','z'],
  ['Cut plane','min','y'],['Top','max','y'],
];

function viewer(canvas) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
  const scene=new T.Scene(), camera=new T.OrthographicCamera();
  const controls=new OrbitControls(camera,canvas);
  controls.enablePan=false;
  controls.minZoom=.6;
  controls.maxZoom=8;
  const lamp=new T.DirectionalLight(0xfff6eb,2);
  lamp.position.set(1,3,2);
  scene.add(new T.HemisphereLight(0xffffff,0xe9edff,2.2),lamp);
  renderer.setClearColor(0xe6efeb);
  let target=new T.Vector3(), span=1;
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return;
    const ratio=w/h, factor=Math.min(devicePixelRatio||1,2);
    renderer.setSize(w*factor,h*factor,false);
    camera.top=span*.68*Math.max(1,1/ratio);
    camera.right=camera.top*ratio;
    camera.left=-camera.right;
    camera.bottom=-camera.top;
    camera.near=span*.01;
    camera.far=span*12;
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }
  function frame(direction) {
    camera.position.copy(direction).normalize().multiplyScalar(span*3).add(target);
    camera.zoom=1;
    controls.target.copy(target);
    controls.update();
    draw();
  }
  controls.addEventListener('change',draw);
  new ResizeObserver(draw).observe(canvas);
  async function thumbnail(model) {
    // Capture only the decoded standalone geometry, never the original scan
    // or the editor (even if the user's camera was inside the model).
    const isolated=new T.Scene(), cam=new T.OrthographicCamera(-1,1,1,-1,.01,20);
    const box=new T.Box3().setFromObject(model,true);
    const centre=box.getCenter(new T.Vector3()), radius=box.getSize(new T.Vector3()).length()/2;
    const group=new T.Group();
    model.position.sub(centre);
    group.scale.setScalar(.94/radius);
    group.add(model);
    isolated.add(group,lamp.clone(),new T.HemisphereLight(0xffffff,0xe9edff,2));
    cam.position.set(.4,3,1.4);cam.lookAt(0,0,0);
    renderer.setSize(256,256,false);
    renderer.render(isolated,cam);
    const blob=new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    draw();
    return new Uint8Array(await (await blob).arrayBuffer());
  }
  return {scene,draw,frame,thumbnail,
    start(bounds,pivot) {
      target=bounds.getCenter(new T.Vector3()).sub(pivot);
      span=Math.max(...bounds.getSize(new T.Vector3()).toArray());
      frame(new T.Vector3(.4,2,1));
    },
  };
}

function number(parent,label,id,step=.1) {
  const field=document.createElement('label'),input=document.createElement('input');
  input.id=id;
  input.type='number';input.step=step;input.value=0;
  field.append(label,input);
  parent.append(field);
  return input;
}

export function initItemStudio({decodeGLB,cleanNode,insert,download}) {
  initShelf({insert,download});
  const dialog=$('itemStudio'), status=$('studioNote'), base=$('studioBase');
  const save=$('studioSave'), downloadButton=$('studioExport');
  const inputs=[],origin={},fit={};
  let view, state;
  function note(text,problem=false) {
    status.textContent=text;
    status.classList.toggle('problem',problem);
  }
  function release(s) {
    if (!s) return;
    if(s.mesh) {
      view.scene.remove(s.mesh);
      s.mesh.geometry.dispose();
      if(s.mesh.userData.underside?.mode==='generated') s.mesh.material.at(-1).dispose();
      s.mesh=null;
    }
    if(s.guides) {view.scene.remove(s.guides);cleanNode(s.guides);s.guides=null;}
  }
  function end() {
    release(state);
    if(state?.second) {
      state.second.geometry.dispose();
      cleanNode(state.other);
    }
    state=null;
    $('studioFile').value='';
  }
  dialog.onclose=()=>{if(!dialog.open) end();};
  $('studioClose').onclick=()=>dialog.close();
  $('studioTop').onclick=()=>view.frame(new T.Vector3(0,1,.0001));
  $('studioOrbit').onclick=()=>view.frame(new T.Vector3(.4,2,1));
  $('studioBottom').onclick=()=>view.frame(new T.Vector3(0,-1,.0001));
  $('studioEdges').onchange=()=>{
    if(state?.guides) state.guides.visible=$('studioEdges').checked;
    view.draw();
  };
  function refresh(){
    const s=state;
    if(!s || s.busy) return;
    release(s);
    downloadButton.disabled=save.disabled=true;
    $('studioSize').textContent='';
    $('studioAlign').hidden=base.value!=='second';
    const {selection}=s;
    let cut;
    try {
      const bounds=selection.bounds.clone(),pivot=selection.pivot.clone();
      for(const {input,end,axis} of inputs) {
        if(!input.validity.valid || !Number.isFinite(input.valueAsNumber)) throw Error('Choose a trim value within the selection.');
        bounds[end][axis]+=(end==='min'?1:-1)*input.valueAsNumber/1000;
      }
      if(bounds.isEmpty()) throw Error('Edges overlap. Reset the cut or reduce the trim.');
      for(const [key,input] of Object.entries(origin)) {
        if(!Number.isFinite(input.valueAsNumber)) throw Error('Enter a pivot offset in millimetres.');
        pivot[key]+=input.valueAsNumber/1000;
      }
      if(!bounds.containsPoint(pivot)) throw Error('Keep the pivot inside the cut.');
      cut=cutItem(selection,bounds,pivot);
      let model=cut;
      if(base.value==='cap') model=addUnderside(cut);
      if(base.value==='second'){
        if(!s.second) throw Error('Choose a flipped scan with the same side edge.');
        const offsets={};
        for(const [k,input] of Object.entries(fit)) {
          if(!Number.isFinite(input.valueAsNumber)) throw Error('Enter a numeric alignment adjustment.');
          offsets[k]=input.valueAsNumber/(k==='yaw'?1:1000);
        }
        model=alignUnderside(cut,s.second,offsets);
      }
      s.mesh=model;
      const g=model.geometry;
      g.computeBoundingBox();
      const box=g.boundingBox;
      const dim=box.getSize(new T.Vector3());
      s.dimensions=dim.toArray().map(v=>mm(v).toFixed(1)).join(' × ')+' mm';
      const aligned=model.userData.underside;
      s.base=base.value==='cap'?'Generated underside':base.value==='second'?'Second scan':'As scanned';
      const guides=s.guides=new T.Group();
      const outline=new T.LineSegments(new T.EdgesGeometry(g,35),new T.LineBasicMaterial({color:0xf09b25,depthTest:false,transparent:true,opacity:.86}));
      const helper=new T.Box3Helper(box.clone(),0x995011);
      const marker=new T.Mesh(new T.SphereGeometry(dim.length()*.015),new T.MeshBasicMaterial({color:0x1b69f7,depthTest:false,transparent:true}));
      marker.renderOrder=3;
      guides.add(outline,helper,marker);
      guides.visible=$('studioEdges').checked;
      view.scene.add(model,guides);
      $('studioSize').textContent=s.dimensions+' · '+g.attributes.position.count/3+' triangles';
      note(base.value==='second'?'Aligned · '+aligned.yaw.toFixed(1)+'° · seam correction '+mm(aligned.error)+' mm':
        base.value==='cap'?'Generated underside · flat fill, not measured.':
        (!pivot.equals(selection.pivot)?'Manual pivot. ':selection.hasBearing?'Pivot at opening centre. ':'Pivot at selection centre. ')+'Drag to orbit. Verify the orange edges.');
      save.disabled=downloadButton.disabled=false;
    } catch(error) {release(s);note(error.message,true);}
    finally {if(cut && cut!==s.mesh) cut.geometry.dispose();view.draw();}
  }
  for(const [label,end,axis] of planes) {
    const input=number($('studioCrop'),label,'trim'+end+axis,'any');
    const range=document.createElement('input');
    range.type='range';range.min=input.min=0;range.step=.1;
    range.setAttribute('aria-label',label+' trim');
    input.setAttribute('aria-label',label+' in mm');
    input.before(range);
    input.oninput=()=>{range.value=input.value;refresh();};
    range.oninput=()=>{input.value=range.value;refresh();};
    inputs.push({input,range,end,axis});
  }
  for(const key of ['x','y','z']) {
    origin[key]=number($('studioPivot'),key.toUpperCase()+' mm','origin'+key);
    origin[key].oninput=refresh;
  }
  for(const key of ['yaw','x','y','z']) {
    fit[key]=number($('studioFit'),key==='yaw'?'Yaw °':key.toUpperCase()+' mm','fit'+key);
    fit[key].oninput=refresh;
  }
  base.onchange=refresh;
  $('studioReset').onclick=()=>{
    for(const {input,range} of inputs) range.value=input.value=0;
    for(const el of [...Object.values(origin),...Object.values(fit)]) el.value=0;
    refresh();
  };
  function lock(s,value) {
    s.busy=value;
    for(const control of dialog.querySelectorAll('input,button,select')) control.disabled=value;
    if(!value) downloadButton.disabled=save.disabled=!s.mesh;
  }
  dialog.oncancel=e=>{if(state?.busy) e.preventDefault();};
  $('studioFile').onchange=async event=>{
    const s=state,file=event.target.files[0];
    event.target.value='';
    if(!file||!s||s.busy) return;
    lock(s,true);
    let other;
    try {
      if(s.other) {cleanNode(s.other);s.other=null;s.second.geometry.dispose();s.second=null;}
      if(!/\.glb$/i.test(file.name)||file.size>32*1024*1024) throw Error('Use a flipped GLB up to 32 MiB.');
      other=await decodeGLB(await file.arrayBuffer());
      if(s!==state) return cleanNode(other);
      s.second=cutItem(suggestItem(other));
      s.other=other;
      for(const el of Object.values(fit)) el.value=0;
      lock(s,false);
      refresh();
    } catch(error) {
      if(other) cleanNode(other);
      if(s===state) {lock(s,false);refresh();note(error.message,true);}
    }
  };
  async function output(storing) {
    const s=state;
    if(!s?.mesh || s.busy) return;
    lock(s,true);
    try {
      const label=itemLabel($('studioName').value);
      note('Preparing object textures…');
      const bytes=await encodeItemGLB(s.mesh);
      validateItemGLB(bytes);
      if(!storing) {
        download(new Blob([bytes],{type:'model/gltf-binary'}),'item.glb');
        note('Standalone GLB ready · '+s.base+'.');
        return;
      }
      const model=await decodeGLB(bytes.buffer);
      try {
        const preview=await view.thumbnail(model);
        await saveItem({label,preview,bytes,dimensions:s.dimensions,base:s.base});
        note(Math.ceil(bytes.length/3)*4>=MAX_PROJECT_BYTES
          ? 'Saved to My items for export. Trim the cut before placing it in a 2 MiB project.'
          : 'Saved to My items in this browser. Open another project to use it.');
      } finally {cleanNode(model);}
    } catch(error) {note(error.message,true);}
    finally {if(s===state) lock(s,false);}
  }
  downloadButton.onclick=()=>output(false);
  save.onclick=()=>output(true);
  return (root,pick,name)=>{
    end();
    const selection=suggestItem(root,pick);
    view??=viewer($('studioCanvas'));
    state={selection};
    $('studioName').value=name||'Scanned item';
    $('studioPivotHint').textContent=(selection.hasBearing?'Opening centre detected. ':'Using the initial centre. ')+'Offsets in millimetres. Trimming leaves the pivot fixed.';
    $('studioEdges').checked=true;
    $('studioPivot').closest('details').open=false;
    base.value='original';
    const size=selection.bounds.getSize(new T.Vector3());
    for(const {input,range,axis} of inputs) input.max=range.max=Math.max(0,mm(size[axis])-.001);
    dialog.showModal();
    dialog.scrollTop=0;
    view.start(selection.bounds,selection.pivot);
    $('studioReset').click();
  };
}
