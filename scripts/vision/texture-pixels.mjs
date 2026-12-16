// Shared local ESPCN processing. Model source and license are in docs/texture.md.
export const url = 'https://huggingface.co/onnxmodelzoo/super-resolution-10/resolve/395472c4b6b92f788357237983d83fd913cfe7e3/super-resolution-10.onnx';
export const checksum = '85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e';
export const modelSize = 240078;
export const pixels = 8192 * 8192;
const tile = 224, halo = 8, core = tile-2*halo, out = tile*3;

function luma(data,i) {
  return .299*data[i] + .587*data[i+1] + .114*data[i+2];
}

// The model operates on 224x224 Y tiles. Discard the halo so the convolution
// never sees an artificial edge between neighbouring tiles.
export async function processTiles(ort, session, rgb, colour, width, height, scale, progress, channels = scale === 1 ? 4 : 3) {
  const tensor = new ort.Tensor('float32', new Float32Array(tile*tile), [1,1,tile,tile]);
  // Large maps are processed in place. Cache one source band, carrying the
  // untouched halo forward before overwriting any pixels in the next band.
  const band = new Float32Array(width*tile);
  for (let top=0; top<height; top+=core) {
    if (top) band.copyWithin(0,core*width);
    for (let y=top ? 2*halo : 0; y<tile; y++) {
      const row = Math.max(0,Math.min(height-1,top+y-halo))*width;
      for (let x=0; x<width; x++) band[y*width+x] = luma(rgb,channels*(row+x))/255;
    }
    for (let left=0; left<width; left+=core) {
      for (let y=0; y<tile; y++) {
        for (let x=0; x<tile; x++) {
          const col = Math.max(0,Math.min(width-1,left+x-halo));
          tensor.data[y*tile+x] = band[y*width+col];
        }
      }
      const { output } = await session.run({input:tensor});
      const values = output.data;
      if (values.length !== out*out) throw Error('Unexpected super-resolution dimensions.');
      // Sample the 3x luma prediction at the chosen pixel centres. Apply a
      // bounded luma residual to the cubic colour image, leaving alpha alone.
      for (let y=0;y<scale*Math.min(core,height-top);y++) {
        const sy = 3*halo + (y+.5)*3/scale-.5, iy = Math.floor(sy), fy = sy-iy;
        for (let x=0;x<scale*Math.min(core,width-left);x++) {
          const sx = 3*halo + (x+.5)*3/scale-.5, ix = Math.floor(sx), fx = sx-ix;
          const k = iy*out+ix;
          const y0 = values[k]*(1-fx) + values[k+1]*fx;
          const y1 = values[k+out]*(1-fx) + values[k+out+1]*fx;
          const Y = 255*(y0*(1-fy)+y1*fy);
          if (!Number.isFinite(Y)) throw Error('Invalid brightness output.');
          const i = ((scale*top+y)*scale*width+scale*left+x)*4;
          const delta = Math.round(Math.max(-24, Math.min(24, .75*(Y-luma(colour,i)))));
          for (let c=0;c<3;c++) colour[i+c] = Math.max(0,Math.min(255,colour[i+c]+delta));
        }
      }
      output.dispose();
    }
    progress?.(Math.min(1,(top+core)/height));
  }
  tensor.dispose();
}
