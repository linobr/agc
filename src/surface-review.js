import { pickupSummary, surfaceFrom } from './surface-rules.js';
const $=id=>document.getElementById(id);

// Project edits need a comparison, not a second copy of the proof text.
// Present rule choices separately from the pairs the controller actually won.
function reviewCrystalEdit(plan,before,pairs) {
  const {required:next,path,history}=plan.surface;
  const old=surfaceFrom(before.objects.find(o=>o.kind==='model')?.source.fileName);
  const de=plan.language==='de', say=(a,b)=>de?a:b;
  const report=$('surfaceReport');
  const line=(style,text)=>{
    const row=document.createElement('span');
    row.className=style;
    row.textContent=text;
    report.append(row);
  };
  const changes=[];
  function compare(label,from,to) {
    if(from!==to) changes.push(label+' '+from+' → '+to);
  }
  const role=rule=>rule.choice?.fixed || (rule.choice ? say('freie Wahl','any') : say('alle','all'));
  compare(say('Pflichtkristall','Required crystal'),role(old),role(next));
  compare(say('Landungen','Landings'),old.count,next.count);
  compare(say('Flächenverlust','Area loss'),old.value+'%',next.value+'%');
  const extras=items=>items.filter(o=>o.optional);
  const bonus=pickupSummary(extras(next.pickups),de);
  const shapes=items=>extras(items).map(item=>item.shape||'gem').sort().join(',');
  if(shapes(before.gameplay.filter(o=>o.type==='collectible'))!==shapes(next.pickups)) changes.push(say('Bonus geändert','Bonus changed'));
  $('surfaceTitle').textContent=say('Insel anpassen','Edit island');
  report.replaceChildren();
  line('review-change',changes.join(' · ') || say('Spielregeln unverändert','Game rules unchanged'));
  line('review-goal',say('Zum Sieg brauchst du beides','You need both to win'));
  line('review-condition',pickupSummary(next.pickups.filter(o=>!o.optional),de,next.choice));
  line('review-condition',next.count+say(' sichere Landungen',' safe landings'));
  line('review-note','−'+next.value+say(' % Fläche pro Absprung','% area per takeoff'));
  if(bonus) line('review-note',bonus+say(' (freiwillig)',' (optional)'));
  for(const note of plan.open) line('review-open',say('Offen · ','Open · ')+note);
  for(const note of plan.approximated) line('review-open',say('Angenähert · ','Adapted · ')+note);
  for(const reason of history) line('review-note',say('Vor Korrektur · ','Before fix · ')+reason);
  line('review-proof',path+say(' · Geprüft · ',' · Verified · ')+pairs.join(' / '));
  if(pairs.length<2) line('review-open',say('Nur dieses Paar ist bestätigt.','Only this pair was verified.'));
}

// Keep the actions in the visual viewport. A keyboard pan changes the
// layout coordinate under the finger without necessarily resizing anything.
function separateActions(dialog,actions,source) {
  if(!source?.rect.width) return;
  const view=window.visualViewport;
  const top=view?.offsetTop ?? 0, height=view?.height ?? innerHeight;
  const pad=8, gap=12, rect=source.rect;
  dialog.style.maxHeight=Math.max(0,height-2*pad)+'px';
  dialog.classList.add('reply-review');
  dialog.classList.remove('actions-first');
  const place=()=>{
    dialog.style.translate='';
    const box=dialog.getBoundingClientRect();
    const y=top+(height-box.height)/2;
    dialog.style.translate='0 '+(y-box.top)+'px';
    return {box,y};
  };
  const {box,y}=place();
  const row=actions.getBoundingClientRect();
  if(row.right<=rect.left || row.left>=rect.right) return;
  const targets=[rect.top,rect.top+top-source.offset].filter(t=>t<top+height && t+rect.height>top);
  const safe=dy=>targets.every(t=>row.bottom+dy+gap<=t || row.top+dy>=t+rect.height+gap);
  if(safe(0)) return;
  const moves=targets.flatMap(t=>[t-row.bottom-gap,t+rect.height+gap-row.top]);
  const shift=moves.filter(d=>safe(d) && y+d>=top+pad && y+d+box.height<=top+height-pad)
    .sort((a,b)=>Math.abs(a)-Math.abs(b))[0];
  if(shift!=null) dialog.style.translate='0 '+(y+shift-box.top)+'px';
  else {
    // The entire dialog cannot move clear. Keep both buttons together
    // at the opposite end and scroll only the text between them and the title.
    dialog.classList.add('actions-first');
    place();
  }
}

