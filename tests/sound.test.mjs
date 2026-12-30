import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Sound} from '../app/sound.mjs';
import {pin} from '../app/pin.mjs';
import {inspect} from '../app/metadata.mjs';

const {Engine,rooms}=await import('../'+pin.folder+'/dse.mjs');
const read=f=>readFileSync(new URL('../'+pin.folder+'/'+f,import.meta.url));
const module=new WebAssembly.Module(read('dse.wasm'));
const engine=new Engine(module);
engine.load(rooms.map(read));

test('new sessions use Auto at unity, then follow the EQ response',()=>{
  const s=new Sound();
  assert.equal(s.selection().settings.eq.auto,true);
  for (const rate of [44100,48000]) {
    assert.equal(s.trim(engine,rate),0);
    engine.init(s.selection().settings,rate);
    engine.audio.set([.25,-.5]);
    assert.equal(engine.exports.render(1),0);
    assert.deepEqual([...engine.tap.slice(0,2)],[.25,-.5]);
  }
  s.eq.bands=engine.parse('Filter: ON PK Fc 1000 Hz Gain 6 dB Q 1').bands;
  assert.ok(Math.abs(s.trim(engine,48000)+6)<.001);
  s.reset();
  assert.equal(s.eq.auto,true);
});
test('fresh session and reset keep correction independent',()=>{
  const s=new Sound();
  assert.deepEqual([s.mode,s.smart,s.width,s.dynamics,s.contrast,s.enabled,s.match],[3,2,130,3,1,true,false]);
  s.eq.auto=false;
  s.eq.preamp=-12;
  s.preset(4);
  assert.deepEqual([s.width,s.dynamics,s.contrast],[115,0,0]);
  s.preset(5);
  assert.equal(s.contrast,0);
  s.reset();
  assert.equal(s.mode,3);
  assert.equal(s.eq.auto,false);
  assert.equal(s.eq.preamp,-12);
});
test('first sample receives exactly one trim with no bands',()=>{
  const s=new Sound(); s.eq.auto=false; s.eq.preamp=-12;
  engine.init(s.selection().settings,48000);
  engine.audio.set([1,-1]);
  assert.equal(engine.exports.render(1),0);
  assert.deepEqual([...engine.tap.slice(0,2)],[Math.fround(10**(-12/20)),-Math.fround(10**(-12/20))]);
  assert.equal(engine.exports.status(2),1428);
});
test('preview, per-ear correction, Auto and band bypass',()=>{
  const s=new Sound();
  s.eq=engine.parse('Channel: L\nFilter: ON PK Fc 1000 Hz Gain 4 dB Q 1');
  const {pairs,suggested}=engine.response(s.eq,48000,[1000]);
  assert.ok(Math.abs(pairs[0]-4)<.000001 && Math.abs(pairs[1])<.000001);
  assert.ok(Math.abs(suggested+4)<.001);
  s.bypassBands(engine,48000);
  assert.equal(s.trim(engine,44100),suggested);
  assert.equal(s.selection().settings.eq.auto,false);
});
test('bad presets and invalid room order are rejected',()=>{
  assert.throws(()=>engine.parse('Preamp: -3 dB\nUnknown: X'),/Line 2/);
  const s=new Sound(); s.eq=engine.parse('Preamp: 4 dB');
  assert.throws(()=>engine.packet(s.selection().settings,48000));
  const bad=new Engine(module);
  bad.load([rooms[2],rooms[1],rooms[0],rooms[3]].map(read));
  assert.throws(()=>bad.init(new Sound().selection().settings,44100),/room/);
});
test('reject unreadable media and unsupported channels',async()=>{
  await assert.rejects(inspect(new Blob(['bad data'])),/read/);
  const wav=read(rooms[0]);
  await assert.rejects(inspect(new Blob([wav])),/4 channels/);
});
