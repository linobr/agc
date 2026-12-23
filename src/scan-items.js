import { findInScan, locate, makeViews, nativeReady, visionSource, localEditor } from './scan-views.js';
import { browserVisionStatus, installBrowserVision, removeBrowserVision } from './browser-vision.js';
import { browserCutoutReady, clearBrowserCutout } from './browser-cutout.js';
import { describeCopy, prepareCopy } from './scan-copy.js';
import { extractScanItem } from './scan-cutout.js';
import { itemActions } from './scan-actions.js';
import { containsKey } from './prompt-plan.mjs';
import { initItemStudio } from './item-studio.js';
import './scan-items.css';

const $ = id => document.getElementById(id);
const tips = {
  launchpad: 'Step here to launch upward in Walk Test or Game Test.',
  collectible: 'Collect the marker. The original surface stays visible.',
  checkpoint: 'Return here after falling or getting caught.',
  goal: 'Finish here after collecting all items.',
  challenge: 'Start a new game with a jump pad, a star overhead and a return goal. Requires an empty game.',
};

export function initScanItems({ entry, camera, renderer, getSpawn, isRoom, scanUnits, decodeGLB, cleanNode, insert, download }) {
  const studio=initItemStudio({decodeGLB,cleanNode,insert,download});
  const dialog = $('scanItemsDialog'), image = $('itemImage'), box = $('itemBox');
  const buttons = [...$('itemViews').children], results = $('itemResults');
  const query = $('itemQuery'), name = $('itemName'), action = $('itemAction');
  const preview = $('itemPreview'), cut = $('itemExtract'), find = $('itemFind');
  const perspective = $('itemPerspective');
  const enable = $('enableBrowserVision'), discover = $('enableBrowserDiscovery'), browserCut = $('itemBrowserExtract');
  const forget = $('forgetBrowserModels'), autoItems = $('itemAuto'), cancel = $('itemCancel');
  const shortcut = $('scanItemsLabel'), batch = $('itemBatch');
  const copy = $('itemCopy');
  const size = $('itemSize'), zoom = $('itemZoom'), detail = $('itemZoomImage');
  const diameter = s => s.pick.diameter * size.valueAsNumber / 100;
  // Magnify the local scan thumbnail. Moving the slider needs no further
  // rendering, network requests or changes to the detector's cached picks.
  function drawMark(s) {
    const [l,t,r,b] = s.pick.box;
    const [x,y]=s.pick.anchor ?? [(l+r)/2,(t+b)/2];
    const span=Math.max(r-l,b-t), width=span*size.valueAsNumber/100;
    const windowWidth=Math.min(.21,Math.max(.025,span*1.5,width*1.15));
    s.detail={x,y,windowWidth};
    Object.assign(box.style,{left:(x-width/2)*100+'%',top:(y-width/2)*100+'%',width:width*100+'%',height:width*100+'%'});
    Object.assign(detail.style,{width:100/windowWidth+'%',transform:'translate('+-x*100+'%,'+-y*100+'%)'});
    $('itemZoomRing').style.width=width/windowWidth*100+'%';
    $('itemSizeValue').value=size.value+'%';
    size.setAttribute('aria-valuetext',size.value+' percent');
  }
  size.oninput = () => {
    const s=session;
    if (!active(s) || s.busy || !s.pick || batch.checked) return;
    const extracted=!!s.mask;
    clearCut();
    drawMark(s);
    syncCopy(s);
    if (extracted) message('Size changed. Extract again for an updated outline or use the round area.');
  };
  function syncCopy(s) {
    const available = !batch.checked && ['collectible','launchpad','challenge'].includes(action.value);
    $('itemCopyOptions').hidden = !available;
    $('itemCopyHint').hidden = !available || !copy.checked;
    $('itemCopyHint').textContent = s?.mask
      ? 'Place the extracted surface nearby. Move it or change its spin in Advanced → Gameplay. The original stays visible.'
      : 'Copy a round patch around the mark to clear ground nearby. The original stays visible. For a closer outline, extract the item first.';
    $('itemDetail').hidden = available && copy.checked && action.value === 'collectible';
  }
  copy.onchange = () => syncCopy(session);
  function updateBatch(s) {
    const available = s?.matches.length>1 && action.value==='collectible' && s.matches.includes(s.pick);
    $('itemBatchLabel').hidden=!available;
    if (!available) batch.checked=false;
    else $('itemBatchText').textContent='Use all '+s.matches.length+' matches as collectibles';
    $('itemAdjust').hidden=!s?.pick || batch.checked;
    name.disabled=!!s?.busy || batch.checked;
    syncCopy(s);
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
      const source=await visionSource(signal,'discover');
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
    if (session) session.mask = null;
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
    detail.removeAttribute('src');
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
    for (const control of [$('studioOpen'), $('studioSuggest'), query, find, name, size, zoom, preview, copy, cut, browserCut, enable, discover, forget, autoItems, batch, perspective, ...buttons, ...results.children]) control.disabled = busy;
    syncSearch(s);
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
  const purpose = () => query.value.trim() ? 'named' : 'discover';
  const megabytes = bytes => Math.ceil(bytes/1e5)/10 + ' MB';
  function syncSearch(s) {
    if (!s.vision) return;
    const ready = s.native || s.vision[purpose()]?.ready;
    s.source = s.native ? 'local' : ready ? 'browser' : null;
    find.disabled = s.busy || !ready;
    for (const [button,key] of [[enable,'named'],[discover,'discover']]) {
      const plan = s.vision[key];
      if (!plan || plan.ready) continue;
      button.disabled = s.busy || (s.vision.availableBytes !== null && s.vision.availableBytes < plan.missingBytes);
    }
  }
  async function configure(s) {
    const [native, extracted, status] = await Promise.all([
      nativeReady(s.controller.signal), browserCutoutReady(), browserVisionStatus(),
    ]);
    if (!active(s)) return;
    s.native=native;
    s.vision=status;
    const named=native || status.named?.ready, all=native || status.discover?.ready;
    $('itemsSetup').hidden = !!(named && all);
    $('browserSetup').hidden = !status.supported;
    $('itemsSearch').hidden = !named && !all;
    $('itemAutoLabel').hidden = !all;
    if (!all) autoItems.checked=false;
    query.placeholder = all ? 'Object name (optional)' : 'Enter an object name';
    if (status.supported) {
      enable.hidden = named;
      discover.hidden = all;
      enable.textContent = 'Search by name · '+megabytes(status.named.missingBytes);
      discover.textContent = 'Discover items · '+megabytes(status.discover.missingBytes);
      const available = status.availableBytes;
      const short = available !== null && [status.named,status.discover].some(plan=>plan.missingBytes>available);
      $('visionStorage').textContent = 'Optional model downloads plus about 28 MB of tools. Images stay here.' +
        (available === null ? '' : ' Estimated free space: '+megabytes(available)+'.') +
        (short ? ' Free up space for disabled options or mark an item by hand.' : '');
    }
    cut.hidden = !native;
    browserCut.hidden = native || !globalThis.crypto?.subtle || !globalThis.WebAssembly;
    browserCut.textContent = extracted ? 'Extract 3D item' : 'Extract 3D item · 18 MB';
    forget.hidden = !status.stored && !extracted;
    syncSearch(s);
  }
  function searchTip(s) {
    if (s.native || s.vision.named?.ready && s.vision.discover?.ready)
      return 'Search in English, leave blank to discover items or tap the image.';
    if (s.vision.named?.ready) return 'Enter an object name in English or tap the image.';
    if (s.vision.discover?.ready) return 'Leave the field blank to discover items. Download Search by name for a specific object.';
    return 'Tap '+(query.value.trim() || 'a surface')+' in the image to mark it by hand, or set up AI search.';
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
  async function install(key) {
    const s=session;
    if (!active(s) || s.busy || !s.vision?.[key]) return;
    let installed=false;
    await task(s,async (signal,progress)=>{
      progress('Preparing browser storage…');
      await installBrowserVision(signal,progress,key,s.vision[key].missingBytes);
      signal.throwIfAborted();
      installed=true;
    });
    if (!installed || !active(s)) return;
    message('AI search ready. '+searchTip(s));
    if (s.auto && key===purpose() && s.source) await search(s);
  }
  enable.onclick = () => install('named');
  discover.onclick = () => install('discover');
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
  function select(s,pick,percentage=100) {
    clearCut();
    $('studioOpen').hidden = $('itemSelection').hidden = box.hidden = !pick;
    s.pick = pick;
    updateBatch(s);
    [...results.children].forEach((btn,i)=>btn.setAttribute('aria-pressed',!!pick && s.matches[i]===pick));
    if (!pick) {
      detail.removeAttribute('src');
      return;
    }
    showView(s,pick.view);
    size.value=percentage;
    detail.src=s.views[pick.view].url;
    drawMark(s);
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
  function mark(s,x,y) {
    if (!active(s) || s.busy) return;
    const old=s.pick?.box;
    const half=Math.min(old ? Math.max(old[2]-old[0],old[3]-old[1])/2 : .055, x, y, 1-x, 1-y);
    const hit=locate(s.model.root,s.views[s.index],[x-half,y-half,x+half,y+half]);
    if (!hit) return message('No scan surface here. Tap inside the model.',true);
    select(s,{...hit,view:s.index,label:s.pick ? name.value : query.value.trim() || 'Scanned item'},
      old ? size.valueAsNumber : 100);
  }
  for (const id of ['studioOpen','studioSuggest']) $(id).onclick=()=>{
    const s=session;
    if(!active(s)||s.busy) return;
    try {
      const manual=id==='studioOpen';
      const pick=manual?{...s.pick,diameter:diameter(s)}:null;
      studio(s.model.root,pick,manual?name.value:'');
    } catch(error) {message(error.message,true);}
  };
  image.onclick = event => {
    const rect=image.getBoundingClientRect();
    mark(session,(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);
  };
  zoom.onclick = event => {
    if (!event.detail || !session?.pick) return;
    const rect=zoom.getBoundingClientRect(), {x,y,windowWidth}=session.detail;
    mark(session,x+((event.clientX-rect.left)/rect.width-.5)*windowWidth,
      y+((event.clientY-rect.top)/rect.height-.5)*windowWidth);
  };
  zoom.onkeydown = event => {
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if (!delta || !session?.pick) return;
    event.preventDefault();
    const {x,y,windowWidth}=session.detail;
    mark(session,x+delta[0]*windowWidth/80,y+delta[1]*windowWidth/80);
  };
  query.oninput = () => {
    if (!active(session)) return;
    if (containsKey(query.value)) { query.value=''; message('Only enter an object name here.',true); }
    syncSearch(session);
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
    if (!active(s) || s.busy) return;
    syncSearch(s);
    if (!s.source) return message(searchTip(s));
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
    task(s, async (signal, progress) => {
      const picked = { ...s.pick, diameter:diameter(s), label:name.value.trim() || s.pick.label };
      if (!$('itemCopyOptions').hidden && copy.checked) {
        picked.scanCopy = describeCopy(s.model, picked, s.mask);
        prepareCopy(renderer, s.model, picked.scanCopy);
      }
      await s.onPreview(batch.checked?s.matches:picked,action.value,signal,progress);
      if (active(s) && !signal.aborted) close();
    });
  };
  cut.onclick = browserCut.onclick = event => {
    const s = session;
    if (!active(s) || s.busy || !s.pick) return;
    const browser=event.currentTarget===browserCut;
    clearCut();
    syncCopy(s);
    task(s,async (signal,progress)=>{
      progress('Isolating the visible surface…');
      const result = await extractScanItem({ ...s.pick, diameter:diameter(s), root:s.model.root, unitsPerMeter:scanUnits(s.model), signal,browser });
      if (!active(s) || signal.aborted) return;
      $('itemThumb').src = URL.createObjectURL(result.preview);
      $('itemSave').href = URL.createObjectURL(result.blob);
      $('itemOutput').hidden = false;
      s.mask = result.mask;
      if (!$('itemCopyOptions').hidden) copy.checked = true;
      syncCopy(s);
      progress('Surface extracted. Your original scan is unchanged.');
      $('itemSave').scrollIntoView({block:'nearest'});
    });
  };
  async function open({ query:term='', action:role, copy:rotating=false, lockAction=false, auto=false, all=false, onPreview }) {
    if (!entry() || dialog.open) return;
    const cached=!term && validSuggestion();
    if (term && !suggestion?.picks) stopSuggestions();
    const s = session = {model:entry(),controller:new AbortController(),matches:[],lockAction,onPreview,auto,all};
    copy.checked = rotating;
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
      message(searchTip(s));
      if (cached?.picks && cached===validSuggestion()) displayPicks(s,cached.picks);
      else if (cached && cached===validSuggestion()) await followImport(s,cached);
      else if (auto && s.source) await search(s);
    } catch(error) { if (active(s)) message('Could not render this scan. Close and try a smaller model.',true); }
  }
  return { open, reset, suggest, stopSuggestions, hasScan() { validSuggestion(); return !!entry(); } };
}
