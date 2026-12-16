import { enhanceGLB, maxSource } from '../scripts/vision/texture-glb.mjs';
import { browserTextureSupported, browserTexture } from './browser-texture.js';
import { localEditor } from './scan-views.js';

const path = '/agc/api/vision/texture';
const $ = id => document.getElementById(id);
const setup = 'Run Set up scan AI in AGC Local, then try again.';

export function textureEditor(getModel, download) {
  const local=localEditor(), canRun=browserTextureSupported();
  if (!local && !canRun) return () => {};
  const fallback=$('textureInBrowser'), info=$('textureBrowserInfo');
  info.hidden=local;
  const button = $('textureSave'), status = $('textureStatus');
  const label = button.textContent;
  let job;
  $('aiTexture').hidden=false;
  function cancel() {
    job?.controller.abort();
    job=null;
    button.textContent=label;
    status.textContent='';
    fallback.hidden=true;
    info.hidden=local;
  }
  window.addEventListener('pagehide',cancel);
  button.onclick = () => run(!local);
  fallback.onclick = () => run(true);
  async function run(browser) {
    if (job) return cancel();
    const model = getModel();
    if (!model || !model.source) return;
    if (model.source.byteLength>maxSource) {
      status.textContent='Choose a textured GLB up to 128 MiB.';
      return;
    }
    const own = job = {model,controller:new AbortController()};
    const options = { signal:own.controller.signal, credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer' };
    fallback.hidden=true;
    button.textContent='Cancel texture copy';
    status.textContent=browser?'Preparing browser processing…':'Checking local texture model…';
    try {
      if (!browser) {
        const ready=await fetch(path,options);
        if (!ready.ok || !(await ready.json()).available) throw Error(setup);
      }
      const data = model.exportScanBytes || await model.exportScanFile.arrayBuffer();
      options.signal.throwIfAborted();
      let count=0;
      if (browser) own.worker=browserTexture(options.signal,percent=>{
        if (job===own) status.textContent='Enhancing texture '+count+' in your browser · '+percent+'%';
      });
      const result=await enhanceGLB(new Uint8Array(data),async (bytes,format)=>{
        status.textContent='Enhancing texture '+(++count)+' on this computer. Large textures may take a minute.';
        if (browser) return own.worker.enhance(bytes,format);
        // Send only the encoded image slice to this local editor, never its
        // underlying GLB buffer, file name, scene metadata or prompt.
        const type='image/'+format;
        const response=await fetch(path,{...options,method:'POST',headers:{'Content-Type':type},body:bytes});
        if (response.status===429) throw Error('Another analysis is running. Try again when it finishes.');
        if (response.status===503) throw Error(setup);
        if (!response.ok || response.headers.get('Content-Type')!==type)
          throw Error('Could not enhance this image. Use an embedded JPEG or PNG up to 8192 pixels per side.');
        return new Uint8Array(await response.arrayBuffer());
      });
      if (own!==job || model!==getModel()) return;
      download(new Blob([result],{type:'model/gltf-binary'}),model.source.fileName.replace(/\.glb$/i,'')+'-enhanced.glb');
      status.textContent='Copy ready. Import it in a new scene to compare. Existing projects still use the original.';
    } catch (error) {
      if (own===job) {
        status.textContent=error.message || setup;
        if (!browser && canRun) fallback.hidden=info.hidden=false;
      }
    } finally {
      own.worker?.dispose();
      if (own===job) { button.textContent=label; job=null; }
    }
  };
  let last;
  return model => {
    if (last!==model) { cancel(); last=model; }
    button.disabled=!model?.exportScanBytes && !model?.exportScanFile;
  };
}
