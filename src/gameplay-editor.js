import { attachedTo, checkPropRemoval } from './prop-actions.js';
import { sceneryHitsObject } from './scenery-clearance.js';
import * as THREE from 'three';
import { ACTION_TYPES, COLLECTIBLE_SHAPES, GAME_TYPES, GAME_LIMITS, validateGameplay } from './gameplay.js';
import { createEnemy } from './enemies.js';
import { availableName, nextEnemyName } from './prompt-intent.js';
import { makeEnemyModel } from './enemy-model.js';
import { makeCollectibleModel } from './collectible-model.js';
import { createStarterGame } from './starter-game.js';
import { createCheckpoint } from './challenges.js';
import { createLaunchpad } from './launchpad.js';
import { makeLaunchpadModel } from './launchpad-model.js';
import { makeGateModel } from './gate.js';
const $ = id => document.getElementById(id);
const colors = { trigger:0x3485dd, goal:0x23a965, checkpoint:0x1872ee };
const labels = { showMessage:'Show message', activate:'Activate object', deactivate:'Deactivate object', completeObjective:'Mark objective complete', finishGame:'Finish game' };
const option = (value,text) => { const o=document.createElement('option'); o.value=value; o.textContent=text; return o; };

function initiallyOpen(gate, definitions) {
  return !gate.checkpointGate && !definitions.some(o => o.type==='collectible' && !o.optional);
}

function optionalFlag(editor, field, text) {
  const label = document.createElement('label'), input = document.createElement('input');
  label.className = 'walk-toggle';
  input.type = 'checkbox';
  input.onchange = () => editor.edit(o => {
    if (input.checked) o[field] = true;
    else {
      delete o[field];
      if (field==='gate') delete o.checkpointGate;
    }
  });
  label.append(input, ' ' + text);
  return input;
}

