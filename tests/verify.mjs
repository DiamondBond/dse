// Local test-only probes. No capture or diagnostic port is present in the player.
import {pin} from '../app/pin.mjs?v=1.0.2';
import {Sound} from '../app/sound.mjs';
const base = '../'+pin.folder+'/';
const {Engine, rooms} = await import(base+'dse.mjs');
const report = document.getElementById('results');
const fetchBytes = async file => {
  const res = await fetch(file);
  if (!res.ok) throw new Error(file+' missing');
  return res.arrayBuffer();
};
const sha = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
  n=>n.toString(16).padStart(2,'0')).join('');
const suite = './vectors/';
async function unpack(key) {
  const bytes = await fetchBytes(suite+key+'.z');
  const decoded = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  if (await sha(decoded)!==key) throw new Error('Bad input hash');
  return new Float32Array(decoded);
}
const rawProcessor = await (await fetch('../app/worklet.js?v='+pin.worklet)).text();
// Add two diagnostic outputs at the post-EQ and raw engine boundaries.
// This wrapper observes the exact processor shipped by the app.
const probe = `
class Observer extends DseProcessor {
  constructor(options) {
    super(options);
    this.running = true;
    const c = this.e;
    this.e = {...c, mix: n => {
      const raw = this.out[1], eq = this.out[2];
      for (let i=0; i<n; ++i) {
        raw[0][i] = this.pcm[2*i];
        raw[1][i] = this.pcm[2*i+1];
        eq[0][i] = this.tap[2*i];
        eq[1][i] = this.tap[2*i+1];
      }
      return c.mix(n);
    }};
  }
  process(inputs,outputs) {
    this.out = outputs;
    return super.process(inputs,outputs);
  }
}
registerProcessor('inspect', Observer);
`;
function interleave(rendered, ch) {
  const left = rendered.getChannelData(ch), right = rendered.getChannelData(ch+1);
  const data = new Float32Array(2*left.length);
  for (let i=0; i<left.length; ++i) { data[2*i] = left[i]; data[2*i+1] = right[i]; }
  return data;
}
async function verify(engine, test, off) {
  const input = await unpack(test.input);
  const {rate, frames} = test;
  const event = test.events[0];
  const sound = new Sound();
  sound.preset(event.renderer);
  const {settings} = sound.selection();
  if (event.eq) settings.eq = engine.parse(event.eq);
  engine.init(settings, rate, !off);
  const ctx = new OfflineAudioContext(6,frames,rate);
  const url = URL.createObjectURL(new Blob([rawProcessor,probe],{type:'text/javascript'}));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  const buf = ctx.createBuffer(2,frames,rate);
  for (let ch=0; ch<2; ++ch) {
    const values = buf.getChannelData(ch);
    for (let i=0; i<frames; i++) values[i] = input[i*2+ch];
  }
  const source = ctx.createBufferSource();
  source.buffer = buf;
  const node = new AudioWorkletNode(ctx,'inspect',{
    numberOfInputs:1, numberOfOutputs:3, outputChannelCount:[2,2,2],
    channelCountMode:'max', channelInterpretation:'discrete',
    processorOptions:{module:engine.module,snapshot:engine.snapshot()},
  });
  source.connect(node);
  const merge = ctx.createChannelMerger(6);
  for (let i=0;i<3;++i) {
    const split = ctx.createChannelSplitter(2);
    node.connect(split,i);
    split.connect(merge,0,2*i);
    split.connect(merge,1,2*i+1);
  }
  merge.connect(ctx.destination);
  source.start();
  const rendered = await ctx.startRendering();
  const raw = interleave(rendered,2), eq = interleave(rendered,4), out = interleave(rendered,0);
  const expected = off ? new Float32Array(eq.length) : raw;
  const delay = engine.exports.status(2);
  if (off) expected.set(eq.subarray(0,eq.length-2*delay),2*delay);
  const results = {
    id:test.id, off, rate, delay, frames,
    raw:await sha(raw), tap:await sha(eq), mixed:await sha(out),
    firstBlock:await sha(raw.subarray(0,256)),
  };
  if (results.raw !== test.raw || results.tap !== test.tap ||
      results.firstBlock !== test.first_block || results.mixed !== await sha(expected)) {
    throw new Error('Nonidentical worklet output '+JSON.stringify(results));
  }
  report.textContent += JSON.stringify(results)+'\n';
  return results;
}

async function run() {
  const manifest = await (await fetch(suite+'cases.json?v='+pin.suite)).json();
  const module = await WebAssembly.compile(await fetchBytes(base+'dse.wasm'));
  const engine = new Engine(module);
  engine.load(await Promise.all(rooms.map(name => fetchBytes(base+name))));
  const all = [];
  for (const test of manifest) {
    for (const off of [false,true]) all.push(await verify(engine,test,off));
  }
  return all;
}
run().then(results => { window.probeResults = {ok:true,results}; },
  error => {report.textContent += error; window.probeResults = {ok:false,error:String(error)};});
