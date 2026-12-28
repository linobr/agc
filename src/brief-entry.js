import { pickupSummary } from './surface-rules.js';
import { containsKey } from './prompt-plan.mjs';
import { requestedFinish } from './brief-world.js';
import { islandQuestion, islandChange, reviseIsland, surfaceRequest, parseBrief, overBriefLimit, overShortLimit } from './game-brief.js';
import { privateSite, webPlan, webPlanURL, validWebToken } from './web-planner.js';

const $ = id=>document.getElementById(id);
const german = text=>/\b(baue?|erstelle?|ich|ein\w*|auf|und|oder|kristall\w*|schrumpf\w*|flächenverlust|korrektur|prozent|sprung|landungen|insel\w*|spiel\w*|wald\w*|mit|das|wie|warum|mach\w*)\b/i.test(text) ||
  (!text && navigator.language.startsWith('de'));
export const helpRequest = text=>/^(?:help\b|hilfe\b|how (?:can|do|to|does|would|should)\b|why\b|what\b|which\b|where\b|explain\b|wie\b|was\b|warum\b|wo\b|welche\w*\b|erkl[äa]r|kannst du mir (?:helfen|sagen)|can you (?:help|explain))/i.test(text.trim());
export function explainIdea(text) {
  if (overBriefLimit(text)) return 'Max. 8,000 characters · Maximal 8000 Zeichen. Your full text is still here.';
  if (/fork|gabelung|trittstein|stepping stone|abzweig|wege\b/i.test(text)) return german(text)?
    'Wähle an der Gabelung die Brücke oder springe zweimal über die Trittsteine. Beide Wege führen zu den Flaggen.':
    'Take the bridge or jump twice across the stones. Both paths rejoin before the flags.';
  if (/\b(save|export\w*|speicher\w*)\b/i.test(text)) return german(text)?
    'Mit Save Project bleibt das Spiel bearbeitbar. Export playable ZIP erstellt die Offline-Version.':
    'Use Save Project for editing or Export playable ZIP for an offline game.';
  if (/\b(jump|spring\w*|controls|steuerung|move|walk)\b/i.test(text)) return german(text)?
    'Laufe mit WASD oder den Pfeilen. Springe mit der Leertaste oder Jump. Ziehen dreht die Kamera.':
    'Walk with WASD or arrows. Press Space or tap Jump. Drag to look around.';
  return german(text)?'Beschreibe Welt und Ziel, etwa „Waldlauf mit drei Kontrollpunkten in 45 Sekunden“. Mit + findest du Ideen.':
    'Describe a setting and a win condition, for example “A forest race with three checkpoints in 45 seconds”. Use + for ideas.';
}