export class GameplayEditor {
  constructor(scene, { copy, busy, select, position, walk, route, scenery, enemyPosition, notify, change }) {
    this.launchpads = new Set();
    this.copy = copy;
    $('copySpeed').onchange = () => this.edit(o => {
      if (o.scanCopy) o.scanCopy.speed = $('copySpeed').valueAsNumber;
    });
    this.previewGroup = new THREE.Group(); scene.add(this.previewGroup);
    this.group=new THREE.Group(); scene.add(this.group); this.definitions=[]; this.nodes=new Map(); this.selectedId=null;
    this.busy=busy; this.onSelect=select; this.position=position; this.notify=notify; this.onChange=change;
    this.enemyPosition=enemyPosition; this.walk=walk; this.route=route; this.scenery=scenery;
    for (const type of GAME_TYPES) $(`add${type[0].toUpperCase()+type.slice(1)}`).onclick=()=>this.add(type);
    const appearance = $('collectibleShape');
    appearance.replaceChildren(option('gem', 'Gold gem'),
      ...Object.entries(COLLECTIBLE_SHAPES).map(([key, label]) => option(key, label)));
    appearance.onchange = () => this.edit(o => {
      if (o.type !== 'collectible') return;
      if (appearance.value === 'gem') delete o.shape;
      else if (Object.hasOwn(COLLECTIBLE_SHAPES, appearance.value)) o.shape = appearance.value;
    });
    for (const field of ['behavior','speed','radius','axis']) {
      const input = $(`enemy${field[0].toUpperCase() + field.slice(1)}`);
      input.onchange = () => this.edit(o => {
        if (o.type === 'enemy') o[field] = field === 'speed' || field === 'radius' ? input.valueAsNumber : input.value;
      });
    }
    $('gameObjectSelect').onchange=()=>this.select($('gameObjectSelect').value || null);
    $('gameDelete').onclick=()=>this.remove();
    $('gameName').onchange=()=>this.edit(o=>{ const name=$('gameName').value.trim(); if (!name || name.length>100) throw new Error('Use a name with 1–100 characters.'); o.name=name; });
    $('gameEnabled').onchange=()=>this.edit(o=>{o.enabled=$('gameEnabled').checked;});
    $('gameRequireAll').onchange=()=>this.edit(o=>{o.requireAll=$('gameRequireAll').checked;});
    this.requireCheckpoints = optionalFlag(this, 'requireCheckpoints', 'Require checkpoints in list order');
    this.gate = optionalFlag(this, 'gate', 'Solid gate until all required items are collected');
    this.checkpointGate = optionalFlag(this, 'checkpointGate', 'Also wait for checkpoints');
    this.optional = optionalFlag(this, 'optional', 'Bonus only · not required to finish');
    $('collectibleOptions').after(this.optional.parentElement);
    $('gameRuleSection').before(this.checkpointGate.parentElement);
    $('gameGoalOptions').append(this.requireCheckpoints.parentElement);
    $('gameRuleSection').before(this.gate.parentElement);
    for (const field of ['position','size']) for (const axis of ['x','y','z']) $(`game-${field}-${axis}`).onchange=()=>this.edit(o=>{
      const values=['x','y','z'].map(a=>$(`game-${field}-${a}`).value === '' ? NaN : Number($(`game-${field}-${a}`).value));
      const [min,max]=field==='size' ? [.1,100] : [-1e6,1e6];
      if (!values.every(n=>Number.isFinite(n) && n>=min && n<=max)) throw new Error(`${field}: use values from ${min} to ${max}.`);
      o[field]=values;
    });
    $('gameAddRule').onclick=()=>this.edit(o=>{ if(o.rules.length<8) o.rules.push({event:o.type==='trigger'?'enter':'collected',action:{type:'showMessage',text:'You found something!'}}); });
    this.render();
  }
  get selected() { return this.definitions.find(o=>o.id===this.selectedId); }
  add(type) {
    if(this.busy()) return;
    if(this.definitions.length>=GAME_LIMITS.objects) return this.notify('Maximum 100 gameplay objects.');
    let base=this.position();
    const scenery = this.scenery?.() || [];
    const hasCollectibles = this.definitions.some(o => o.type === 'collectible');
    // Use a verified destination for a first goal or first pickup. A goal added
    // after pickups becomes a return goal. Never move an existing object.
    if ((type === 'goal' && this.definitions.every(o => o.type === 'launchpad')) || (type === 'collectible' && !hasCollectibles)) {
      const route = createStarterGame(this.walk?.(), 1, null, scenery, this.definitions.filter(o => o.type === 'launchpad'))?.route;
      if (route) base = new THREE.Vector3().fromArray(route[(route.length - 1) / 2]);
    }
    let o;
    if (type === 'checkpoint' || type === 'launchpad') {
      const state = { walk: this.walk(), definitions: this.definitions, route: this.route?.(), scenery };
      try { o = type === 'launchpad' ? createLaunchpad(state) : createCheckpoint(state).object; }
      catch (error) { return this.notify(error.message); }
    } else if (type === 'enemy') {
      const count = this.definitions.filter(o => o.type === 'enemy').length;
      if (count >= GAME_LIMITS.enemies) return this.notify('Maximum 8 enemies. Remove one before adding another.');
      const center = this.enemyPosition ? this.enemyPosition() : [base.x + 2, base.y + 0.6, base.z];
      if (!center) return this.notify('No clear position for an enemy. Check the walkable floor and move the spawn to an open area.');
      o = createEnemy(center);
      o.name = nextEnemyName(this.definitions);
    } else o={id:THREE.MathUtils.generateUUID(),name:availableName(this.definitions,type[0].toUpperCase()+type.slice(1),this.definitions.length+1),type,
      position:[base.x,base.y+(type==='collectible'?.7:1),base.z],size:type==='collectible'?[.5,.5,.5]:[2,2,2],enabled:true,rules:[],
      ...(type==='goal'?{requireAll:hasCollectibles}:{})};
    if (type !== 'trigger' && scenery.some(item => sceneryHitsObject(item, o)))
      return this.notify('Scenery occupies this spot. Move the scenery or choose a different start.');
    this.definitions.push(o); this.createNode(o); this.select(o.id); this.onChange();
  }
  tickLaunchpads(dt) {
    let animated = false;
    for (const node of this.launchpads) {
      if (node.visible && node.parent.visible && node.userData.spin(dt)) animated = true;
    }
    return animated;
  }
  makeNode(o) {
    if (o.gate) {
      const root = makeGateModel();
      root.traverse(node => { node.userData.gameId = o.id; });
      return root;
    }
    if (o.scanCopy) {
      const copy = this.copy(o);
      if (copy.userData.spin) this.launchpads.add(copy);
      return copy;
    }
    if (o.type === 'launchpad') {
      const root = makeLaunchpadModel(o.surface);
      root.traverse(node => { node.userData.gameId = o.id; });
      root.userData.setPadState(o.enabled, false);
      if (root.userData.spin) this.launchpads.add(root);
      return root;
    }
    if (o.type === 'collectible') {
      const root = makeCollectibleModel(o.shape,o.optional);
      root.userData.gameId = o.id;
      return root;
    }
    if (o.type === 'enemy') {
      const root = makeEnemyModel();
      root.traverse(node => { node.userData.gameId = o.id; });
      return root;
    }
    const root=new THREE.Group(); root.userData.gameId=o.id;
    const geometry=new THREE.BoxGeometry(1,1,1);
    const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:colors[o.type],transparent:true,opacity:.18,depthWrite:false}));
    root.add(mesh,new THREE.LineSegments(new THREE.EdgesGeometry(geometry),new THREE.LineBasicMaterial({color:colors[o.type]})));
    if (o.type === 'checkpoint') {
      const flag = new THREE.Mesh(new THREE.BoxGeometry(.46,.21,.045), new THREE.MeshBasicMaterial({color:colors.checkpoint}));
      flag.position.set(.05,.33,0);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(.023,.032,.95,10), new THREE.MeshStandardMaterial({ color:0xf2faff }));
      pole.position.set(-.19,-.025,0);
      const ring = new THREE.Mesh(new THREE.RingGeometry(.36,.47,32), new THREE.MeshBasicMaterial({color:colors.checkpoint, side:THREE.DoubleSide}));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -.48;
      root.add(flag, pole, ring);
    }
    if (o.type==='goal') {
      // Keep the walking area visible in play mode. Only the editor shows the full volume.
      const pad=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),
        new THREE.MeshBasicMaterial({color:colors.goal,transparent:true,opacity:0.55,depthWrite:false}));
      pad.visible=false;
      root.add(pad);
    }
    return root;
  }
  createNode(o) {
    const root = this.makeNode(o);
    this.nodes.set(o.id, root);
    this.group.add(root);
    this.updateNode(o);
  }
  // Keep previews outside the authored scene graph and the hit-test list.
  showPreview(proposal) {
    for (const node of [...this.previewGroup.children]) this.disposeNode(node);
    this.group.visible = !proposal;
    if (!proposal) return;
    for (const o of proposal.definitions) {
      const node = this.makeNode(o);
      this.updateNode(o, node);
      if (o.type === 'enemy') node.userData.animate(null, true, o.enabled);
      if (o.type === 'collectible') node.userData.animate(0, false, o.enabled);
      if (o.gate) node.userData.setGateState(initiallyOpen(o,proposal.definitions), o.enabled, false);
      this.previewGroup.add(node);
    }
    const path = proposal.route;
    if (path?.length) {
      const points = path.slice(0, (path.length + 1) / 2).map(([x,y,z]) => new THREE.Vector3(x, y + 0.12, z));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineDashedMaterial({ color: 0x07644a, dashSize: 0.22, gapSize: 0.11 }));
      line.computeLineDistances();
      this.previewGroup.add(line);
    }
  }
  updateNode(o, root = this.nodes.get(o.id)) {
    root.position.fromArray(o.position);
    if (o.type !== 'enemy') root.scale.fromArray(o.size);
    root.userData.resizeCopy?.(o);
    root.updateMatrixWorld(true);
  }
  disposeNode(root) {
    this.launchpads.delete(root);
    root.userData.disposeCopy?.();
    root.traverse(n=>{n.geometry?.dispose();n.material?.dispose();});
    root.removeFromParent();
  }
  load(definitions) {
    validateGameplay(definitions);
    for(const n of this.nodes.values()) this.disposeNode(n);
    this.nodes.clear(); this.definitions=structuredClone(definitions); this.selectedId=null;
    for(const o of this.definitions) this.createNode(o);
    this.render(); this.sync();
    this.onChange();
  }
  select(id, announce=true) {
    if(this.busy()) return;
    this.selectedId=id;
    if(id && announce) this.onSelect();
    this.render(); this.sync();
  }
  pick(raycaster) {
    if (!this.group.visible) return null;
    const hit=raycaster.intersectObjects(this.group.children,true).find(hit=>hit.object.visible);
    return hit ? {id:hit.object.userData.gameId || hit.object.parent.userData.gameId,distance:hit.distance} : null;
  }
  edit(change) {
    if(this.busy() || !this.selected) return;
    const old=structuredClone(this.selected);
    try {
      change(this.selected);
      validateGameplay(this.definitions);
      if (this.selected.shape !== old.shape || this.selected.optional !== old.optional || this.selected.gate !== old.gate) {
        this.disposeNode(this.nodes.get(old.id));
        this.createNode(this.selected);
      } else this.updateNode(this.selected);
    }
    catch(error) { Object.assign(this.selected,old); this.notify(error.message); }
    this.render(); this.sync();
    this.onChange();
  }
  remove() {
    if(this.busy() || !this.selected) return;
    if (this.scenery?.().some(item => attachedTo(item, this.selected))) {
      try { checkPropRemoval(this.definitions, this.selected); }
      catch (error) { return this.notify(error.message); }
    }
    const id=this.selectedId; let removed=0;
    this.definitions=this.definitions.filter(o=>o.id!==id);
    for(const o of this.definitions) o.rules=o.rules.filter(r=>{ if(r.action.targetId===id){removed++;return false;} return true; });
    this.disposeNode(this.nodes.get(id)); this.nodes.delete(id); this.selectedId=null; this.render(); this.sync(); this.onChange();
    if(removed) this.notify(`Deleted object and ${removed} referencing rule(s).`);
  }
  render() {
    $('gameObjectSelect').replaceChildren(option('','Select gameplay object'),...this.definitions.map(o=>option(o.id,`${o.name} · ${o.gate ? 'gate' : o.type}`)));
    $('gameObjectSelect').value=this.selectedId || '';
    const o=this.selected; $('gameProperties').hidden=!o; $('gameCount').textContent=`${this.definitions.length}/100`;
    if(!o) return;
    $('gameName').value=o.name; $('gameEnabled').checked=o.enabled;
    for(const field of ['position','size']) ['x','y','z'].forEach((a,i)=>{$(`game-${field}-${a}`).value=o[field][i];});
    $('gameGoalOptions').hidden=o.type!=='goal'; $('gameRequireAll').checked=!!o.requireAll;
    this.requireCheckpoints.checked = !!o.requireCheckpoints;
    this.gate.parentElement.hidden = o.type !== 'trigger';
    this.gate.checked = !!o.gate;
    this.checkpointGate.parentElement.hidden = !o.gate;
    this.checkpointGate.checked = !!o.checkpointGate;
    this.optional.parentElement.hidden = o.type!=='collectible';
    this.optional.checked = !!o.optional;
    this.gate.disabled = !!o.rules.length;
    this.gate.parentElement.title = o.rules.length ? 'Remove trigger rules to use a solid gate.' : '';
    $('collectibleOptions').hidden = o.type !== 'collectible' || !!o.scanCopy;
    $('copyOptions').hidden = !o.scanCopy;
    if (o.scanCopy) $('copySpeed').value = o.scanCopy.speed;
    $('collectibleShape').value = o.shape || 'gem';
    const enemy = o.type === 'enemy';
    $('enemyOptions').hidden = !enemy;
    const attached = this.scenery?.().some(item => attachedTo(item, o));
    $('attachedPropHint').hidden = !attached;
    for (const axis of ['x', 'y', 'z']) {
      $(`game-position-${axis}`).disabled = !!attached;
      $(`game-size-${axis}`).disabled = enemy || !!attached;
    }
    if (enemy) {
      $('enemyBehavior').value = o.behavior;
      $('enemyAxis').value = o.axis;
      $('enemySpeed').value = o.speed;
      $('enemyRadius').value = o.radius;
      $('enemyAxis').disabled = o.behavior !== 'patrol';
      $('enemySpeed').disabled = $('enemyRadius').disabled = o.behavior === 'guard';
    }
    $('checkpointHelp').hidden = o.type !== 'checkpoint';
    $('launchpadHelp').hidden = o.type !== 'launchpad';
    $('gameRuleSection').hidden = !!o.gate || (o.type !== 'trigger' && o.type !== 'collectible');
    $('gameRules').replaceChildren();
    $('gameAddRule').disabled=o.rules.length>=8;
    o.rules.forEach((rule,i)=>{
      const row=document.createElement('div'); row.className='game-rule';
      const event=document.createElement('select'); event.setAttribute('aria-label',`Rule ${i+1} event`);
      for(const v of o.type==='trigger'?['enter','leave']:['collected']) event.append(option(v,{enter:'Player enters zone',leave:'Player leaves zone',collected:'Collectible collected'}[v]));
      event.value=rule.event; event.onchange=()=>this.edit(o=>{o.rules[i].event=event.value;});
      const action=document.createElement('select'); action.setAttribute('aria-label',`Rule ${i+1} action`);
      for(const type of ACTION_TYPES) action.append(option(type,labels[type])); action.value=rule.action.type;
      action.onchange=()=>this.edit(o=>{ const type=action.value; o.rules[i].action={type,...(type==='showMessage'?{text:'You found something!'}:type==='completeObjective'?{objective:'Find the exit'}:['activate','deactivate'].includes(type)?{targetId:o.id}:{})}; });
      row.append(event,action);
      const a=rule.action;
      if(['activate','deactivate'].includes(a.type)) {
        const target=document.createElement('select'); target.setAttribute('aria-label',`Rule ${i+1} target`);
        for(const targetObject of this.definitions) target.append(option(targetObject.id,targetObject.name));
        target.value=a.targetId; target.onchange=()=>this.edit(o=>{o.rules[i].action.targetId=target.value;}); row.append(target);
      } else if(['showMessage','completeObjective'].includes(a.type)) {
        const input=document.createElement('input'), field=a.type==='showMessage'?'text':'objective';
        input.setAttribute('aria-label',`Rule ${i+1} ${field}`); input.maxLength=field==='text'?500:100; input.value=a[field];
        input.onchange=()=>this.edit(o=>{o.rules[i].action[field]=input.value;}); row.append(input);
      }
      const remove=document.createElement('button'); remove.textContent='Remove rule'; remove.className='quiet-button'; remove.onclick=()=>this.edit(o=>o.rules.splice(i,1)); row.append(remove);
      $('gameRules').append(row);
    });
  }
  sync(session=null) {
    const ordered = session?.requiresCheckpoints;
    const nextFlag = ordered && session.nextCheckpoint?.id;
    for(const o of this.definitions) {
      const root=this.nodes.get(o.id);
      if (o.gate) {
        const enabled = session ? session.enabled.get(o.id) : o.enabled;
        const open = session ? session.gateOpen(o) : initiallyOpen(o,this.definitions);
        root.visible = !session || enabled;
        root.userData.setGateState(open, enabled, !session && o.id === this.selectedId);
        continue;
      }
      root.visible=!session || (o.type!=='trigger' && session.enabled.get(o.id) && !session.collected.has(o.id));
      if (o.type === 'launchpad') {
        const enabled = session ? session.enabled.get(o.id) : o.enabled;
        const editing = !session && !$('gameEditorFields').disabled;
        root.visible = editing || enabled;
        root.userData.setPadState(enabled, editing && this.selectedId === o.id);
        continue;
      }
      if (o.type === 'collectible') {
        root.userData.animate(session?.elapsed || 0, !session && this.selectedId===o.id, !!session || o.enabled);
        continue;
      }
      if (o.type === 'enemy') {
        const state = session?.enemies.get(o.id);
        if (state) root.position.copy(state.position);
        else root.position.fromArray(o.position);
        root.userData.animate(state, !session && this.selectedId === o.id, !!session || o.enabled);
        continue;
      }
      if (o.type==='goal') {
        const [volume,outline,pad]=root.children;
        volume.visible=!session;
        outline.material.transparent=true;
        outline.material.opacity=session ? 0.88 : 1;
        pad.visible=!!session;
        pad.scale.y=Math.min(1,0.055/o.size[1]);
        pad.position.y=(pad.scale.y-1)/2;
        // Outline the pad underfoot during play. The contact volume remains
        // visible in the editor and keeps its full height for collision.
        outline.scale.y=session ? pad.scale.y : 1;
        outline.position.y=session ? pad.position.y : 0;
      }
      if (o.type === 'checkpoint') {
        const [volume, outline, flag, , ring] = root.children;
        volume.visible = outline.visible = !session;
        const color = session?.checkpointId === o.id ? 0x1fe6ad
          : ordered && session.visited.has(o.id) ? 0x56c49a : colors.checkpoint;
        flag.material.color.set(color);
        ring.material.color.set(o.id === nextFlag ? 0xffdf68 : color);
      }
      root.children[0].material.opacity=!session && !o.enabled ? .06 : .18;
      const color=!session && this.selectedId===o.id ? 0xff4400 : session && o.type==='goal' && session.isGoalLocked(o) ? 0xee9933 : colors[o.type];
      root.children[1].material.color.set(color);
      if (o.type==='goal') root.children[2].material.color.set(color);
    }
  }
  lock(locked) { $('gameEditorFields').disabled=locked; }
}
