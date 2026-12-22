import * as T from 'three';
import { ripples,sky } from './coastal-air.js';
import { boardLength,radiusAt,segments } from './surface-rules.js';

export const seaLevel=-1.4;

// One depth-tested sea and one sky. Distances refer to the remaining
// polygon or the two shores, never to the decorative surf or a static deck.
export function tidalWater({rule,sun,atmosphere,wind,quality}) {
  const group=new T.Group();
  const swell=ripples(), island=rule.kind==='shrink';
  const uniforms={
    clockTime:{value:0},dark:{value:0},amber:{value:0},sun:{value:sun},
    swell:{value:swell},mist:{value:atmosphere.mist},density:{value:atmosphere.density},damp:{value:atmosphere.damp},
    radius:{value:0},flow:{value:wind},channel:{value:-2-boardLength*rule.count},lost:{value:0},spacing:{value:boardLength}
  };
  const skyView=new T.Mesh(new T.SphereGeometry(1,24,12),new T.ShaderMaterial({
    uniforms,defines:{TIDAL:1},side:T.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 viewRay;
      varying vec3 localPos;
      void main(){
        viewRay=position;
        localPos=position;
        gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
      }`,
    fragmentShader:sky
  }));
  skyView.name='Coastal sky';
  skyView.frustumCulled=false;
  skyView.renderOrder=20;
  const water=new T.Mesh(new T.PlaneGeometry(410,410).rotateX(-Math.PI/2),new T.ShaderMaterial({
    uniforms,
    defines:{...(island?{ISLET:1}:{}),...(quality.low?{SMALL:1}:{})},
    vertexShader:`
      varying vec3 shore;
      void main(){
        shore=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(shore,1.);
      }`,
    fragmentShader:`
      varying vec3 shore;
      uniform sampler2D swell;
      uniform vec3 sun,mist;
      uniform float radius,flow,clockTime,dark,amber,channel,spacing,damp;
      uniform int lost;
      float bank(vec2 p,vec2 size){
        vec2 q=abs(p)-size;
        return length(max(q,0.))+min(max(q.x,q.y),0.);
      }
      void main(){
        vec3 ray=normalize(shore-cameraPosition);
        vec2 p=shore.xz;
        float t=clockTime;
        float depth=-ray.y;
        float shade=0.;
        #ifdef ISLET
          float arc=6.283185/__N__.;
          float sd=length(p)*cos(mod(atan(p.y,p.x)+6.283185,arc)-.5*arc)-radius*cos(.5*arc);
        #else
          float sd=min(bank(p-vec2(0.,.5),vec2(3.,2.5)),bank(p-vec2(0.,channel-3.),vec2(3.5,3.)));
          // Support can disappear out of order when the player jumps.
          int span=int(clamp(floor((-2.-p.y)/spacing),0.,29.));
          if((lost & (1<<span))==0)
            shade=(1.-smoothstep(.62,1.66,abs(p.x-.38)))*smoothstep(channel-.4,channel+.8,p.y)*(1.-smoothstep(-2.7,-1.58,p.y));
        #endif
        // Long strands of current sit on a differently scaled shallow shelf.
        vec2 along=vec2(p.x*.93-p.y*.37,p.y*.93+p.x*.37);
        vec3 wash=texture2D(swell,p*.034+vec2(t*.007,t*.006)).rgb;
        vec2 uv=along*vec2(.046,.127)+vec2(.021,-.031)*t+.12*wash.g;
        vec3 ripple=texture2D(swell,uv).rgb;
        float n=ripple.r;
        #ifndef SMALL
          n=.67*n+.33*texture2D(swell,uv*vec2(1.83,2.95)-vec2(.07,.008)*t).r;
        #endif
        float detail=texture2D(swell,vec2(along.x*.15,along.y*.72)+.032*t+.09*ripple.g).g;
        n=.7*n+.3*detail;
        float bankFade=1.-smoothstep(.3,6.7,sd+3.6*(wash.r-.55));
        float drift=clamp(.5+(wash.r-.5)*1.22+(n-.53)*.69,0.,1.);
        vec3 deep=mix(vec3(.004,.052,.131),vec3(.008,.2,.29),drift);
        vec3 shelf=mix(vec3(.002,.225,.248),vec3(.019,.548,.461),drift);
        vec3 water=mix(deep,shelf,bankFade);
        water=mix(water,vec3(.006,.017,.079)+vec3(.002,.045,.104)*bankFade,dark);
        water*=.92+.16*detail;
        water*=1.-.45*shade;
        water*=.56+.44*smoothstep(-.3,.78,sd);
        float foam=1.-smoothstep(.015,.21,abs(sd-.16-.27*(n-.36)-.058*sin(t*1.65+p.x)));
        float contact=smoothstep(.21,.67,ripple.g)*foam;
        float rays=clamp(dot(normalize(ray.xz),normalize(sun.xz)),0.,1.);
        float haze=1.-smoothstep(.012,.24,depth);
        vec3 skyColour=mix(vec3(.075,.27,.43),mist,.51);
        water=mix(water,mix(skyColour,mist,amber*.42),haze*(.56+.21*damp));
        float glint=smoothstep(.59,.83,n+.16*(ripple.g-.5));
        float streak=pow(rays,28.)*(1.-smoothstep(.06,.75,depth));
        #ifdef ISLET
          // The high camera sees a soft swath of reflected sky at the far edge.
          streak+=smoothstep(1.,10.,dot(p,normalize(sun.xz)))*exp(-abs(dot(p,normalize(sun.zx*vec2(1.,-1.))))*.25);
        #endif
        vec3 gold=mix(vec3(.83,.94,1.),vec3(1.45,.53,.145),amber);
        gold=mix(gold,vec3(.11,.21,.53),dark);
        water+=gold*(streak*(.078+.44*glint+.13*drift)+.095*glint)*(1.-shade*.75)*(1.-damp*.7);
        water+=vec3(.59,.79,.73)*contact*(1.-dark*.65);
        gl_FragColor=vec4(water,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`.replace('__N__',String(segments)),
  }));
  water.position.y=seaLevel;
  water.name='Tidal water';
  group.add(skyView,water);
  return {
    group,
    update(t,{dark,amber},jumps,broken) {
      uniforms.clockTime.value=-t*wind;
      uniforms.dark.value=dark;
      uniforms.amber.value=amber;
      uniforms.radius.value=radiusAt(rule,jumps);
      uniforms.lost.value=broken;
    },
    dispose(){swell.dispose();}
  };
}
