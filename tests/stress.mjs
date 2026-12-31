// Real-time graph continuity probe. A second context runs at the other base
// rate. The probe checks callback order and output, never device buffers.
import {pin} from '../app/pin.mjs?v=1.0.2';
const base = '../'+pin.folder+'/';
const {Engine, defaults, rooms} = await import(base+'dse.mjs');
const seconds = +new URLSearchParams(location.search).get('seconds') || 3600;
const inspect = `
class Continuity extends DseProcessor {
  constructor(options) {
    super(options);
    this.running = true;
    this.last = -1;
    this.preroll = 0;
    this.frames = this.blocks = this.jumps = this.clips = this.invalid = 0;
    this.limit = options.processorOptions.limit;
    this.min = 1e6;
    this.max = this.peak = 0;
    this.reportAt = sampleRate;
    this.originalHeap = this.e.memory.buffer;
  }
  process(inputs, outputs) {
    if (this.frames >= this.limit) return false;
    const left = outputs[0][0], right = outputs[0][1], n = left.length;
    if (this.last >= 0 && currentFrame !== this.last) ++this.jumps;
    this.last = currentFrame + n;
    if (!super.process(inputs,outputs)) return false;
    if (!this.started) { this.preroll+=n; return true; }
    if (this.e.memory.buffer !== this.originalHeap) return this.fail('Memory grew');
    ++this.blocks;
    this.frames += n;
    if (n < this.min) this.min = n;
    if (n > this.max) this.max = n;
    for (let i=0; i<n; ++i) {
      const peak = Math.max(Math.abs(left[i]), Math.abs(right[i]));
      if (!Number.isFinite(peak)) ++this.invalid;
      if (peak > 1) ++this.clips;
      if (peak > this.peak) this.peak = peak;
    }
    if (this.frames>=this.reportAt || this.frames>=this.limit) {
      this.reportAt += sampleRate;
      this.port.postMessage({type:'trace', preroll:this.preroll, blocks:this.blocks, frames:this.frames,
        renderer:this.e.status(0), jumps:this.jumps, invalid:this.invalid, clips:this.clips,
        peak:this.peak, min:this.min, max:this.max, elapsed:this.frames/sampleRate});
      if (this.frames>=this.limit) return false;
    }
    return true;
  }
}
registerProcessor('continuity',Continuity);
`;
function settings(which) {
  const s = defaults([3,3,3,4,5,3,3,3][which%8]);
  s.eq.preamp = -12;
  for (let i=0; i<30; ++i) {
    s.eq.bands.push({channel:1, enabled:true, type:i===0 ? 1 : i===29 ? 2 : 0,
      hz: 30*600**(i/29), db: (i%2 ? 1 : -1)*(1+(which%4)*.2), q:1.3});
  }
  return s;
}
async function start(ctx,module,assets,sourceText) {
  const rate=ctx.sampleRate, engine=new Engine(module);
  engine.load(assets);
  engine.init(settings(0),rate);
  const url=URL.createObjectURL(new Blob([sourceText,inspect],{type:'text/javascript'}));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  const node=new AudioWorkletNode(ctx,'continuity',{
    outputChannelCount:[2], channelCountMode:'max',channelInterpretation:'discrete',
    processorOptions:{module, snapshot:engine.snapshot(), limit:seconds*rate},
  });
  const source=ctx.createBufferSource(), buffer=ctx.createBuffer(2,rate,rate);
  let seed=129;
  for (let ch=0;ch<2;++ch) {
    const data=buffer.getChannelData(ch);
    for (let i=0;i<rate;++i) {
      seed = (Math.imul(seed,1664525)+1013904223)>>>0;
      data[i] = seed/4294967296-.5;
    }
  }
  source.buffer=buffer;
  source.loop=true;
  const mute=ctx.createGain();
  mute.gain.value=0;
  source.connect(node).connect(mute).connect(ctx.destination);
  const packets=Array.from({length:8},(_,i)=>engine.packet(settings(i),rate));
  let edits=0;
  const origin=performance.now();
  return new Promise((resolve,reject)=>{
    const id=setInterval(() => {
      ++edits;
      node.port.postMessage({type:'settings', revision:edits, packet:packets[edits%8],
                             enabled:edits%5!==0,match:edits%12===0});
    },450);
    node.onprocessorerror=()=>reject(new Error('processorerror'));
    node.port.onmessage=({data})=>{
      if (data.type==='error') reject(new Error(data.message));
      if (data.type!=='trace') return;
      const entry={rate, edits, ...data, wallSeconds:(performance.now()-origin)/1000};
      window.progress[rate]=entry;
      document.getElementById('log').textContent=JSON.stringify(window.progress,null,2);
      if (entry.elapsed>=seconds) {
        node.port.onmessage=null;
        clearInterval(id);
        source.stop();
        node.disconnect();
        ctx.close();
        resolve(entry);
      }
    };
    source.start();
  });
}
document.getElementById('run').onclick=async()=>{
  window.progress={};
  try {
    const contexts=[44100,48000].map(sampleRate=>new AudioContext({sampleRate,latencyHint:'interactive'}));
    await Promise.all(contexts.map(c=>c.resume()));
    const bytes=await (await fetch(base+'dse.wasm')).arrayBuffer();
    const module=await WebAssembly.compile(bytes);
    const assets=await Promise.all(rooms.map(async n=>(await fetch(base+n)).arrayBuffer()));
    const text=await (await fetch('../app/worklet.js?v='+pin.worklet)).text();
    const results=await Promise.all(contexts.map(c=>start(c,module,assets,text)));
    window.stress={ok:true,seconds,browser:navigator.userAgent,engine:pin.files['dse.wasm'],
                   worklet:pin.worklet,results};
  } catch(error) {window.stress={ok:false,error:String(error)};}
};
