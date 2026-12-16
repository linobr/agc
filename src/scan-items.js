import { findInScan, locate, makeViews, visionReady, localEditor } from './scan-views.js';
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
  let session;
  for (const [key, label] of Object.entries(itemActions)) action.add(new Option(label,key));
  action.onchange = () => { $('itemDetail').textContent = tips[action.value]; };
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
    for (const control of [query, find, name, preview, cut, perspective, ...buttons, ...results.children]) control.disabled = busy;
    action.disabled = busy || s.lockAction;
    image.style.cursor = busy ? 'progress' : 'crosshair';
  }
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
      message(session.ready ? 'Search these views or tap the image.' : 'Tap the image to mark an item.');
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
  async function search(s) {
    if (!active(s) || !s.ready || s.busy) return;
    const text = query.value.trim();
    if (containsKey(text)) { query.value=''; return message('Only enter an object name here.',true); }
    const single = s.index===4;
    results.replaceChildren();
    select(s,null);
    lock(s,true);
    message('Looking for '+(text || 'visible items')+' on this device…');
    try {
      const picks = await findInScan(s.model.root,single?[s.views[4]]:s.views.slice(0,buttons[3].hidden?3:4),text,s.controller.signal);
      if (!active(s)) return;
      if (!picks.length) return message('No clear match. Try another name, zoom in with Current view, or tap the item by hand.');
      s.matches = picks;
      for (const p of picks) {
        if (single) p.view=4;
        const button=document.createElement('button');
        button.textContent=p.label+' · '+p.count+(p.count===1?' view':' views');
        button.onclick=()=>select(s,p);
        results.append(button);
      }
      select(s,picks[0]);
    } catch(error) { if (active(s)) message(error.message,true); }
    finally { if (active(s)) lock(s,false); }
  }
  $('itemsSearch').onsubmit = event => { event.preventDefault(); search(session); };
  preview.onclick = () => {
    const s = session;
    if (!active(s) || s.busy || !s.pick) return;
    try {
      s.onPreview({...s.pick,label:name.value.trim() || s.pick.label},action.value);
      close();
    } catch(error) { message(error.message,true); }
  };
  cut.onclick = async () => {
    const s = session;
    if (!active(s) || s.busy || !s.pick || !s.ready) return;
    clearCut();
    lock(s,true);
    message('Isolating the visible surface…');
    try {
      const root = s.model.root;
      const result = await extractScanItem({ ...s.pick, root, unitsPerMeter:scanUnits(s.model), signal:s.controller.signal });
      if (!active(s)) return;
      $('itemThumb').src = URL.createObjectURL(result.preview);
      $('itemSave').href = URL.createObjectURL(result.blob);
      $('itemOutput').hidden = false;
      message('Surface extracted. Your original scan is unchanged.');
      $('itemSave').scrollIntoView({block:'nearest'});
    } catch(error) { if (active(s)) message(error.message,true); }
    finally { if (active(s)) lock(s,false); }
  };
  async function open({ query:term='', action:role, lockAction=false, auto=false, onPreview }) {
    if (!entry() || dialog.open) return;
    const s = session = {model:entry(),controller:new AbortController(),matches:[],lockAction,onPreview};
    action.value = role || 'launchpad';
    action.onchange();
    query.value = term;
    $('itemsSetup').hidden = $('itemsSearch').hidden = cut.hidden = true;
    $('itemsSetup').open = false;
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
      s.ready = await visionReady(s.controller.signal);
      if (!active(s)) return;
      $('itemsSetup').hidden = s.ready;
      $('itemsSearch').hidden = cut.hidden = !s.ready;
      lock(s,false);
      message(s.ready ? 'Search by English name, leave blank to discover items or tap to mark one.' :
        'Tap '+(term || 'a surface')+' in the image to mark it by hand. Automatic search needs AGC Local with scan AI.');
      if (auto && s.ready) await search(s);
    } catch(error) { if (active(s)) message('Could not render this scan. Close and try a smaller model.',true); }
  }
  return { open, close, hasScan:()=>!!entry() };
}
