// SPDX-License-Identifier: GPL-3.0-only
import {pin} from './pin.mjs?v=1.0.0';
import {inspect} from './metadata.mjs?v=1.0.0';

const root = new URL('../', import.meta.url);

async function verified(path, digest) {
  const response = await fetch(new URL(path, root), {credentials: 'omit', cache: 'no-cache'});
  if (!response.ok) throw new Error('Couldn’t load '+path.split('/').pop()+'.');
  const bytes = await response.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== digest) {
    throw new Error('Engine file mismatch. Reload the matching player and library.');
  }
  return bytes;
}

async function loadEngine() {
  if (!window.isSecureContext || !crypto.subtle) {
    throw new Error('Open the player over HTTPS or localhost to use Web Audio.');
  }
  const file = name => verified(pin.folder+'/'+name, pin.files[name]);
  const binding = file('dse.mjs').then(async bytes => {
    const url = URL.createObjectURL(new Blob([bytes], {type:'text/javascript'}));
    try { return await import(url); } finally { URL.revokeObjectURL(url); }
  });
  const names = ['spatial-48000.wav','spatial-room-48000.wav','studio-48000.wav','studio-room-48000.wav'];
  const [api, module, files, worklet] = await Promise.all([
    binding, file('dse.wasm').then(bytes => WebAssembly.compile(bytes)),
    Promise.all(names.map(file)), verified('app/worklet.js?v='+pin.worklet, pin.worklet),
  ]);
  const engine = new api.Engine(module);
  if (engine.version !== pin.version) throw new Error('Engine version mismatch.');
  engine.load(files);
  return {engine, worklet};
}

const decodeError = 'This browser can’t play that file. Choose a stereo WAV or MP3.';

// Prefer the device's normal context. If it runs outside the two qualified
// rates, try the track's rate family before binding the media element.
// A media element can only be bound once, even after closing its context.
export function playbackContext(rate, Context = AudioContext) {
  const family = [11025,22050,44100,88200,176400,352800].includes(rate) ? 44100 : 48000;
  for (const sampleRate of [undefined, family, family === 44100 ? 48000 : 44100]) {
    let ctx;
    try {
      const options = {latencyHint:'interactive'};
      if (sampleRate) options.sampleRate = sampleRate;
      ctx = new Context(options);
    } catch (error) {
      if (error.name === 'NotSupportedError') continue;
      throw error;
    }
    if (ctx.sampleRate === 44100 || ctx.sampleRate === 48000) return ctx;
    ctx.close().catch(() => {});
  }
  throw new Error('DSE needs a 44.1 or 48 kHz audio context. Change the output rate and press Retry.');
}

// A single MediaElementAudioSourceNode is created for the life of the audio
// element. It cannot reach the destination except through DSE and master.
export class LocalPlayer {
  constructor(selection, changed) {
    this.selection = selection;
    this.changed = changed;
    this.volume = .65;
    this.lastChange = this.revision = this.transport = this.openRequest = 0;
    this.phase = 'empty';
    this.problem = '';
    this.engineError = '';
    this.track = this.active = this.node = this.bundle = null;
    this.context = this.source = this.master = null;
    this.resetNext = true;
    this.media = new Audio();
    this.media.preload = 'metadata';
    this.media.muted = true;
    this.media.addEventListener('error', () => {
      if (this.track && this.media.error) this.fail(decodeError, 'file');
    });
    this.media.addEventListener('loadedmetadata', () => {
      if (!Number.isFinite(this.media.duration) || !this.media.duration) this.fail(decodeError, 'file');
      else this.changed();
    });
    this.media.addEventListener('ended', () => {
      if (this.phase !== 'playing' || !this.media.ended) return;
      this.phase = 'ending';
      this.post('finish');
      this.changed();
    });
    this.media.addEventListener('pause', () => {
      if (this.phase === 'playing' && this.media.paused && !this.media.ended) this.pause();
    });
    this.media.addEventListener('seeked', () => {
      if (this.phase !== 'seeking' || this.media.seeking) return;
      const resume = this.resumeSeek;
      this.phase = 'paused';
      this.changed();
      if (resume) this.play();
    });
    this.poll = setInterval(() => {
      if (this.phase === 'playing' && this.node) this.post('status');
    }, 120);
    this.preload();
  }

  get rate() { return this.context?.sampleRate || 48000; }
  get engine() { return this.bundle?.engine; }
  get duration() { return Number.isFinite(this.media.duration) ? this.media.duration : 0; }
  get playing() { return ['playing','preparing','ending'].includes(this.phase); }

