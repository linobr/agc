import * as T from 'three';
import { tidalProfile } from './coastal-shore.js';
import { createReflection } from './coastal-reflection.js';

// Seamless bands of value noise shared by the clouds, distant ripples and
// shallow water. Generate once per coast, without any network or image files.
export function noiseField(size, seed) {
  const samples = new Float32Array(size * size);
  let state = seed;
  for (let frequency = 4, weight = .48; frequency <= size; frequency *= 2, weight *= .55) {
    const grid = new Float32Array(frequency * frequency);
    for (let i = 0; i < grid.length; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      grid[i] = state / 4294967296;
    }
    const ratio = frequency / size;
    for (let y = 0; y < size; y++) {
      const j = Math.floor(y * ratio), fy = y * ratio - j, b = fy * fy * (3 - 2 * fy);
      const u = j * frequency, v = ((j + 1) % frequency) * frequency;
      for (let x = 0; x < size; x++) {
        const i = Math.floor(x * ratio), k = (i + 1) % frequency;
        const fx = x * ratio - i, a = fx * fx * (3 - 2 * fx);
        samples[y * size + x] += weight * ((grid[u+i] * (1-a) + grid[u+k] * a) * (1-b) +
          (grid[v+i] * (1-a) + grid[v+k] * a) * b);
      }
    }
  }
  return samples;
}

