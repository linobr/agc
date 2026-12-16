import { matchesImage } from '../scripts/vision/texture-glb.mjs';

export const browserTextureSupported = () => !!(window.isSecureContext && window.Worker &&
  window.WebAssembly && window.OffscreenCanvas && window.createImageBitmap &&
  OffscreenCanvas.prototype.convertToBlob && crypto.subtle);

// Some browsers apply EXIF transforms even with imageOrientation:'none'.
// A mirror or 180° turn keeps the original dimensions but changes the UVs.
// Read just the primary TIFF directory, never thumbnails or nested pointers.
function checkOrientation(bytes) {
  const fail = () => { throw Error('Use a texture with normal orientation. Apply any EXIF rotation or mirroring before export.'); };
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (view.byteLength < 10) fail();
  const order = view.getUint16(0), le = order === 0x4949;
  if ((!le && order !== 0x4d4d) || view.getUint16(2,le) !== 42) fail();
  const ifd = view.getUint32(4,le);
  if (ifd < 8 || ifd + 2 > view.byteLength) fail();
  const entries = view.getUint16(ifd,le);
  if (ifd + 2 + entries*12 > view.byteLength) fail();
  for (let n=0;n<entries;n++) {
    const at = ifd + 2 + n*12;
    if (view.getUint16(at,le) !== 0x0112) continue;
    if (view.getUint16(at+2,le)!==3 || view.getUint32(at+4,le)!==1 || view.getUint16(at+8,le)!==1) fail();
  }
}

// Check image dimensions before allocating canvases. Accept only a single
// 8-bit JPEG or PNG per embedded texture, within the exporter's size budget.
export function textureDimensions(data,format,touch = globalThis.navigator?.maxTouchPoints > 0) {
  const fail = () => { throw Error('Use an embedded 8-bit JPEG or PNG up to 8192 pixels per side.'); };
  if (!matchesImage(data,format) || data.length<24) fail();
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  let width,height;
  if (format==='png') {
    if (view.getUint32(8)!==13 || view.getUint32(12)!==0x49484452 || data[24]!==8) fail();
    width=view.getUint32(16); height=view.getUint32(20);
    for (let i=8;i+12<=data.length;) {
      const kind=view.getUint32(i+4), end=i+8+view.getUint32(i);
      if (end+4>data.length) fail();
      if (kind===0x6163544c) fail();
      if (kind===0x65584966) checkOrientation(data.subarray(i+8,end)); // eXIf
      if (kind===0x49454e44) break;
      i=end+4;
    }
  } else {
    let i=2;
    while (i+3<data.length && data[i]===0xff) {
      while(data[i]===0xff) i++;
      const type=data[i++];
      if (type===0xda || type===0xd9) break;
      if (i+2>data.length) fail();
      const length=view.getUint16(i);
      if (length<2 || length+i>data.length) fail();
      if (type===0xe1 && length>=8 && view.getUint32(i+2)===0x45786966 && view.getUint16(i+6)===0)
        checkOrientation(data.subarray(i+8,i+length)); // APP1 Exif
      if (type>=0xc0 && type<=0xc2) {
        if (length<8 || width || data[i+2]!==8) fail();
        height=view.getUint16(i+3); width=view.getUint16(i+5);
      }
      i+=length;
    }
  }
  if (!width || !height || width>8192 || height>8192) fail();
  const scale = width<=4096 && height<=4096 ? 2 : 1;
  if (touch && width*height*scale*scale > 16777216)
    throw Error('This texture needs too much memory on a touch device. Try AGC Local or a desktop browser.');
  return {width,height,scale};
}

export function browserTexture(signal, progress) {
  let worker, rejectActive;
  function dispose() {
    worker?.terminate();
    worker=null;
    rejectActive?.(new DOMException('Cancelled','AbortError'));
    signal.removeEventListener('abort',dispose);
  }
  signal.addEventListener('abort',dispose,{once:true});
  return {
    dispose,
    enhance(bytes,format) {
      signal.throwIfAborted();
      const dimensions=textureDimensions(bytes,format);
      worker ||= new Worker(new URL('./browser-texture.worker.js',import.meta.url),{type:'module'});
      return new Promise((resolve,reject)=>{
        rejectActive=reject;
        worker.onmessage=({data})=>{
          if (Number.isFinite(data.percent)) return progress(data.percent);
          rejectActive=null;
          if (data.error) return reject(Error(data.error));
          resolve(data.result);
        };
        worker.onerror=()=>reject(Error('Texture worker stopped. Try a smaller scan or use AGC Local.'));
        const image=new Uint8Array(bytes);
        worker.postMessage({bytes:image,format,dimensions},[image.buffer]);
      });
    },
  };
}
