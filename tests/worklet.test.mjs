// Exercise the production processor with its real Wasm state and a test port.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {pin} from '../app/pin.mjs';
import {Sound} from '../app/sound.mjs';
import {inspect} from '../app/metadata.mjs';

const base = new URL('../'+pin.folder+'/',import.meta.url);
const {Engine,rooms} = await import(new URL('dse.mjs',base));
const read = name => readFileSync(new URL(name,base));
const module = new WebAssembly.Module(read('dse.wasm'));
const code = readFileSync(new URL('../app/worklet.js',import.meta.url),'utf8');

function graph(rate, enabled=false) {
  const engine = new Engine(module);
  engine.load(rooms.map(read));
  const {settings} = new Sound().selection();
  engine.init(settings,rate,enabled);
  let Processor, revision=0;
  runInNewContext(code,{
    sampleRate:rate,
    AudioWorkletProcessor:class {port={postMessage(){}};},
    registerProcessor:(_,implementation)=>{Processor=implementation;},
  });
  const node = new Processor({processorOptions:{module,snapshot:engine.snapshot()}});
  const packet=engine.packet(settings,rate);
  const send=(type,extra={})=>node.control({type,revision:++revision,enabled,packet,...extra});
  function render(n,value) {
    const input=[new Float32Array(n).fill(value),new Float32Array(n).fill(-value)];
    const output=[new Float32Array(n),new Float32Array(n)];
    assert.equal(node.process([input],[output]),true);
    return output;
  }
  return {node,send,render,delay:engine.exports.status(2)};
}

for (const rate of [44100,48000]) {
  test('WAV silence advances analysis while extra decoder preroll is ignored at '+rate,async()=>{
    const lead=2001, frames=lead+2;
    const wav=Buffer.alloc(44+frames*4);
    wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4);
    wav.write('WAVEfmt ',8); wav.writeUInt32LE(16,16);
    wav.writeUInt16LE(1,20); wav.writeUInt16LE(2,22);
    wav.writeUInt32LE(rate,24); wav.writeUInt32LE(rate*4,28);
    wav.writeUInt16LE(4,32); wav.writeUInt16LE(16,34);
    wav.write('data',36); wav.writeUInt32LE(frames*4,40);
    wav.writeInt16LE(256,44+lead*4+2); // Only the final byte of the stereo frame is nonzero.
    const {silence}=await inspect(new Blob([wav]));
    assert.equal(silence,lead);
    const {node,send,render}=graph(rate,true);
    send('reset',{silence});
    send('start');
    for (let i=0;i<Math.floor(lead/128)+5;i++) render(128,0);
    assert.equal(node.e.status(0),lead-lead%128);
    render(128,.25);
    assert.equal(node.e.status(0),lead-lead%128+128);
    render(128,0);
    assert.equal(node.e.status(0),lead-lead%128+256);
    send('reset',{seek:true});
    send('start');
    render(128,0);
    assert.equal(node.e.status(0),0);
  });

  test('pause freezes state, resume and seek taper both channels at '+rate,()=>{
    const {node,send,render,delay}=graph(rate);
    const fade=Math.round(rate*.005);
    function smooth(channels,start,end) {
      const [l,r]=channels;
      let previous=start;
      for (let i=0;i<l.length;i++) {
        assert.ok(Math.abs(l[i]-previous)<.005);
        assert.ok(l[i]===-r[i]);
        previous=l[i];
      }
      assert.equal(previous,end);
    }
    send('start');
    const [first]=render(delay+256,.5);
    assert.equal(first[delay-1],0);
    assert.equal(first[delay],.5);
    const frame=node.e.status(0);
    send('pause');
    smooth(render(fade+17,.5),.5,0);
    send('start');
    render(128,0);
    assert.equal(node.e.status(0),frame);
    smooth(render(fade+17,.5),0,.5);
    send('pause');
    render(fade+17,0);
    send('reset',{seek:true});
    send('start');
    render(128,0);
    smooth(render(delay+fade+17,.5),0,.5);
  });
}