export function ripples() {
  const size = 256, field = noiseField(size, 9321);
  const data = new Uint8ClampedArray(size * size * 4);
  const at = (x, y) => field[(x & 255) + (y & 255) * size];
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const i = (x + y * size) * 4;
    data[i] = at(x,y) * 255;
    data[i+1] = 128 + 1050 * (at(x+1,y) - at(x-1,y));
    data[i+2] = 128 + 1050 * (at(x,y+1) - at(x,y-1));
    data[i+3] = 255;
  }
  const map = new T.DataTexture(new Uint8Array(data.buffer), size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

const shader = `
  uniform sampler2D swell;
  uniform float clockTime;
  uniform float dark;
  uniform float amber;
  uniform float damp;
  uniform float density;
  uniform vec3 sun;
  uniform vec3 mist;
  uniform float radius;
  varying vec3 localPos;
  varying vec3 viewRay;
  float noiseAt(vec2 p) { return texture2D(swell, p).r; }
`;
const finish = `
    gl_FragColor = vec4(color, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// The dome follows the eye. Clouds are sampled in a horizontal layer so their
// scale and the speed of drift taper off naturally towards the horizon.
export const sky = shader + `
  void main() {
    vec3 ray = normalize(viewRay);
    float h = max(0., ray.y);
    vec3 top = mix(vec3(.008,.122,.42), vec3(.003,.009,.054), dark);
    top=mix(top,vec3(.107,.081,.24),amber*(1.-dark));
    top=mix(top,mist*.5,damp);
    vec3 color = mix(mist, top, 1. - exp(-5.3*h));
    float glare = max(0.,dot(ray,sun));
    vec3 warm = mix(vec3(1.45,.91,.49),vec3(.32,.58,1.),dark);
    warm*=1.-damp*.94;
    color += warm*(.09*pow(glare,5.) + .55*pow(glare,50.) + amber*.56*exp(-h*7.));
    vec2 uv = ray.xz / (h+.11) * .116;
    uv.x += clockTime*.00165;
    float body = noiseAt(uv)*.70 + noiseAt(uv*2.31)*.23 + noiseAt(uv*6.9)*.07;
    float cloud = smoothstep(.604,.719,body+.157*damp) * smoothstep(.012,.13,h);
    float silver = smoothstep(.49,.64,noiseAt(uv + vec2(.009,-.012)));
    vec3 fluff = mix(vec3(.38,.53,.7),vec3(1.52,1.42,1.32),silver);
    fluff = mix(fluff,mix(vec3(.27,.16,.25),vec3(1.52,.67,.29),silver),amber);
    fluff *= 1.-.55*damp;
    color += warm*.18*smoothstep(.55,.61,body)*(1.-cloud)*smoothstep(.03,.2,h);
    color = mix(color, fluff * mix(vec3(1.),vec3(.047,.07,.135),dark),cloud*.92);
    color += warm*(.48*pow(glare,400.) + 4.0*smoothstep(.99972,.99986,glare))*(1.-cloud*.82);
    #ifdef TIDAL
      float sunAngle=length(ray-sun);
      // A narrow gold horizon against a smoke-blue strip of sky.
      color=mix(color,vec3(.044,.205,.325),smoothstep(.035,.47,h)*amber*.72*(1.-cloud));
      color+=vec3(.34,.087,.009)*exp(-h*8.)*amber;
      color=mix(color,vec3(2.,1.46,.61),1.-smoothstep(.026,.028,sunAngle));
    #endif
    if (dark > .5) {
      vec2 cell = ray.xz * 165. / (h+.35);
      float star = fract(sin(dot(floor(cell),vec2(34.5,12.3)))*8142.);
      color += vec3(.7,.87,1.) * dark * step(.995,star) * (1.-smoothstep(.02,.24,length(fract(cell)-.5))) * (1.-cloud)*smoothstep(.05,.4,h);
    }` + finish;

const ocean = shader + `
  uniform float landing;
  uniform float bridgeEnd;
  uniform sampler2D contour;
  #ifdef REFLECT_COAST
    uniform sampler2D reflectionMap;
    varying vec4 mirrorClip;
  #endif
  void main() {
    vec2 p = localPos.xz;
    float t = clockTime;
    float distanceToEye = length(viewRay);
    vec3 eye = -viewRay/distanceToEye;
    vec2 slope = texture2D(swell,p*vec2(.071,.14)+vec2(t*.011,0.)).gb - .5;
    slope += .56*(texture2D(swell,p.yx*vec2(.28,.16)-vec2(t*.016,-t*.009)).bg - .5);
    vec3 n = normalize(vec3(slope.x*.32,1.,slope.y*.33));
    float angle=atan(p.x,p.y+.00001)*.159154943;
    float coast=texture2D(contour,vec2(angle,.5)).r*16.;
    float shore=max(0.,length(p)-coast);
    if(landing>0.) shore = min(shore, length(max(abs(p-vec2(0.,landing))-1.8,0.)));
    float reef = noiseAt(p*.037) + .24 * noiseAt(p*.107);
    float depth = smoothstep(1.,19.,shore+6.*(reef-.57));
    vec3 lagoon = mix(vec3(.016,.59,.455),vec3(.002,.19,.265),smoothstep(.24,.94,reef));
    vec3 color = mix(lagoon,vec3(.002,.043,.14),depth);
    float lace = abs(noiseAt(p*.29 + .045*slope + t*.007) - noiseAt(p*.32 - t*.004));
    color += vec3(.18,.28,.21)*(1.-smoothstep(.0,.054,lace))*(1.-depth)*.41;
    color = mix(color,mist*.35,damp*.54);
    float fresnel = pow(1.-clamp(dot(n,eye),0.,1.),3.);
    color = mix(color, vec3(.112,.395,.61), fresnel*.64);
    color *= 1.+slope.y*.74;
    float bridgeShade = smoothstep(radius-.5,radius+.5,p.y) *
      (1.-smoothstep(.45,1.8,abs(p.x+1.05)));
    bridgeShade *= 1.-smoothstep(bridgeEnd-.13,bridgeEnd+1.26,p.y);
    color *= (1.-bridgeShade*.36) * (.49+.51*smoothstep(.0,2.,shore));
    float foam = noiseAt(p*.48+vec2(.0,t*.03));
    float breaker = .72 + .22*sin(t*1.64+reef*12.) + .92*(foam-.5);
    float froth = (1.-smoothstep(breaker-.35,breaker+.16,shore)) * smoothstep(.33,.63,foam);
    froth += (1.-smoothstep(.035,.17,abs(shore-breaker)))*.5;
    float swash = abs(shore-1.18-.45*sin(t*1.31+reef*6.)-.32*(foam-.5));
    froth += .61*(1.-smoothstep(.008,.14,swash))*smoothstep(.37,.65,foam);
    color = mix(color,vec3(.91,1.18,1.16),clamp(froth,0.,1.));
    color *= mix(vec3(1.),vec3(.095,.16,.32),dark);
    #ifdef REFLECT_COAST
      vec2 uv = .5 + .5 * mirrorClip.xy / max(mirrorClip.w,.0001);
      uv += vec2(slope.x,slope.y*1.8)*mix(.052,.115,depth);
      vec2 edgeFade = smoothstep(vec2(0.),vec2(.003),min(uv,1.-uv));
      vec3 reflected = texture2D(reflectionMap,uv).rgb;
      color = mix(color,reflected, (.105+.435*fresnel)*edgeFade.x*edgeFade.y*(1.-min(1.,froth)));
    #endif
    float sunDot = max(0.,dot(n, normalize(eye+sun)));
    color += mix(mix(vec3(1.,.96,.79),vec3(1.,.46,.125),amber),vec3(.25,.39,.75),dark)
       * (pow(sunDot,240.)*3.+.16*pow(sunDot,18.)+pow(sunDot,1100.)*4.)*(1.-damp);
    color *= mix(vec3(1.),vec3(.97,.58,.66),amber*.77);
    float haze = 1.-exp(-.5*density*density*distanceToEye*distanceToEye);
    color = mix(color,mist,haze);` + finish;

export function coastalAir({size, landing, night, sun, level, mobile, pieces, atmosphere}) {
  const group = new T.Group();
  const texture = ripples();
  const {mist,density,damp}=atmosphere;
  const contour=new T.DataTexture(tidalProfile(size),256,1,T.RedFormat);
  contour.wrapS=T.RepeatWrapping;
  contour.magFilter=contour.minFilter=T.LinearFilter;
  contour.needsUpdate=true;
  const uniforms = {
    clockTime: { value:0 }, dark: { value:night ? 1 : 0 }, sun: { value:sun },
    bridgeEnd:{value:size/2+pieces[0].scale[2]}, contour:{value:contour},
    density:{value:density},damp:{value:damp},amber:{value:0},
    radius: { value:size/2 }, landing: { value:landing }, mist:{ value:mist }, swell:{ value:texture },
  };
  const prefix = `varying vec3 localPos;
    varying vec3 viewRay;
    uniform float clockTime;
    void main() {
      localPos = position;`;
  const dome = new T.Mesh(new T.SphereGeometry(1,32,20), new T.ShaderMaterial({
    uniforms, side:T.BackSide, depthWrite:false,
    vertexShader:prefix+`
      viewRay = position;
      vec4 clip = projectionMatrix * vec4(mat3(viewMatrix * modelMatrix) * position,1.);
      gl_Position = clip.xyww;
    }`,
    fragmentShader:sky,
  }));
  // Draw at far depth after the opaque meshes to avoid shading the hidden sky.
  dome.frustumCulled = false;
  dome.renderOrder = 20;
  const steps = mobile ? 56 : 112;
  const grid = new T.PlaneGeometry(410,410,steps,steps).rotateX(-Math.PI/2);
  const a = grid.attributes.position;
  // Keep most of the wave vertices close to the island.
  for (let i=0; i<a.count; i++) {
    const curve = x => x * (.12+.88*Math.pow(x/205,2));
    a.setXYZ(i,curve(a.getX(i)),0,curve(a.getZ(i)));
  }
  const sea = new T.Mesh(grid,new T.ShaderMaterial({
    uniforms:{...uniforms},
    vertexShader:`
      #ifdef REFLECT_COAST
        uniform mat4 mirrorMatrix;
        varying vec4 mirrorClip;
      #endif
    `+prefix+`
      localPos.y += sin(position.x*1.3+clockTime)*.055+sin(position.z*.93+clockTime*1.45)*.043;
      vec4 world = modelMatrix*vec4(localPos,1.);
      #ifdef REFLECT_COAST
        mirrorClip = mirrorMatrix * modelMatrix * vec4(position,1.);
      #endif
      viewRay = (world.xyz-cameraPosition)*mat3(modelMatrix);
      gl_Position = projectionMatrix*viewMatrix*world;
    }`,
    fragmentShader:ocean,
  }));
  sea.position.y = level;
  group.add(sea,dome);
  // Phones use the same ripples and surf without a second scene render.
  const mirror = mobile ? null : createReflection(sea);
  if (mirror) {
    sea.material.defines.REFLECT_COAST = 1;
    sea.material.uniforms.mirrorMatrix = { value:mirror.matrix };
    sea.material.uniforms.reflectionMap = { value:mirror.texture };
  }
  return {
    group, mist, reflect:mirror?.render,
    update(t,{dark,amber}) {
      uniforms.clockTime.value=t;
      uniforms.dark.value=dark;
      uniforms.amber.value=amber*(1-damp);
    },
    dispose() { texture.dispose(); contour.dispose(); mirror?.dispose(); },
  };
}