  preload() {
    this.engineError = '';
    this.preparing = loadEngine().then(bundle => {
      this.bundle = bundle;
      this.changed();
      return bundle;
    }, error => {
      this.engineError = error.message || 'Couldn’t load the audio engine.';
      this.changed();
      return null;
    });
    return this.preparing;
  }

  async open(file) {
    if (!file) return;
    const request = ++this.openRequest;
    let info;
    try { info = await inspect(file); }
    catch (error) {
      if (request === this.openRequest) {
        this.problem = error.message || decodeError;
        this.recovery = 'file';
        this.changed();
      }
      return;
    }
    if (request !== this.openRequest) return;
    this.stop();
    const previous = this.track;
    const track = this.track = {
      url: URL.createObjectURL(file), name: file.name, format: info.format,
      rate: info.rate, title: info.title, artist: info.artist, silence: info.silence || 0,
    };
    this.media.src = track.url;
    this.media.load();
    if (previous) {
      URL.revokeObjectURL(previous.url);
      if (previous.art) URL.revokeObjectURL(previous.art);
    }
    this.phase = 'paused';
    this.problem = '';
    this.recovery = '';
    this.active = null;
    this.resetNext = true;
    this.changed();
    // Artwork is optional and cannot block playback or replace a newer song.
    try {
      const tags = info.tags ? await info.tags() : info;
      if (track !== this.track) return;
      if (tags.title) track.title = tags.title;
      if (tags.artist) track.artist = tags.artist;
      if (tags.cover) track.art = URL.createObjectURL(tags.cover);
      this.changed();
    } catch { /* Keep the filename and local DSE cover. */ }
  }

