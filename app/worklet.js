// SPDX-License-Identifier: GPL-3.0-only
// Hold the last listening trims across edits. The Wasm mixer's own meter
// resets to unity on every settings packet, exposing the full-level tap.
// Leave the aligned crossfade and final peak check in Wasm.
const roomLevel = .39810717; // Q2's nominal −8 dB for Spatial and Studio
class MatchLevel {
  constructor(latency) {
    this.history = new Float64Array(latency);
    this.ratio = new Float64Array(6);
    this.reset(false, true);
  }

  remeasure() {
    this.held = false;
    this.cursor = this.samples = this.dryEnergy = this.wetEnergy = 0;
    this.skip = sampleRate / 5;
  }

  reset(on, fresh) {
    this.remeasure();
    if (!fresh && on === this.on) return;
    this.on = on;
    this.mode = 0;
    this.ratio.fill(roomLevel);
    this.ratio[5] = .5012; // No room has 6 dB of headroom.
    this.dry = on ? roomLevel : 1;
    this.wet = 1;
    this.ramp = fresh ? 0 : sampleRate / 50;
    if (fresh) {
      this.dryGain = this.dry;
      this.wetGain = this.wet;
    }
  }

  measure(input, wet) {
    // Compare the same frames. The settling interval also fills the delay.
    const dry = this.history[this.cursor];
    this.history[this.cursor] = input;
    if (++this.cursor === this.history.length) this.cursor = 0;
    if (this.skip) { --this.skip; return; }
    if (dry < 2e-8 && wet < 2e-8) return;
    this.dryEnergy += dry;
    this.wetEnergy += wet;
    if (++this.samples < sampleRate) return;
    if (!this.dryEnergy || !this.wetEnergy) {
      this.samples = this.dryEnergy = this.wetEnergy = 0;
      return;
    }
    // Share one bypass level across all three presets. Only attenuate.
    const r = this.ratio;
    r[this.mode] = Math.sqrt(this.wetEnergy / this.dryEnergy);
    this.dry = Math.min(roomLevel, r[3], r[4], r[5]);
    this.wet = this.dry / r[this.mode];
    this.ramp = sampleRate / 20;
    this.held = true;
  }

  apply(pcm, tap, n, mode) {
    if (this.on && mode !== this.mode) {
      // Recall the last estimate during the room dip, then measure afresh.
      this.remeasure();
      this.mode = mode;
      this.wet = this.dry / this.ratio[mode];
      this.ramp = sampleRate / 50;
    }
    for (let j = 0; j < 2*n; j += 2) {
      if (this.on && !this.held)
        this.measure(tap[j]*tap[j] + tap[j+1]*tap[j+1], pcm[j]*pcm[j] + pcm[j+1]*pcm[j+1]);
      if (this.ramp) {
        this.dryGain += (this.dry - this.dryGain) / this.ramp;
        this.wetGain += (this.wet - this.wetGain) / this.ramp;
        --this.ramp;
      }
      tap[j] *= this.dryGain;
      tap[j+1] *= this.dryGain;
      pcm[j] *= this.wetGain;
      pcm[j+1] *= this.wetGain;
    }
  }
}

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
    this.level = new MatchLevel(e.status(2));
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
      held: this.level.held && !this.level.ramp, wet: this.level.wet, dry: this.level.dry,
      effective: e.status(10),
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
        this.e.compare(+data.enabled, 0);
        this.level.reset(!!data.match, data.type === 'reset');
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
        this.e.compare(+data.enabled, 0);
        if (!!data.match !== this.level.on) this.level.reset(!!data.match, false);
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
    if (n && this.e.render(n)) return this.fail('DSE stopped processing.');
    if (this.level.on || this.level.ramp) this.level.apply(a, this.tap, n, this.e.status(1));
    if (n && this.e.mix(n)) return this.fail('DSE stopped processing.');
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
