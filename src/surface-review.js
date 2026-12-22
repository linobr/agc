const $=id=>document.getElementById(id);

export function reviewSurface(plan,signal) {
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
  $('surfaceReport').textContent=[
    path+' · '+intent,
    ...history.map((reason,i)=>(de?'Vor Korrektur ':'Before fix ')+(i+1)+' · '+reason),
    (de?'Geprüft':'Verified')+' · '+proof,
    ...plan.approximated,...plan.open.map(note=>(de?'Offen · ':'Open · ')+note)
  ].join('\n\n');
  ok.textContent=de?'Spiel übernehmen':'Apply game';
  back.textContent=de?'Zurück zum Text':'Back to idea';
  return new Promise((resolve,reject)=>{
    const close=()=>{
      signal.removeEventListener('abort',abort);
      ok.onclick=back.onclick=dialog.oncancel=null;
      dialog.close();
    };
    const abort=()=>{close();reject(signal.reason);};
    signal.addEventListener('abort',abort,{once:true});
    dialog.oncancel=back.onclick=event=>{event.preventDefault();$('cancelCreate').click();};
    ok.onclick=()=>{close();resolve();};
    dialog.showModal();
    back.focus();
  });
}