export function initBriefEntry({create,ai,legacy,example,playing,edit,save,play}) {
  const field=$('firstIdea'), send=$('sendIdea'), mode=$('plannerMode'), pass=$('webGrant');
  const warn=$('ideaWarning'), ready=$('createdGame');
  if (privateSite) {
    mode.value='web';
    mode.options[1].hidden=true;
    $('aiSettings').hidden=$('aiWelcome').hidden=true;
  }
  const offlineKit=import.meta.env.VITE_AGC_STATIC_KIT==='1';
  if (offlineKit) $('aiSettings').hidden=$('aiWelcome').hidden=true;
  let pending, draft='', lastClick=0;
  const message=s=>{warn.textContent=s; warn.hidden=!s;};
  function sync() {
    const text=field.value.trim(), de=german(text);
    mode.options[1].disabled=!ai.active || ai.limited;
    if(mode.value==='local' && mode.options[1].disabled) mode.value='rules';
    mode.options[2].disabled=!webPlanURL;
    const web=mode.value==='web', paid=mode.value!=='rules';
    $('webAccess').hidden=!web||privateSite;
    const local=mode.value==='local';
    const provider=local?'AGC Local':web?(de?'Web-KI':'Web AI'):(de?'Lokale Regeln':'Built-in rules');
    const limit=local?'400':de?'8’000':'8,000';
    const cost=paid?(de?'Kosten möglich':'May use credits'):(de?'Kostenlos':'Free');
    const tooLong=local?overShortLimit(field.value):overBriefLimit(field.value);
    $('plannerLabel').textContent=provider+' · '+limit+(de?' Zeichen':' characters')+' · '+cost;
    $('plannerLabel').classList.toggle('exceeded',tooLong);
    field.setAttribute('aria-invalid',String(tooLong));
    if(tooLong) {
      warn.dataset.limit='true';
      message(local?(de?'Über 400 Zeichen. Text erhalten. Wechsle zu lokalen Regeln für bis zu 8’000 Zeichen.':
        'Over 400 characters. Your draft is kept. Choose built-in rules for up to 8,000 characters.'):explainIdea(field.value));
    } else if(warn.dataset.limit) {delete warn.dataset.limit; message('');}
    $('plannerInfo').textContent=paid
      ? (web?'Only the idea goes to the web planner. Enter a service pass, never an OpenAI key.':'Only the idea goes to OpenAI via AGC Local. Up to 400 characters.')
        +' You approve one potentially paid request by clicking the AI button.'
      : 'Built-in rules work without a connection. Up to 8,000 characters. Use AI setup for AGC Local.'+
        (webPlanURL?' Web AI is available with a service pass.':' Web AI is off for this site.');
    if(offlineKit) $('plannerInfo').textContent=de?'Offline · Lokale Regeln. Bis zu 8’000 Zeichen.':
      'Offline · Built-in rules. Up to 8,000 characters.';
    if(privateSite) $('plannerInfo').textContent=web ?
      'Your signed-in session sends only the idea to Web AI. One click may use project credits. Choose built-in rules for free play.' :
      'Built-in rules run in this browser. Web AI uses your signed-in session.';
    const label=helpRequest(text)?(de?'Hilfe':'Help'):paid?(web?'Web AI':'OpenAI')+' · '+(de?'Erstellen':'Create'):
      de?'Spiel erstellen':'Create game';
    send.textContent=privateSite&&web&&!helpRequest(text)?(de?'Spiel erstellen':'Create game'):label;
    send.title=paid?'One request may use credits':label;
    send.disabled=!!pending||!text||tooLong;
    $('resumeIdea').hidden=!draft||!!text;
  }
  function restore() {
    if (draft) { field.value=draft; field.oninput(); field.focus(); }
  }
  $('resumeIdea').onclick=restore;
  mode.onchange=()=>{if(mode.value!=='web') pass.value=''; sync();};
  field.addEventListener('input',()=>{
    lastClick=0; // An explicit edit starts another attempt, even with the same text.
    if (warn.dataset.brief) { delete warn.dataset.brief; message(''); }
    queueMicrotask(sync);
  });
  $('cancelCreate').onclick=()=>pending?.abort();
  $('editCreated').onclick=()=>{ready.hidden=true;edit();};
  $('playCreated').onclick=play;
  $('saveCreated').onclick=save;
  function show(plan,path,project) {
    const de=plan.language==='de', lang=(a,b)=>de?a:b;
    const items=project.gameplay.filter(o=>o.type==='collectible' && !o.optional);
    const bonuses=project.gameplay.filter(o=>o.optional);
    const flags=project.gameplay.filter(o=>o.type==='checkpoint');
    const goal=project.gameplay.find(o=>o.type==='goal');
    const jump=project.objects.some(o=>o.name==='Hurdle');
    const groups=new Map(), approach=new Map();
    for(const item of items) {
      const name=item.name.replace(/ \d+$/,'');
      const stage=plan.fork && item.position[2]>=plan.fork.split ? approach : groups;
      stage.set(name,(stage.get(name)||0)+1);
    }
    const counts=group=>[...group].map(([name,n])=>n+' × '+name);
    const info=[...counts(approach),plan.fork && (plan.fork.side==='left' ?
        lang('← Brücke · Trittsteine →','← Bridge · Stones →') : lang('← Trittsteine · Brücke →','← Stones · Bridge →')),
      ...counts(groups),
      flags.length===1?flags[0].name:flags.length&&lang(flags.length+' Kontrollpunkte in Reihenfolge',flags.length+' checkpoints in order'),
      plan.order.some((n,i)=>n!==i+1)&&plan.order.join(' → '),
      plan.gate&&lang('Tor öffnen','Unlock gate'),goal.name,project.timeLimit && project.timeLimit+' s'].filter(Boolean);
    $('createdTitle').textContent=project.objects[0].name;
    $('createdObjective').textContent=info.join(' → ')+
      (plan.fork?'\n'+lang('Zweimal springen oder über die Brücke.','Jump twice or take the bridge.'):'')+
      (bonuses.length?'\n'+bonuses.map(o=>o.name).join(', ')+lang(' am Wegrand',' beside the trail'):'')+'\n'+(matchMedia('(any-pointer: coarse)').matches?
      lang('Pfeile zum Laufen · Wischen zum Umsehen','Arrows to walk · Swipe to look'):'WASD · '+lang('Ziehen zum Umsehen','Drag to look'))+
      (plan.firstPerson?lang(' · Ich-Perspektive',' · First person'):'')+
      (jump?lang(' · Springe mit Space oder Jump',' · Space or Jump for hurdles'):'');
    if (plan.surface) {
      const {kind,value,count}=plan.surface.required;
      $('createdObjective').textContent=kind==='shrink' ?
        (items.length || bonuses.length ? pickupSummary([...items,...bonuses],de,plan.surface.required.choice)+'\n':'')+
        lang(count+' sichere Landungen · −'+value+' % Fläche pro Sprung. Leertaste oder Jump.',
          'Land '+count+' jumps · −'+value+'% ground per jump. Space or Jump.') :
        lang('Laufe zum Ziel. Jede verlassene Planke bricht weg. W oder ↑.',
          'Cross to the finish. Each plank breaks as you leave it. W or ↑.');
    }
    $('playCreated').textContent=lang('Jetzt spielen','Play now');
    $('editCreated').textContent=lang('Weiter bearbeiten','Keep editing');
    $('saveCreated').textContent=lang('Speichern','Save');
    const notes=$('createdNotes');
    notes.firstElementChild.textContent=path+' · '+lang('Umgesetzt','Built')+' ✓'+
      (plan.approximated.length?' · '+lang('Angenähert ','Adapted ')+plan.approximated.length:'')+
      (plan.open.length?' · '+lang('Offen ','Open ')+plan.open.length:'');
    notes.lastElementChild.textContent=[
      ...(plan.surface?.history || []),
      plan.surface?.proof || (plan.fork ? lang('Beide Wege bis zum Sieg geprüft.', 'Both paths tested to victory.')+(flags.length?lang(' Die Flaggen stehen hinter der Gabelung.',' Flags are beyond the fork.'):'') :
      lang('Bis zum Sieg geprüft. Neustart mit R oder ↻.','Route tested through the win. Restart with R or ↻.')),
      plan.fork && plan.world==='island' ?
        lang('Schaum zeigt die Strömung nach rechts. Sie bewegt die Figur nicht.', 'Foam flows right. It does not move the player.') : '',
      plan.bridge && (!plan.fork || plan.world==='island') && plan.weather==='afterRain' && plan.finish==='wood' ?
        lang('Regen vorbei · nasse Planken', 'Rain stopped · wet boards') : '',
      [plan.world,plan.mood,plan.bridge&&(plan.finish+' bridge'),plan.enemies&&plan.enemies+' × Patrol',
        (project.scenery?.length||0)+' × '+lang('Kulisse','scenery')].filter(Boolean).join(' · '),
      ...plan.approximated,...plan.open].filter(Boolean).join('\n');
    notes.open=!!(plan.open.length||plan.approximated.length);
    $('continueIdea').hidden=!plan.open.length;
    $('continueIdea').textContent=lang('Text weiterbearbeiten','Resume idea');
    $('continueIdea').onclick=()=>{
      ready.hidden=true;
      const input=$('gamePrompt');
      input.value=draft;
      input.oninput();
      edit();
    };
    ready.hidden=false;
    $('playCreated').focus({preventScroll:true});
    ready.scrollIntoView({block:'nearest'});
  }

  const form=$('islandReply'), answer=$('islandAnswer'), revise=$('reviseIslandAnswer');
  const check=$('checkIslandAnswer');
  let follow;
  // Keep native IME candidate selection. An implicit Enter must not click
  // the default submit button while the answer is still provisional.
  answer.addEventListener('compositionstart',()=>{ check.disabled=true; });
  answer.addEventListener('compositionend',()=>{ check.disabled=false; });
  check.addEventListener('pointerdown',event=>{
    // A tap could blur the field and finish composition before the click.
    if(check.disabled) event.preventDefault();
  });
  function clearReply() {
    follow=null;
    check.disabled=false;
    form.hidden=true;
    answer.value='';
    answer.removeAttribute('aria-invalid');
  }
  // Only the visible step accepts input. Previous steps keep their own
  // correction against the unchanged source text, never a second API call.
  function ask(step,value='') {
    follow=step;
    const {question,report,reason,de,replacement,previous}=step;
    const status=replacement?$('promptStatus'):warn;
    report(question.context ? '' : reason);
    status.after(form);
    revise.hidden=!previous;
    revise.textContent=previous ? previous.summary+(de?' · ändern':' · edit') : '';
    $('replyLabel').textContent=question.label+' '+(question.context || (de?'· lokal':'· local'));
    answer.setAttribute('aria-describedby',status.id);
    answer.removeAttribute('aria-invalid');
    answer.value=value;
    answer.placeholder=question.hint;
    check.disabled=false;
    check.textContent=de?'Prüfen':'Check';
    $('cancelIslandAnswer').textContent=de?'Abbrechen':'Cancel';
    form.hidden=false;
  }
  revise.onclick=()=>{
    if(pending || !follow?.previous) return;
    const {step,value}=follow.previous;
    ask(step,value);
    answer.focus();
    answer.select();
  };
  function cancelReply() {
    if(!follow || pending) return;
    const {input,report}=follow;
    // Resume the same question only while both text and scene still match.
    if(follow.previous) {
      form.hidden=true;
      answer.value='';
    } else clearReply();
    lastClick=0;
    report('');
    input.focus();
  }
  field.addEventListener('input',clearReply);
  $('cancelIslandAnswer').onclick=cancelReply;
  answer.onkeydown=event=>{
    if(check.disabled) return;
    if(event.isComposing || event.keyCode===229) {
      if(event.key==='Enter') event.preventDefault();
      return;
    }
    if(event.key==='Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelReply();
    }
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if(!follow || pending || form.hidden || check.disabled) return;
    const {input,report,text,question,de,replacement}=follow;
    if(input.value!==text || replacement && !replacement.current()) {
      clearReply();
      report(de?'Szene geändert. Bitte erneut prüfen.':'Scene changed. Please check again.');
      return;
    }
    const corrected=containsKey(answer.value) ? null : question.resolve(answer.value);
    if(!corrected || overBriefLimit(corrected)) {
      if(containsKey(answer.value)) answer.value='';
      answer.setAttribute('aria-invalid','true');
      report((de?'Bitte nur die offene Angabe beantworten. ':'Answer just the open question. ')+question.label);
      answer.focus();
      return;
    }
    answer.removeAttribute('aria-invalid');
    start(event,replacement,{...follow,corrected,value:answer.value});
  };

  async function start(event, replacement, reply) {
    // An explicit new game goes through the same staging and draft guard.
    // Never inherit a paid planner selection from a hidden start screen.
    const input=replacement?.input ?? field;
    const messageHere=replacement?.report ?? message;
    const original=input.value;
    const text=reply?.corrected ?? original;
    if(pending || playing() || !text.trim() || containsKey(text) || (!reply && text===draft && Date.now()-lastClick<450)) return;
    warn.dataset.brief='true';
    if(overBriefLimit(text)||helpRequest(text)) return messageHere(explainIdea(text));
    if(!reply) {
      if(follow?.input===input && follow.text===original && (!follow.replacement || follow.replacement.current())) {
        if(form.hidden) ask(follow);
        return answer.focus();
      }
      clearReply();
    }
    const provider=reply ? 'rules' : replacement ? (privateSite && replacement.web ? 'web' : 'rules') : mode.value;
    if(provider==='local' && overShortLimit(text)) return sync();
    if(!reply && !replacement && provider==='rules' && !overShortLimit(text) && !surfaceRequest(text) && legacy(text.trim())) return example();
    const de=reply?.de ?? (german(original) || !/[a-z]/i.test(original) && navigator.language.startsWith('de'));
    const lang=(a,b)=>de?a:b;
    if(provider!=='rules'&&(!event?.isTrusted || event.type!=='click'))
      return messageHere(lang('Klicke zum Bestätigen der möglichen Kosten auf die KI-Schaltfläche.','Click the AI button to approve one request that may use credits.'));
    if(provider==='web'&&!privateSite&&(!validWebToken(pass.value)||text.includes(pass.value))) {
      $('plannerOptions').open=true;
      pass.focus();
      return messageHere('Enter your web access pass separately. Never enter an OpenAI key.');
    }
    const submitBox=reply && replacement?.island && check.getBoundingClientRect();
    const submitOffset=window.visualViewport?.offsetTop ?? 0;
    lastClick=Date.now();
    const controller=pending=new AbortController(), {signal}=controller;
    const cancel=$('cancelCreate'), progress=$('loadProgress'), overlay=$('loadingOverlay');
    const stage=s=>{progress.textContent=s;signal.throwIfAborted();};
    draft=original;
    overlay.hidden=false;
    cancel.hidden=false;
    cancel.focus({preventScroll:true});
    field.readOnly=mode.disabled=true;
    $('inspector').inert=true;
    pass.disabled=true;
    send.disabled=true;
    const stop=event=>{if(event.key==='Escape')controller.abort();};
    window.addEventListener('keydown',stop);
    try {
      stage(lang('Wunsch prüfen…','Reading your idea…'));
      let hint=reply?.hint||'',path=reply?.path||lang('Lokale Regeln','Built-in rules'), issue=reply?.issue||'';
      if(provider!=='rules') {
        stage(provider==='web'?'Web AI…':'AGC Local · OpenAI…');
        try {
          if(provider==='web') {
            hint=await webPlan(text,pass.value,signal,mode=>{path=mode==='simulation'?'Simulation':'Web AI';});
          } else {
            const {plan}=await ai.plan(text,signal,'chat',event);
            hint=[plan.reply,...plan.commands,...plan.groups.map(g=>g.count+' '+g.kind)].join('. ');
            path='AGC Local';
          }
        } catch(error) {
          signal.throwIfAborted();
          issue=lang('KI nicht erreichbar oder Antwort ungültig. Lokale Regeln verwendet.','AI unavailable or invalid reply. Built-in rules used. Your idea is kept.');
          if([401,403].includes(error.status)) issue=lang('Anmeldung abgelaufen. Lokal erstellt.','Sign-in expired. Built with local rules.');
          if(error.status===429) issue=lang('Anfragelimit erreicht. Lokal erstellt.','Request limit reached. Built with local rules.');
          if(error.status===503) issue=lang('Web-KI ist aus. Lokal erstellt.','Web AI is off. Built with local rules.');
        }
      }
      signal.throwIfAborted();
      const plan=replacement?.island ? reviseIsland(text,islandChange(original,true),replacement.island,de) : parseBrief(text,hint);
      if (plan.surface) {
        plan.surface.path=path;
        if(submitBox) plan.surface.submitBox={
          rect:submitBox,offset:submitOffset
        };
      }
      plan.finish=requestedFinish(text)||requestedFinish(hint)||'wood';
      if(issue) plan.open.push(issue);
      if(plan.questions.length) {
        const question=islandQuestion(plan,text);
        const reason=plan.questions.join(' ');
        if(!question) {
          messageHere(reason);
          if(!reply) clearReply();
          return;
        }
        const advanced=reply && reply.question.key!==question.key;
        const previous=advanced ? {step:follow,value:reply.value,summary:reply.question.summary(text)} : reply?.previous;
        ask({input,report:messageHere,text:original,replacement,question,hint,path,issue,de,previous,reason},
          advanced ? '' : reply?.value);
        return;
      }
      if(!plan.bridge&&plan.seconds&&plan.seconds<12 || plan.bridge&&plan.seconds&&plan.seconds<15) {
        plan.seconds=plan.bridge?15:12;
        plan.approximated.push(lang('Zeitlimit für die Strecke erhöht.','Time limit extended to fit the course.'));
      }
      await new Promise(resolve=>setTimeout(resolve,35));
      stage(lang('Gelände und Spielregeln aufbauen…','Building terrain and game rules…'));
      if(input.value!==original) throw Error('The idea changed. Please try again.');
      const result=await create(plan,signal,stage,!!replacement);
      if(result) show(plan,path,result);
      else if(replacement) lastClick=0; // Draft guard cancelled the staged local game.
    } catch(error) {
      messageHere(signal.aborted || error.name==='AbortError'?lang('Abgebrochen. Dein Text bleibt erhalten.','Cancelled. Your idea is still here.'):error.message);
    } finally {
      window.removeEventListener('keydown',stop);
      pending=null;
      overlay.hidden=cancel.hidden=true;
      field.readOnly=mode.disabled=pass.disabled=false;
      $('inspector').inert=false;
      pass.value='';
      sync();
      if(follow && !form.hidden) answer.focus();
      else if(!$('welcomeGuide').hidden) field.focus({preventScroll:true});
    }
  }
  sync();
  return {start,sync,clearReply,reset:()=>{clearReply();lastClick=0;}};
}
