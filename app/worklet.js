// SPDX-License-Identifier: GPL-3.0-only
// A single stereo stream. Its arenas, FFTs and PEQ coefficients were prepared
// by a separate instance of this same module on the control thread.
class DseProcessor extends AudioWorkletProcessor {
  constructor({processorOptions: options}) {
    super();
    this.e = new WebAssembly.Instance(options.module).exports;
    const e = this.e;
    e.__wasm_call_ctors();
    const heap = e.memory.buffer;
    this.heap = new Uint8Array(heap);
    this.heap.set(options.snapshot, e.state());
    if (e.stateSize() !== options.snapshot.byteLength || ![44100, 48000].includes(sampleRate) ||
        e.status(2) !== (sampleRate === 44100 ? 1427 : 1428)) throw new Error('Invalid DSE stream');
    this.pcm = new Float32Array(heap, e.audio(), 32768);
    this.tap = new Float32Array(heap, e.tap(), 32768);
    this.packet = new Uint8Array(heap, e.packet(), e.packetSize());
    this.running = false;
    this.retired = false;
    this.started = false;
    this.remaining = -1;
    this.revision = 0;
    this.failed = false;
    this.port.onmessage = ({data}) => {
      try { this.control(data); } catch { this.fail('DSE rejected the settings.'); }
    };
    this.reply('ready');
  }

  reply(type) {
    const e = this.e;
    this.port.postMessage({
      type, revision: this.revision, frame: e.status(0), mode: e.status(1),
      latency: e.status(2), moving: !!(e.status(4) || e.status(5)), preamp: e.status(6),
      held: !!e.status(7), wet: e.status(8), dry: e.status(9), effective: e.status(10),
    });
  }

  control(data) {
    if (this.retired || this.failed || data.revision < this.revision) return;
    this.revision = data.revision;
    switch (data.type) {
      case 'settings':
      case 'reset':
        if (data.packet.byteLength !== this.packet.length) throw new Error();
        this.packet.set(data.packet);
        this.e.compare(+data.enabled, +data.match);
        if (this.e.apply(+(data.type === 'reset'))) throw new Error();
        if (data.type === 'reset') {
          this.remaining = -1;
          this.started = this.running = false;
        }
        break;
      case 'compare':
        this.e.compare(+data.enabled, +data.match);
        break;
      case 'start':
        this.running = true;
        this.remaining = -1;
        break;
      case 'pause':
        this.running = false;
        break;
      case 'finish':
        // Real-time finish sends silence through both paths in normal quanta.
        // Offline hosts use dse_drain to remove any final sub-threshold gap.
        if (this.remaining < 0) this.remaining = this.e.status(3);
        this.running = true;
        break;
      case 'retire':
        this.running = false;
        this.retired = true;
        this.e.dispose();
        this.port.close();
        return;
      case 'status':
        break;
      default:
        return;
    }
    this.reply(data.type);
  }

  fail(message) {
    if (!this.failed) this.port.postMessage({type: 'error', message});
    this.failed = true;
    this.running = false;
    return false;
  }

  process(inputs, outputs) {
    if (this.retired || this.failed) return false;
    if (!this.running) return true;
    const input = inputs[0], output = outputs[0];
    if (output.length !== 2) return this.fail('Stereo output is required.');
    const left = output[0], right = output[1];
    const block = left.length, ending = this.remaining >= 0;
    const n = ending && this.remaining < block ? this.remaining : block;
    if (n > 16384 || right.length !== block) return this.fail('Unsupported audio block size.');
    const a = this.pcm;
    if (ending) {
      a.fill(0, 0, 2*n);
    } else {
      // An inactive MediaElementAudioSourceNode may temporarily have no
      // channels or one silent channel before it starts producing stereo.
      if (!input.length) return true;
      if (input.length !== 2) {
        if (input.length === 1) {
          let i = 0;
          while (i < input[0].length && input[0][i] === 0) ++i;
          if (i === input[0].length) return true;
        }
        return this.fail('Choose a stereo file. This audio layout is unsupported.');
      }
      const l = input[0], r = input[1];
      if (l.length !== n || r.length !== n) return this.fail('Invalid stereo block.');
      if (!this.started) {
        let i = 0;
        while (i < n && l[i] === 0 && r[i] === 0) ++i;
        if (i === n) return true;
        this.started = true;
      }
      for (let i = 0; i < n; ++i) {
        a[2*i] = l[i];
        a[2*i+1] = r[i];
      }
    }
    if (n && (this.e.render(n) || this.e.mix(n))) return this.fail('DSE stopped processing.');
    for (let i = 0; i < n; ++i) {
      left[i] = a[2*i];
      right[i] = a[2*i+1];
    }
    if (ending) {
      this.remaining -= n;
      if (!this.remaining) {
        this.running = false;
        this.reply('ended');
      }
    }
    return true;
  }
}
registerProcessor('dse-stereo', DseProcessor);
