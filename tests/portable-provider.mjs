// Only preloaded by verify-portable.js in its isolated unpacked server.
// This test double has no network path and never reads an environment key.
import { appendFileSync } from 'node:fs';
import assert from 'node:assert/strict';

globalThis.fetch = async (url, options) => {
  appendFileSync('preview-count', '1');
  assert.equal(url, 'https://api.openai.com/v1/responses');
  assert.equal(options.headers.Authorization, 'Bearer sk-' + 'portable-test-only-'.repeat(2));
  const payload = JSON.parse(options.body);
  assert.equal(payload.store, false);
  assert.equal(payload.text.format.strict, true);
  const chat = payload.text.format.name === 'chat_plan';
  const mission = payload.text.format.name === 'collection_mission';
  const scenery = payload.text.format.name === 'scenery_plan';
  assert.equal(payload.input, chat ? 'Add a jump pad and switch to daylight' : scenery ? 'Build a windmill with red blades' :
    mission ? 'Create a 45 second escape under the stars.' : 'Turn this scan into a treasure hunt with two gems.');
  const plan = chat ? {reply:'Try the jump pad in daylight.', groups:[], commands:['Daylight', 'Add a jump pad']} : scenery ? { groups: [{ kind:'custom', count:1, placement:'auto', scale:1, color:null, parts:[
    { shape:'cylinder', x:0, y:1, z:0, width:1, height:2, depth:1, color:'#ffdebb' },
    { shape:'cone', x:0, y:2.3, z:0, width:1.2, height:.6, depth:1.2, color:'#693521' },
    { shape:'box', x:0, y:1.8, z:.6, width:.16, height:2.2, depth:.12, color:'#ff0000' },
    { shape:'box', x:0, y:1.8, z:.6, width:2.2, height:.16, depth:.12, color:'#ff0000' },
  ] }] } : mission ? {
    items: ['coin','chest'], enemies: [{ behavior:'chase', pace:'slow', trigger:'activate', pickup:1 }],
    seconds:45, checkpoint:true, lighting:'night',
  } : { action: 'create', gems: 2, enemies: 0, behavior: 'patrol', pace: 'normal' };
  return Response.json({ status: 'completed', output: [
    { type: 'reasoning', summary: [] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(plan) }] },
  ] });
};
