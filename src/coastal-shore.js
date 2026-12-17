// All local bearings are measured from the bridge (+Z). Both the foam and the
// rock skirt sample this contour at the waterline, including the narrow inlet.
const tau = 2*Math.PI;
export function bankRadius(a,half) {
  return half/Math.max(Math.abs(Math.sin(a)),Math.abs(Math.cos(a)));
}
export function shoreline(a,half,dock=false) {
  const bank=bankRadius(a,half);
  if (dock) return bank+.24+.09*Math.sin(7*a);
  const cove = .36*Math.sin(3*a+.72)+.21*Math.cos(5*a-1)+.15*Math.sin(9*a+1)+.055*Math.cos(23*a);
  const inlet = Math.min(1,(1-Math.cos(a))*14);
  const extra = Math.max(.33,half*(1.36+cove*.44)-bank);
  const spur = Math.max(0,Math.cos(a))**5 * (.8+.44*Math.sin(13*a+1));
  return bank+.18+(extra+spur)*(.09+.91*inlet);
}

// One channel, one fetch per sea fragment. Radii are metres / 16, stored
// at the centre of each texel so wrapping interpolates across the seam.
export function tidalProfile(size) {
  const line = new Uint8Array(256);
  for (let i=0;i<line.length;i++) line[i]=Math.round(shoreline(tau*(i+.5)/line.length,size*.5)*255/16);
  return line;
}
