import * as T from 'three';

// Fixed day and moonlight preserve saved scenes. The two-minute cycle starts
// from the project's lighting and stops while outside animation is paused.
export function daylight(elapsed, time, night) {
  if (time==='sunset') return {dark:.08, amber:1};
  if (time!=='cycle') return {dark:night?1:0,amber:0};
  const altitude=Math.cos(elapsed*Math.PI/60)*(night?-1:1);
  return {dark:1-T.MathUtils.smoothstep(altitude,-.35,.12),
    amber:1-T.MathUtils.smoothstep(Math.abs(altitude-.06),.015,.48)};
}

export function detailLevel(quality, touch, software) {
  const tier=software ? 'low' : !quality || quality==='auto' ? touch ? 'medium' : 'high' : quality;
  const low=tier==='low', mobile=low||tier==='medium', ultra=tier==='ultra';
  return { mobile, software, low, ultra, shadowSize:low?512:mobile?1024:ultra?3072:2048,
    pixels:software?512*288:low?960*540:mobile?1440*900:Infinity };
}

export function climate({sun,night,weather,time,shadowSize,size,landing}) {
  const sky = new T.HemisphereLight(), key = new T.DirectionalLight(), fill = new T.DirectionalLight();
  fill.position.set(-.8,.46,.92);
  const radius = Math.max(10,(landing || size/2+10)/2+size/4+3);
  key.target.position.z = radius - size/2 - 2;
  key.castShadow=true;
  const shadow = key.shadow;
  shadow.mapSize.setScalar(shadowSize);
  Object.assign(shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius,near:1,far:86});
  shadow.camera.updateProjectionMatrix();
  shadow.bias=-.00019;
  shadow.normalBias=.022;
  shadow.autoUpdate=false;
  const damp=weather==='rain' ? .86 : weather==='mist' ? .55 : 0;
  const mist=new T.Color(), tmp=new T.Color(), cached=new T.Vector3();
  const density=weather==='rain' ? .022 : weather==='mist' ? .032 : .0075;
  const fog=new T.FogExp2(mist,density);
  let last=-1, state;
  function update(t) {
    if(last>=0 && (time!=='cycle'||(t>=last && t-last<1/15))) return state;
    last=t;
    state=daylight(t,time,night);
    const {dark,amber}=state;
    const warmth=amber*(1-damp);
    const mix=(color,day,evening,moon)=>color.set(day).lerp(tmp.set(evening),warmth).lerp(tmp.set(moon),dark);
    mix(mist,0x9acee6,0xffb277,0x415984).lerp(tmp.set(0x94a9b3),damp*(1-dark*.87));
    fog.color.copy(mist);
    mix(sky.color,0xc5e3ff,0xffc2b0,0x8da1ff);
    mix(sky.groundColor,0xd6ba97,0xc77864,0x705b9c);
    sky.intensity=(1.36-.23*warmth-.38*dark)*(1+.24*damp);
    mix(key.color,0xffecc4,0xff9b50,0x9ecbff);
    key.intensity=(3.52-2.27*dark)*(1-damp*.86);
    mix(fill.color,0xc4e1ff,0xd4abed,0xaa84f5);
    fill.intensity=.71-.1*dark;
    sun.set(.72-.39*amber-.58*dark,.83-.68*amber-.62*dark,-.65-.35*Math.max(amber,dark));
    sun.y=Math.max(.12,sun.y);
    sun.normalize();
    // Cache shadows between small steps of the moving sun. The walking
    // avatar has its own contact shadow and does not invalidate this map.
    if (cached.distanceToSquared(sun)>.000016) {
      cached.copy(sun);
      key.position.copy(key.target.position).addScaledVector(sun,42);
      shadow.needsUpdate=true;
    }
    return state;
  }
  update(0);
  return {key,lights:[sky,key,key.target,fill],update,fog,mist,density,damp};
}
