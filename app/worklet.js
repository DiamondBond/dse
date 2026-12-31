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
    this.fade = Math.round(sampleRate * .005);
    this.edge = this.seekEdge = this.fade;
    this.lastL = this.lastR = this.fromL = this.fromR = 0;
    this.resuming = false;
    this.silence = 0;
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
          this.resuming = false;
          this.seekEdge = data.seek ? 0 : this.fade;
          this.silence = data.silence || 0;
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
        if (this.running && this.started) {
          this.beginEdge();
          this.resuming = true;
          this.started = false;
        }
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

  // Hold the DSP state and playhead on pause. Ease the last stereo sample
  // to silence, and ease back in when the decoder actually supplies audio.
  beginEdge() {
    this.fromL = this.lastL;
    this.fromR = this.lastR;
    this.edge = 0;
  }

  finishBlock(left, right) {
    for (let i = 0; i < left.length && this.edge < this.fade; ++i) {
      const t = ++this.edge / this.fade, w = t*t*(3-2*t);
      left[i] = this.fromL*(1-w) + left[i]*w;
      right[i] = this.fromR*(1-w) + right[i]*w;
    }
    this.lastL = left[left.length-1];
    this.lastR = right[right.length-1];
    return true;
  }

  process(inputs, outputs) {
    if (this.retired || this.failed) return false;
    const input = inputs[0], output = outputs[0];
    if (output.length !== 2) return this.fail('Stereo output is required.');
    const left = output[0], right = output[1];
    if (!this.running) return this.finishBlock(left, right);
    const block = left.length, ending = this.remaining >= 0;
    const n = ending && this.remaining < block ? this.remaining : block;
    if (n > 16384 || right.length !== block) return this.fail('Unsupported audio block size.');
    const a = this.pcm;
    if (ending) {
      a.fill(0, 0, 2*n);
    } else {
      // An inactive MediaElementAudioSourceNode may temporarily have no
      // channels or one silent channel before it starts producing stereo.
      if (!input.length) return this.finishBlock(left, right);
      if (input.length !== 2) {
        if (input.length === 1) {
          let i = 0;
          while (i < input[0].length && input[0][i] === 0) ++i;
          if (i === input[0].length) return this.finishBlock(left, right);
        }
        return this.fail('Choose a stereo file. This audio layout is unsupported.');
      }
      const l = input[0], r = input[1];
      if (l.length !== n || r.length !== n) return this.fail('Invalid stereo block.');
      if (!this.started) {
        let i = 0;
        while (i < n && l[i] === 0 && r[i] === 0) ++i;
        if (i === n) {
          // Advance the analysis clock for known silent PCM frames. Ignore
          // extra browser preroll without moving the first audible sample.
          if (this.silence < n) return this.finishBlock(left, right);
          this.silence -= n;
        } else {
          this.silence = 0;
          if (this.resuming) {
            this.beginEdge();
            this.resuming = false;
          }
          this.started = true;
        }
      }
      for (let i = 0; i < n; ++i) {
        a[2*i] = l[i];
        a[2*i+1] = r[i];
      }
      // A seek may land mid-wave. Taper the new input so this edge passes
      // through the room and the aligned bypass at the same time. Never
      // fade the opening transient of a fresh song or replay.
      for (let i = 0; i < n && this.seekEdge < this.fade; ++i) {
        const t = ++this.seekEdge / this.fade, w = t*t*(3-2*t);
        a[2*i] *= w;
        a[2*i+1] *= w;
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
    return this.finishBlock(left, right);
  }
}
registerProcessor('dse-stereo', DseProcessor);
