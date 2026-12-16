import { findInScan, locate, makeViews, visionSource, localEditor } from './scan-views.js';
import { browserVisionSupported, installBrowserVision, removeBrowserVision } from './browser-vision.js';
import { cacheName } from './browser-vision-cache.js';
import { browserCutoutReady, clearBrowserCutout } from './browser-cutout.js';
import { extractScanItem } from './scan-cutout.js';
import { itemActions } from './scan-actions.js';
import { containsKey } from './prompt-plan.mjs';
import './scan-items.css';

const $ = id => document.getElementById(id);
const tips = {
  launchpad: 'Step here to launch upward in Walk Test or Game Test.',
  collectible: 'Collect the marker. The original surface stays visible.',
  checkpoint: 'Return here after falling or getting caught.',
  goal: 'Finish here after collecting all items.',
  challenge: 'Start a new game with a jump pad, a star overhead and a return goal. Requires an empty game.',
};

export function initScanItems({ entry, camera, getSpawn, isRoom, scanUnits }) {
  const dialog = $('scanItemsDialog'), image = $('itemImage'), box = $('itemBox');
  const buttons = [...$('itemViews').children], results = $('itemResults');
  const query = $('itemQuery'), name = $('itemName'), action = $('itemAction');
  const preview = $('itemPreview'), cut = $('itemExtract'), find = $('itemFind');
  const perspective = $('itemPerspective');
  const enable = $('enableBrowserVision'), browserCut = $('itemBrowserExtract');
  const forget = $('forgetBrowserModels'), autoItems = $('itemAuto'), cancel = $('itemCancel');
  const shortcut = $('scanItemsLabel'), batch = $('itemBatch');
  function updateBatch(s) {
    const available = s?.matches.length>1 && action.value==='collectible' && s.matches.includes(s.pick);
    $('itemBatchLabel').hidden=!available;
    if (!available) batch.checked=false;
    else $('itemBatchText').textContent='Use all '+s.matches.length+' matches as collectibles';
    name.disabled=!!s?.busy || batch.checked;
    preview.textContent=batch.checked?'Preview collectibles':'Preview action';
  }
  batch.onchange=()=>updateBatch(session);
  let session, suggestion;
  autoItems.checked = false;
  function signature(model) {
    const root=model.root;
    root.updateWorldMatrix(true,false);
    return JSON.stringify([root.matrixWorld.elements, model.scan.cleanup.mode, getSpawn()?.toArray()]);
  }
  function stopSuggestions() {
    suggestion?.controller.abort();
    suggestion=null;
    shortcut.textContent='Scan items';
  }
  function validSuggestion() {
    if (suggestion && (entry()!==suggestion.model || suggestion.scan!==suggestion.model.scan ||
        signature(suggestion.model)!==suggestion.signature)) stopSuggestions();
    return suggestion;
  }
  // Only the opt-in flag outlives a scene, and only until the page closes.
  // Cache the projected points, never the renders or the original file.
  function suggest() {
    stopSuggestions();
    const model=entry();
    if (!model || !autoItems.checked || dialog.open) return;
    const own=suggestion={ model,scan:model.scan,signature:signature(model),controller:new AbortController() };
    own.promise=analyseImport(own);
  }
  async function analyseImport(own) {
    const {model,controller:{signal}}=own;
    try {
      const source=await visionSource(signal);
      if (own!==validSuggestion()) return;
      if (!source) return stopSuggestions();
      shortcut.textContent='Scanning…';
      await new Promise(requestAnimationFrame);
      if (own!==validSuggestion()) return;
      const views=makeViews(model.root,camera,false,isRoom(model)?getSpawn():null);
      const picks=await findInScan(model.root,views,'',signal,source,text=>{
        own.progress=text;
        own.report?.(text);
      });
      if (own!==validSuggestion()) return;
      own.picks=picks;
      shortcut.textContent=picks.length ? 'Scan items · '+picks.length : 'Scan items';
    } catch { if (suggestion===own) stopSuggestions(); }
  }
  async function followImport(s,own) {
    await task(s,async (signal,progress)=>{
      progress(own.progress || 'Looking for visible items on this device…');
      const stop=()=>{ if (own===suggestion) stopSuggestions(); };
      signal.addEventListener('abort',stop,{once:true});
      own.report=progress;
      try { await own.promise; }
      finally {
        signal.removeEventListener('abort',stop);
        own.report=null;
      }
      if (signal.aborted || !active(s)) return;
      if (own!==validSuggestion() || !own.picks) return message('Could not finish the scan. Try again or mark a surface.',true);
      displayPicks(s,own.picks);
    });
  }
  function reset() { stopSuggestions(); close(); }
  window.addEventListener('pagehide',reset);
  for (const [key, label] of Object.entries(itemActions)) action.add(new Option(label,key));
  action.onchange = () => { $('itemDetail').textContent = tips[action.value]; updateBatch(session); };
  function message(text, error=false) {
    $('itemStatus').textContent = text;
    $('itemStatus').classList.toggle('item-error', error);
  }
  function clearCut() {
    $('itemOutput').hidden = true;
    for (const [id,attr] of [['itemThumb','src'],['itemSave','href']]) {
      const url = $(id).getAttribute(attr);
      if (url) URL.revokeObjectURL(url);
      $(id).removeAttribute(attr);
    }
  }
  function close() {
    session?.work?.abort();
    session?.controller.abort();
    session = null;
    clearCut();
    image.removeAttribute('src');
    results.replaceChildren();
    query.value = name.value = '';
    if (dialog.open) dialog.close();
  }
  dialog.onclose = () => { if (!dialog.open) close(); };
  $('itemsClose').onclick = close;
  function active(s) {
    return s && s === session && dialog.open && s.model === entry();
  }
  function lock(s,busy) {
    s.busy = busy;
    for (const control of [query, find, name, preview, cut, browserCut, enable, forget, autoItems, batch, perspective, ...buttons, ...results.children]) control.disabled = busy;
    cancel.hidden = !busy || !s.work;
    if (!cancel.hidden) cancel.scrollIntoView({block:'nearest'});
    action.disabled = busy || s.lockAction;
    updateBatch(s);
    image.style.cursor = busy ? 'progress' : 'crosshair';
  }
  cancel.onclick = () => {
    session?.work?.abort();
    message('Cancelling…');
  };
  async function configure(s) {
    const [source, extracted, saved] = await Promise.all([
      visionSource(s.controller.signal), browserCutoutReady(),
      browserVisionSupported() ? caches.has(cacheName).catch(()=>false) : false,
    ]);
    if (!active(s)) return;
    s.source=source;
    $('itemsSetup').hidden = !!source;
    $('browserSetup').hidden = !browserVisionSupported();
    $('itemsSearch').hidden = $('itemAutoLabel').hidden = !source;
    cut.hidden = source!=='local';
    browserCut.hidden = source==='local' || !globalThis.crypto?.subtle || !globalThis.WebAssembly;
    browserCut.textContent = extracted ? 'Extract 3D item' : 'Extract 3D item · 18 MB';
    forget.hidden = !saved && !extracted;
  }
  async function task(s, run) {
    if (!active(s) || s.busy) return;
    const work = s.work = new AbortController();
    lock(s,true);
    try {
      await run(work.signal,text=>{ if (active(s) && !work.signal.aborted) message(text); });
    } catch(error) {
      if (active(s) && !work.signal.aborted) message(error.message,true);
    } finally {
      if (active(s)) {
        await configure(s);
        if (active(s)) {
          if (work.signal.aborted) message('Cancelled. No changes applied.');
          s.work=null;
          lock(s,false);
        }
      }
    }
  }
  enable.onclick = async () => {
    const s=session;
    let installed=false;
    await task(s,async (signal,progress)=>{
      progress('Preparing browser storage…');
      await installBrowserVision(signal,progress);
      signal.throwIfAborted();
      installed=true;
      progress('AI search ready. Enter a name or leave it blank to discover items.');
    });
    if (installed && active(s) && s.auto) await search(s);
  };
  forget.onclick = () => {
    const s=session;
    if (!active(s) || s.busy) return;
    stopSuggestions();
    autoItems.checked=false;
    lock(s,true);
    Promise.all([removeBrowserVision(),clearBrowserCutout()]).then(()=>{
      if (active(s)) message('Browser models removed. The scan is unchanged.');
    }).catch(()=>{
      if (active(s)) message('Could not clear browser storage. Check your browser settings.',true);
    }).finally(async ()=>{
      if (!active(s)) return;
      await configure(s);
      if (active(s)) lock(s,false);
    });
  };
  function showView(s, index) {
    if (index===4 && !s.views[4]) s.views[4]=makeViews(s.model.root,camera,true)[0];
    s.index = index;
    image.src = s.views[index].url;
    buttons.forEach((btn,i)=>btn.setAttribute('aria-pressed',i===index));
  }
  function select(s,pick) {
    clearCut();
    $('itemSelection').hidden = box.hidden = !pick;
    s.pick = pick;
    updateBatch(s);
    [...results.children].forEach((btn,i)=>btn.setAttribute('aria-pressed',!!pick && s.matches[i]===pick));
    if (!pick) return;
    showView(s,pick.view);
    const [x,y,r,b] = pick.box;
    Object.assign(box.style,{left:x*100+'%',top:y*100+'%',width:(r-x)*100+'%',height:(b-y)*100+'%'});
    name.value = pick.label.slice(0,65);
    message(pick.count ? 'Possible match in '+pick.count+' view'+(pick.count===1?'':'s')+'. Check the mark or tap to correct it.' :
      'Position marked. Tap again to move it.');
  }
  function render(s) {
    const room = perspective.value==='room';
    s.views = makeViews(s.model.root,camera,false,room ? getSpawn() : null);
    buttons[3].hidden=!room;
    const labels = room ? ['Front','Right','Back','Left'] : ['Top','Front','Back'];
    labels.forEach((label,i)=>buttons[i].textContent=label);
    s.matches=[];
    results.replaceChildren();
    select(s,null);
    showView(s,0);
  }
  perspective.onchange = () => {
    if (!active(session) || session.busy) return;
    try {
      render(session);
      message(session.source ? 'Search these views or tap the image.' : 'Tap the image to mark an item.');
    } catch { message('Could not render this view.',true); }
  };
  buttons.forEach((btn,i)=>btn.onclick=()=>{
    const s = session;
    if (!active(s) || s.busy || s.index===i) return;
    try {
      showView(s,i);
      select(s,null);
      message(i===4?'Search this view or tap a surface. Close and zoom in the editor to reframe.':'Tap a surface to mark it.');
    } catch(error) { message(error.message,true); }
  });
  image.onclick = event => {
    const s = session;
    if (!active(s) || s.busy) return;
    const rect = image.getBoundingClientRect();
    const x = (event.clientX-rect.left)/rect.width, y = (event.clientY-rect.top)/rect.height;
    const half = Math.min(s.pick ? (s.pick.box[2]-s.pick.box[0])/2 : .055, x, y, 1-x, 1-y);
    const hit = locate(s.model.root,s.views[s.index],[x-half,y-half,x+half,y+half]);
    if (!hit) return message('No scan surface here. Tap inside the model.',true);
    select(s,{...hit,view:s.index,label:s.pick ? name.value : query.value.trim() || 'Scanned item'});
  };
  query.oninput = () => {
    if (containsKey(query.value)) { query.value=''; message('Only enter an object name here.',true); }
  };
  function displayPicks(s,picks) {
    results.replaceChildren();
    s.matches=picks;
    if (!picks.length) return message('No clear match. Try another name, zoom in with Current view, or tap the item by hand.');
    const counts=new Map();
    for (const p of picks) {
      const button=document.createElement('button');
      const n=(counts.get(p.label)||0)+1;
      counts.set(p.label,n);
      const index=picks.some(other=>other!==p && other.label===p.label) ? ' '+n : '';
      button.textContent=p.label+index+' · '+p.count+(p.count===1?' view':' views');
      button.onclick=()=>select(s,p);
      results.append(button);
    }
    select(s,picks[0]);
    if (s.all && picks.length>1 && action.value==='collectible') {
      batch.checked=true;
      updateBatch(s);
    }
    s.all=false;
  }
  async function search(s) {
    if (!active(s) || !s.source || s.busy) return;
    const text = query.value.trim();
    if (containsKey(text)) { query.value=''; return message('Only enter an object name here.',true); }
    const single = s.index===4;
    results.replaceChildren();
    select(s,null);
    await task(s,async (signal,progress)=>{
      progress('Looking for '+(text || 'visible items')+' on this device…');
      const views=single?[s.views[4]]:s.views.slice(0,buttons[3].hidden?3:4);
      const picks = await findInScan(s.model.root,views,text,signal,s.source,progress);
      if (!active(s) || signal.aborted) return;
      if (single) for (const p of picks) p.view=4;
      displayPicks(s,picks);
    });
  }
  $('itemsSearch').onsubmit = event => { event.preventDefault(); search(session); };
  preview.onclick = () => {
    const s = session;
    if (!active(s) || s.busy || !s.pick) return;
    try {
      s.onPreview(batch.checked?s.matches:{...s.pick,label:name.value.trim() || s.pick.label},action.value);
      close();
    } catch(error) { message(error.message,true); }
  };
  cut.onclick = browserCut.onclick = event => {
    const s = session;
    if (!active(s) || s.busy || !s.pick) return;
    const browser=event.currentTarget===browserCut;
    clearCut();
    task(s,async (signal,progress)=>{
      progress('Isolating the visible surface…');
      const result = await extractScanItem({ ...s.pick, root:s.model.root, unitsPerMeter:scanUnits(s.model), signal,browser });
      if (!active(s) || signal.aborted) return;
      $('itemThumb').src = URL.createObjectURL(result.preview);
      $('itemSave').href = URL.createObjectURL(result.blob);
      $('itemOutput').hidden = false;
      progress('Surface extracted. Your original scan is unchanged.');
      $('itemSave').scrollIntoView({block:'nearest'});
    });
  };
  async function open({ query:term='', action:role, lockAction=false, auto=false, all=false, onPreview }) {
    if (!entry() || dialog.open) return;
    const cached=!term && validSuggestion();
    if (term && !suggestion?.picks) stopSuggestions();
    const s = session = {model:entry(),controller:new AbortController(),matches:[],lockAction,onPreview,auto,all};
    action.value = role || 'launchpad';
    action.onchange();
    query.value = term;
    $('itemsSetup').hidden = $('itemsSearch').hidden = $('itemAutoLabel').hidden = forget.hidden = true;
    $('itemsSetup').querySelector('details').open = false;
    $('itemsDownload').hidden = localEditor();
    select(s,null);
    lock(s,true);
    message('Preparing scan views…');
    dialog.showModal();
    dialog.scrollTop=0;
    try {
      await new Promise(requestAnimationFrame);
      if (!active(s)) return;
      perspective.hidden = !getSpawn();
      perspective.value = !perspective.hidden && isRoom(s.model) ? 'room' : 'overview';
      render(s);
      await configure(s);
      if (!active(s)) return;
      lock(s,false);
      message(s.source ? 'Search in English, leave blank to discover items or tap the image.' :
        'Tap '+(term || 'a surface')+' in the image to mark it by hand, or set up AI search.');
      if (cached?.picks && cached===validSuggestion()) displayPicks(s,cached.picks);
      else if (cached && cached===validSuggestion()) await followImport(s,cached);
      else if (auto && s.source) await search(s);
    } catch(error) { if (active(s)) message('Could not render this scan. Close and try a smaller model.',true); }
  }
  return { open, reset, suggest, stopSuggestions, hasScan() { validSuggestion(); return !!entry(); } };
}
