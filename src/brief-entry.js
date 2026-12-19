import { containsKey } from './prompt-plan.mjs';
import { requestedFinish } from './brief-world.js';
import { parseBrief, overBriefLimit } from './game-brief.js';
import { privateSite, webPlan, webPlanURL, validWebToken } from './web-planner.js';

const $ = id=>document.getElementById(id);
const german = text=>/\b(baue?|erstelle?|ich|ein\w*|auf|und|insel\w*|spiel\w*|wald\w*|mit|das|wie|warum|mach\w*)\b/i.test(text) ||
  (!text && navigator.language.startsWith('de'));
export const helpRequest = text=>/^(?:help\b|hilfe\b|how (?:can|do|to|does|would|should)\b|why\b|what\b|which\b|where\b|explain\b|wie\b|was\b|warum\b|wo\b|welche\w*\b|erkl[äa]r|kannst du mir (?:helfen|sagen)|can you (?:help|explain))/i.test(text.trim());
export function explainIdea(text) {
  if (overBriefLimit(text)) return 'Max. 8,000 characters · Maximal 8000 Zeichen. Your full text is still here.';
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
  let pending, draft='', lastClick=0;
  const message=s=>{warn.textContent=s; warn.hidden=!s;};
  function sync() {
    const text=field.value.trim(), de=german(text);
    mode.options[1].disabled=!ai.active;
    mode.options[2].disabled=!webPlanURL;
    const web=mode.value==='web', paid=mode.value!=='rules';
    $('webAccess').hidden=!web||privateSite;
    $('plannerLabel').textContent=web?'Web AI · '+(de?'Kosten möglich':'May use credits'):
      paid?'AGC Local · OpenAI':de?'Lokale Regeln · Kostenlos':'Built-in rules · Free';
    $('plannerInfo').textContent=paid
      ? (web?'Only the idea goes to the web planner. Enter a service pass, never an OpenAI key.':'Only the idea goes to OpenAI via AGC Local. Up to 400 characters.')
        +' You approve one potentially paid request by clicking the AI button.'
      : 'Built-in rules work without a connection. Up to 8,000 characters. Use AI setup for AGC Local.'+
        (webPlanURL?' Web AI is available with a service pass.':' Web AI is off for this site.');
    if(privateSite) $('plannerInfo').textContent=web ?
      'Your signed-in session sends only the idea to Web AI. One click may use project credits. Choose built-in rules for free play.' :
      'Built-in rules run in this browser. Web AI uses your signed-in session.';
    if(privateSite) $('plannerLabel').textContent=web?
      (de?'Web-KI · Klick kann Projektguthaben kosten':'Web AI · Click may use project credits'):$('plannerLabel').textContent;
    const label=helpRequest(text)?(de?'Hilfe':'Help'):paid?(web?'Web AI':'OpenAI')+' · '+(de?'Erstellen':'Create'):
      de?'Spiel erstellen':'Create game';
    send.textContent=privateSite&&web&&!helpRequest(text)?(de?'Spiel erstellen':'Create game'):label;
    send.title=paid?'One request may use credits':label;
    send.disabled=!!pending||!text||overBriefLimit(field.value);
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
    queueMicrotask(()=>{
      sync();
      if (overBriefLimit(field.value)) {warn.dataset.brief='true';message(explainIdea(field.value));}
    });
  });
  $('cancelCreate').onclick=()=>pending?.abort();
  $('editCreated').onclick=()=>{ready.hidden=true;edit();};
  $('playCreated').onclick=play;
  $('saveCreated').onclick=save;
  function show(plan,path,project) {
    const de=plan.language==='de', lang=(a,b)=>de?a:b;
    const items=project.gameplay.filter(o=>o.type==='collectible');
    const flags=project.gameplay.filter(o=>o.type==='checkpoint');
    const goal=project.gameplay.find(o=>o.type==='goal');
    const jump=project.objects.some(o=>o.name==='Hurdle');
    const groups=new Map();
    for(const item of items) {
      const name=item.name.replace(/ \d+$/,'');
      groups.set(name,(groups.get(name)||0)+1);
    }
    const info=[...[...groups].map(([name,n])=>n+' × '+name),
      flags.length&&lang(flags.length+' Kontrollpunkte in Reihenfolge',flags.length+' checkpoints in order'),
      plan.order.some((n,i)=>n!==i+1)&&plan.order.join(' → '),
      plan.gate&&lang('Tor öffnen','Unlock gate'),goal.name,project.timeLimit && project.timeLimit+' s'].filter(Boolean);
    $('createdTitle').textContent=project.objects[0].name;
    $('createdObjective').textContent=info.join(' → ')+'\n'+(matchMedia('(any-pointer: coarse)').matches?
      lang('Pfeile zum Laufen · Wischen zum Umsehen','Arrows to walk · Swipe to look'):'WASD · '+lang('Ziehen zum Umsehen','Drag to look'))+
      (plan.firstPerson?lang(' · Ich-Perspektive',' · First person'):'')+
      (jump?lang(' · Springe mit Space oder Jump',' · Space or Jump for hurdles'):'');
    $('playCreated').textContent=lang('Jetzt spielen','Play now');
    $('editCreated').textContent=lang('Weiter bearbeiten','Keep editing');
    $('saveCreated').textContent=lang('Speichern','Save');
    const notes=$('createdNotes');
    notes.firstElementChild.textContent=path+' · '+lang('Umgesetzt','Built')+' ✓'+
      (plan.approximated.length?' · '+lang('Angenähert ','Adapted ')+plan.approximated.length:'')+
      (plan.open.length?' · '+lang('Offen ','Open ')+plan.open.length:'');
    notes.lastElementChild.textContent=[
      lang('Bis zum Sieg geprüft. Neustart mit R oder ↻.','Route tested through the win. Restart with R or ↻.'),
      [plan.world,plan.mood,plan.bridge&&(plan.finish+' bridge'),plan.enemies&&plan.enemies+' × Patrol',
        (project.scenery?.length||0)+' × '+lang('Kulisse','scenery')].filter(Boolean).join(' · '),
      ...plan.approximated,...plan.open].join('\n');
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

  async function start(event) {
    const text=field.value;
    if(pending || playing() || !text.trim() || containsKey(text) || (text===draft && Date.now()-lastClick<450)) return;
    warn.dataset.brief='true';
    if(overBriefLimit(text)||helpRequest(text)) return message(explainIdea(text));
    const provider=mode.value;
    if(provider==='rules' && text.length<=400 && legacy(text.trim())) return example();
    const de=german(text), lang=(a,b)=>de?a:b;
    if(provider!=='rules'&&(!event?.isTrusted || event.type!=='click'))
      return message(lang('Klicke zum Bestätigen der möglichen Kosten auf die KI-Schaltfläche.','Click the AI button to approve one request that may use credits.'));
    if(provider==='web'&&!privateSite&&(!validWebToken(pass.value)||text.includes(pass.value))) {
      $('plannerOptions').open=true;
      pass.focus();
      return message('Enter your web access pass separately. Never enter an OpenAI key.');
    }
    lastClick=Date.now();
    const controller=pending=new AbortController(), {signal}=controller;
    const cancel=$('cancelCreate'), progress=$('loadProgress'), overlay=$('loadingOverlay');
    const stage=s=>{progress.textContent=s;signal.throwIfAborted();};
    draft=text;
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
      let hint='',path=lang('Lokale Regeln','Built-in rules'), issue='';
      if(provider!=='rules') {
        stage(provider==='web'?'Web AI…':'AGC Local · OpenAI…');
        try {
          if(provider==='web') {
            hint=await webPlan(text,pass.value,signal,mode=>{path=mode==='simulation'?'Simulation':'Web AI';});
          } else if(text.length<=400) {
            const {plan}=await ai.plan(text,signal,'chat',event);
            hint=[plan.reply,...plan.commands,...plan.groups.map(g=>g.count+' '+g.kind)].join('. ');
            path='AGC Local';
          } else issue=lang('AGC Local unterstützt 400 Zeichen. Vollständig lokal verarbeitet.','AGC Local supports 400 characters. Used the full brief offline.');
        } catch(error) {
          signal.throwIfAborted();
          issue=lang('KI nicht erreichbar oder Antwort ungültig. Lokale Regeln verwendet.','AI unavailable or invalid reply. Built-in rules used. Your idea is kept.');
          if([401,403].includes(error.status)) issue=lang('Anmeldung abgelaufen. Lokal erstellt.','Sign-in expired. Built with local rules.');
          if(error.status===429) issue=lang('Anfragelimit erreicht. Lokal erstellt.','Request limit reached. Built with local rules.');
          if(error.status===503) issue=lang('Web-KI ist aus. Lokal erstellt.','Web AI is off. Built with local rules.');
        }
      }
      signal.throwIfAborted();
      const plan=parseBrief(text,hint);
      plan.finish=requestedFinish(text)||requestedFinish(hint)||'wood';
      if(issue) plan.open.push(issue);
      if(plan.questions.length) return message(plan.questions.join(' '));
      if(!plan.bridge&&plan.seconds&&plan.seconds<12 || plan.bridge&&plan.seconds&&plan.seconds<15) {
        plan.seconds=plan.bridge?15:12;
        plan.approximated.push(lang('Zeitlimit für die Strecke erhöht.','Time limit extended to fit the course.'));
      }
      await new Promise(resolve=>setTimeout(resolve,35));
      stage(lang('Gelände und Spielregeln aufbauen…','Building terrain and game rules…'));
      if(field.value!==text) throw Error('The idea changed. Please try again.');
      const result=await create(plan,signal,stage);
      if(result) show(plan,path,result);
    } catch(error) {
      message(signal.aborted || error.name==='AbortError'?lang('Abgebrochen. Dein Text bleibt erhalten.','Cancelled. Your idea is still here.'):error.message);
    } finally {
      window.removeEventListener('keydown',stop);
      pending=null;
      overlay.hidden=cancel.hidden=true;
      field.readOnly=mode.disabled=pass.disabled=false;
      $('inspector').inert=false;
      pass.value='';
      sync();
      if(!$('welcomeGuide').hidden)field.focus({preventScroll:true});
    }
  }
  sync();
  return {start,sync,reset:()=>{lastClick=0;}};
}