export function reviewSurface(plan,signal,before,verifiedPairs) {
  signal.throwIfAborted();
  const dialog=$('surfaceReview'), ok=$('approveSurface'), back=$('discardSurface');
  const {required,proof,path,history}=plan.surface;
  const de=plan.language==='de';
  const {kind,count,value}=required;
  const intent=kind==='shrink' ?
    (de?'−'+value+' % Fläche pro Absprung · '+count+' sichere Landungen':
      '−'+value+'% area per takeoff · '+count+' safe landings') :
    (de?'Planken brechen beim Verlassen. Ziel am '+(plan.lighthouse?'Leuchtturm.':'Ufer.'):
      'Planks break on departure. Finish at the '+(plan.lighthouse?'lighthouse.':'far shore.'));
  $('surfaceTitle').textContent=de?'Spielprüfung':'Playtest';
  if(before && verifiedPairs) reviewCrystalEdit(plan,before,verifiedPairs);
  else $('surfaceReport').textContent=[
    path+' · '+intent,
    ...history.map((reason,i)=>(de?'Vor Korrektur ':'Before fix ')+(i+1)+' · '+reason),
    (de?'Geprüft':'Verified')+' · '+proof,
    ...plan.approximated,...plan.open.map(note=>(de?'Offen · ':'Open · ')+note)
  ].join('\n\n');
  ok.textContent=de?'Spiel übernehmen':'Apply game';
  back.textContent=de?'Zurück zum Text':'Back to idea';
  return new Promise((resolve,reject)=>{
    // On a short screen the new Apply button can appear exactly under
    // the submit gesture. Let a trailing tap finish before accepting it.
    let enable;
    if(before && verifiedPairs && !plan.surface.submitBox) {
      ok.disabled=true;
      enable=setTimeout(()=>{ok.disabled=false;},400);
    }
    const place=()=>separateActions(dialog,ok.parentElement,plan.surface.submitBox);
    const close=()=>{
      window.visualViewport?.removeEventListener('resize',place);
      window.visualViewport?.removeEventListener('scroll',place);
      dialog.classList.remove('reply-review','actions-first');
      dialog.style.maxHeight=dialog.style.translate='';
      dialog.onkeydown=null;
      clearTimeout(enable);
      ok.disabled=false;
      signal.removeEventListener('abort',abort);
      ok.onclick=back.onclick=dialog.oncancel=null;
      dialog.close();
    };
    const abort=()=>{close();reject(signal.reason);};
    signal.addEventListener('abort',abort,{once:true});
    dialog.oncancel=back.onclick=event=>{event.preventDefault();$('cancelCreate').click();};
    ok.onclick=()=>{close();resolve();};
    dialog.onkeydown=event=>{
      // Some WebKit configurations skip buttons on Tab. Keep the two
      // adjacent actions reachable without changing traversal at the ends.
      if(plan.surface.submitBox && event.key==='Tab' && !event.altKey && !event.metaKey &&
          !event.ctrlKey && event.target===(event.shiftKey?ok:back)) {
        event.preventDefault();
        (event.shiftKey?back:ok).focus();
      }
      if(event.key==='Enter' && (event.repeat || event.isComposing || event.keyCode===229))
        event.preventDefault();
    };
    dialog.showModal();
    place();
    window.visualViewport?.addEventListener('resize',place);
    window.visualViewport?.addEventListener('scroll',place);
    back.focus();
  });
}
