import { containsKey } from './prompt-plan.mjs';
import { validateItemGLB } from './item-glb.js';
import { MAX_PROJECT_BYTES } from './project.js';
import { itemText } from './item-model.js';
import { itemArchive } from './playable-export.js';

const $=id=>document.getElementById(id);
const glbBlob=bytes=>new Blob([bytes],{type:'model/gltf-binary'});

export function itemLabel(input) {
  const text=input.trim();
  if (!text || text.length>65 || containsKey(text)) throw Error('Choose a short item name without credentials.');
  return text;
}

// Separate from drafts. Resolve only on transaction completion, including
// quota errors that can occur after a successful put.
function storage(operation) {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('agc-my-items',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('items',{keyPath:'id'});
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      try {
        const tx=db.transaction('items','readwrite');
        const result=operation(tx.objectStore('items'));
        tx.oncomplete=()=>resolve(result.result);
        tx.onabort=()=>reject(tx.error);
      } catch(error) {reject(error);}
      finally {db.close();}
    };
  }).catch(()=>{throw Error('Browser storage is unavailable or full. Export a GLB instead.');});
}

export function saveItem(item) {
  validateItemGLB(item.bytes);
  return storage(store=>store.add({...item,id:crypto.randomUUID(),saved:Date.now()}));
}

function image(label, bytes, css='') {
  const node=new Image();
  node.alt=label;
  node.className=css;
  node.src='data:image/png;base64,'+itemText(bytes);
  return node;
}

function textures(bytes) {
  const json=validateItemGLB(bytes);
  const start=28+new DataView(bytes.buffer,bytes.byteOffset).getUint32(12,true);
  return (json.images||[]).map(({bufferView},i)=>{
    const {byteOffset,byteLength}=json.bufferViews[bufferView];
    return image('Object texture '+(i+1),bytes.subarray(start+byteOffset,start+byteOffset+byteLength),'item-atlas');
  });
}

function sharePanel(item,download) {
  const details=document.createElement('details');
  // No server integration. Always request a fresh approval for this one
  // object. Never enumerate local objects into the public catalogue.
  details.innerHTML=`<summary>Prepare a library copy</summary>
    <p>Local ZIP only. Inspect the object textures below. If you see room details, trim the item again.</p>
    <div class="texture-review"></div>
    <label>Source or credit<input class="source" maxlength="120" placeholder="Creator and source" autocomplete="off"></label>
    <label>Licence<select class="licence"><option value="">Choose a licence</option><option>CC0-1.0</option><option>CC-BY-4.0</option></select></label>
    <label><input type="checkbox"> I own the rights and approve only this item and its textures for sharing.</label>
    <button disabled>Download library ZIP</button><p role="status"></p>`;
  const source=details.querySelector('.source'), licence=details.querySelector('.licence');
  const consent=details.querySelector('input[type=checkbox]'), submit=details.querySelector('button');
  const status=details.querySelector('[role=status]');
  function reset() { consent.checked=false;submit.disabled=true; }
  details.ontoggle=()=>{
    reset();
    if(details.open) {
      const review=details.querySelector('.texture-review');
      const images=textures(item.bytes);
      review.replaceChildren(...(images.length?images:['Material colours only.']));
    }
  };
  source.oninput=licence.onchange=reset;
  consent.onchange=()=>{submit.disabled=!(source.value.trim() && licence.value && consent.checked);};
  submit.onclick=()=>{
    const credit=source.value.trim();
    if(!credit || !licence.value || !consent.checked || submit.disabled) return;
    reset();
    if(containsKey(credit)) {status.textContent='Remove credentials from the credit.';return;}
    validateItemGLB(item.bytes);
    const meta={format:'agc-library-item',version:1,name:itemLabel(item.label),source:credit,license:licence.value,
      preview:'preview.png',model:'item.glb',unit:'m',underside:item.base};
    download(itemArchive(item.bytes,item.preview,meta),'library-item.zip');
    status.textContent='One local copy prepared. Nothing was uploaded.';
  };
  return details;
}

export function initShelf({insert,download}) {
  const dialog=$('itemShelf'), list=$('shelfList'), status=$('shelfStatus');
  let pending=false;
  function show(text,problem=false) {
    status.classList.toggle('problem',problem);
    status.textContent=text;
  }
  function card(item,canPlace) {
    validateItemGLB(item.bytes);
    const row=document.createElement('article');
    const title=document.createElement('strong'), meta=document.createElement('p');
    title.textContent=itemLabel(item.label);
    meta.textContent=item.dimensions+' · '+item.base;
    const actions=document.createElement('div');
    actions.className='studio-row';
    const use=document.createElement('button'), save=document.createElement('button'), remove=document.createElement('button');
    use.className='primary-button';
    use.textContent='Place in scene';
    if(Math.ceil(item.bytes.length/3)*4>=MAX_PROJECT_BYTES) {
      use.hidden=true;
      meta.textContent+=' · Export only. Trim the item to fit a 2 MiB project.';
    } else use.hidden=!canPlace;
    use.onclick=async()=>{
      if(pending) return;
      pending=use.disabled=true;
      try {
        await insert({label:item.label,glb:itemText(item.bytes)});
        dialog.close();
      } catch(error) {show(error.message,true); status.scrollIntoView({block:'nearest'});}
      finally {pending=use.disabled=false;}
    };
    save.textContent='Export GLB';
    save.onclick=()=>download(glbBlob(item.bytes),'item.glb');
    remove.textContent='Remove';
    remove.onclick=async()=>{
      if(pending || !confirm('Remove this item from this browser? Copies in saved projects stay available.')) return;
      try {await storage(store=>store.delete(item.id));row.remove();show('Item removed.');}
      catch(error) {show(error.message,true);}
    };
    if(!use.hidden) actions.append(use);
    actions.append(save,remove);
    row.append(image('Preview of '+item.label,item.preview),title,meta,actions,sharePanel(item,download));
    return row;
  }
  $('shelfClose').onclick=()=>dialog.close();
  dialog.onclose=()=>list.replaceChildren();
  // A tap can blur the composer before click. Give the modal the right
  // return target for both Close and Escape, including after rotation.
  const welcome=$('welcomeShelf'), field=$('firstIdea');
  let selection;
  welcome.onpointerdown=()=>{
    selection=document.activeElement===field
      ? [field.selectionStart,field.selectionEnd,field.selectionDirection] : null;
  };
  welcome.onpointercancel=()=>{selection=null;};
  welcome.onclick=$('openShelf').onclick=async event=>{
    const canPlace=event.currentTarget.id==='openShelf';
    if(!canPlace && welcome.closest('.intro-actions')) {
      const range=event.detail && selection;
      selection=null;
      if(range) {
        field.focus({preventScroll:true});
        dialog.addEventListener('close',()=>{
          if(!dialog.open && document.activeElement===field) field.setSelectionRange(...range);
        },{once:true});
      } else welcome.focus({preventScroll:true});
    }
    list.replaceChildren();
    show('Loading…');
    dialog.showModal();
    try {
      const items=await storage(store=>store.getAll());
      if(!dialog.open) return;
      show(items.length ? (canPlace?'':'Create a game and choose Keep editing, or open a project. Then tap My items → Place in scene.') :
        'Import a model. Choose Scan items, tap an object, then select Refine 3D item.');
      for(const item of items.sort((a,b)=>b.saved-a.saved)) {
        try {list.append(card(item,canPlace));} catch {show('A damaged item could not be opened.',true);}
      }
    } catch(error) {show(error.message,true);}
  };
}