  volumeTo(value) {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master && this.playing && this.phase !== 'preparing') {
      const time = this.context.currentTime;
      this.master.gain.cancelScheduledValues(time);
      this.master.gain.setTargetAtTime(this.volume, time, .005);
    }
    this.changed();
  }

  stop(immediate = false) {
    ++this.transport;
    this.cancelStart?.();
    this.resumeSeek = false;
    this.media.pause();
    // Normal transport edges are tapered on the audio thread. Errors and
    // disposal must silence the graph even if the worklet has stopped.
    if (immediate && this.master) {
      const t = this.context.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setValueAtTime(0, t);
    }
    if (this.node) this.post('pause');
  }

  pause() {
    if (this.phase === 'ending') this.resetNext = true;
    this.stop();
    this.phase = this.track ? 'paused' : 'empty';
    this.changed();
  }

  seek(seconds) {
    if (!this.track || !this.duration || !Number.isFinite(seconds)) return;
    const resume = this.playing || this.resumeSeek;
    this.stop();
    this.resumeSeek = resume;
    this.resetNext = true;
    this.active = null;
    this.phase = 'seeking';
    this.media.currentTime = Math.max(0, Math.min(this.duration, seconds));
    this.changed();
  }

  fail(message, recovery = 'engine') {
    this.stop(true);
    this.problem = message;
    this.recovery = recovery;
    this.phase = 'error';
    this.resetNext = true;
    if (recovery === 'engine') this.retire();
    this.changed();
  }

  retire() {
    this.linked = null;
    if (!this.node) return;
    const node = this.node;
    this.node = null;
    this.source.disconnect();
    node.disconnect();
    node.port.postMessage({type:'retire', revision: ++this.revision});
    node.port.close();
    node.onprocessorerror = node.port.onmessage = null;
    this.linked = null;
  }

  async attach() {
    const {engine,worklet} = this.bundle;
    const {settings,enabled,match} = this.selection(this.rate);
    engine.init(settings, this.rate, enabled, match);
    const snapshot = engine.snapshot();
    if (!this.registered) {
      const url = URL.createObjectURL(new Blob([worklet], {type:'text/javascript'}));
      try { await this.context.audioWorklet.addModule(url); }
      finally { URL.revokeObjectURL(url); }
      this.registered = true;
    }
    const node = this.node = new AudioWorkletNode(this.context, 'dse-stereo', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount:[2],
      channelCountMode:'max', channelInterpretation:'discrete',
      processorOptions: {module:engine.module, snapshot},
    });
    this.source.connect(node).connect(this.master);
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(new Error('Audio engine startup timed out.')), 8000);
      const fail = message => {
        if (this.node !== node) return;
        clearTimeout(timer);
        reject(new Error(message));
        this.fail(message);
      };
      node.onprocessorerror = () => fail('The audio processor stopped. Playback is paused.');
      node.port.onmessage = ({data}) => {
        if (node !== this.node) return;
        if (data.type === 'error') return fail(data.message);
        if (data.type === 'ready') {
          clearTimeout(timer);
          resolve();
          return;
        }
        if (data.type === 'start') this.acceptStart?.(data.revision);
        if (data.type === 'ended') {
          if (this.phase !== 'ending') return;
          this.phase = 'ended';
          this.resetNext = true;
          this.changed();
          return;
        }
        if (data.revision < this.lastChange) return;
        this.active = data;
        this.changed();
      };
    });
  }

  post(type, extra = {}) {
    if (!this.node) return;
    const revision = ++this.revision;
    if (['reset','settings','compare'].includes(type)) this.lastChange = revision;
    this.node.port.postMessage({type, revision, ...extra});
    return revision;
  }

  // Playback is allowed only after the worklet has accepted reset and start,
  // even on the first cold render quantum. A seek or replacement cancels it.
  arm() {
    return new Promise((resolve, reject) => {
      const ticket = this.post('start');
      const done = () => {
        clearTimeout(timer);
        this.acceptStart = this.cancelStart = null;
        resolve();
      };
      const timer = setTimeout(() => {
        this.acceptStart = this.cancelStart = null;
        reject(new Error('The audio processor did not start.'));
      }, 5000);
      this.cancelStart = done;
      this.acceptStart = revision => { if (revision === ticket) done(); };
    });
  }

  update(type = 'settings') {
    if (!this.node || this.resetNext || this.phase === 'ending') return;
    try {
      const {settings,enabled,match} = this.selection(this.rate);
      if (type === 'compare') this.post(type, {enabled,match});
      else this.post(type, {packet:this.engine.packet(settings, this.rate), enabled, match});
    } catch (error) { this.fail(error.message); }
  }

  async play() {
    if (!this.track || this.playing || this.phase === 'seeking') return;
    if (this.media.error) return this.fail(decodeError, 'file');
    const request = ++this.transport;
    this.phase = 'preparing';
    this.problem = '';
    this.changed();
    try {
      if (!this.context) {
        if (!window.AudioContext || !window.AudioWorkletNode)
          throw new Error('A browser with Web Audio and AudioWorklet is required.');
        const ctx = playbackContext(this.track.rate);
        try {
          const master = ctx.createGain();
          master.gain.value = 0;
          master.connect(ctx.destination);
          this.source = ctx.createMediaElementSource(this.media);
          this.master = master;
          this.context = ctx;
        } catch (error) {
          ctx.close().catch(() => {});
          throw error;
        }
        ctx.onstatechange = () => {
          if ((ctx.state === 'interrupted' || ctx.state === 'suspended') &&
              this.phase === 'playing') this.pause();
        };
      }
      const resume = this.context.resume();
      this.changed();
      const [,bundle] = await Promise.all([resume, this.preparing]);
      if (request !== this.transport) return;
      if (!bundle) throw new Error(this.engineError);
      if (!this.linked) this.linked = this.attach();
      await this.linked;
      if (request !== this.transport) return;
      if (this.resetNext || this.media.ended) {
        if (this.media.ended) this.media.currentTime = 0;
        const {settings,enabled,match} = this.selection(this.rate);
        const seek = this.media.currentTime > 0;
        const silence = !seek && this.track.rate === this.rate ? this.track.silence : 0;
        this.post('reset', {packet:this.engine.packet(settings,this.rate), enabled, match, seek, silence});
        this.resetNext = false;
      }
      await this.arm();
      if (request !== this.transport) return;
      this.master.gain.setValueAtTime(this.volume, this.context.currentTime);
      this.media.muted = false;
      await this.media.play();
      if (request !== this.transport) return;
      this.phase = 'playing';
      this.changed();
    } catch (error) {
      if (request !== this.transport) return;
      if (error.name === 'NotSupportedError' && this.media.error) return this.fail(decodeError, 'file');
      this.fail(error.name === 'NotAllowedError' ? 'Playback was blocked. Press Retry to start audio.'
        : error.message || 'Couldn’t prepare DSE.');
    }
  }

  retry() {
    this.problem = '';
    this.recovery = '';
    this.phase = this.track ? 'paused' : 'empty';
    if (!this.bundle) this.preload();
    this.changed();
    if (this.track) this.play();
  }

  dispose() {
    ++this.openRequest;
    clearInterval(this.poll);
    this.stop(true);
    this.retire();
    this.media.removeAttribute('src');
    this.media.load();
    if (this.track) {
      URL.revokeObjectURL(this.track.url);
      if (this.track.art) URL.revokeObjectURL(this.track.art);
    }
    this.track = null;
    this.master?.disconnect();
    this.context?.close();
  }
}
