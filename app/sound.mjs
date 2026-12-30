// SPDX-License-Identifier: GPL-3.0-only
export const modes = {3:'Spatial', 4:'Studio', 5:'Presets Off'};
export const descriptions = {
  3:'A wide soundstage with a longer room reflection.',
  4:'A more focused soundstage with a shorter reflection.',
  5:'DSE stays on without speaker filters or reflections.',
};

export function db(x) {
  if (!Number.isFinite(x)) return '—';
  const n = Math.round(x*100)/100;
  return (n < 0 ? '−' : n > 0 ? '+' : '') + Math.abs(n) + ' dB';
}

export function rateLabel(rate) { return (rate/1000)+' kHz'; }

// Deliberate edits last only for this document. A manual trim and EQ have
// independent lifetimes from DSE power, preset selection and Reset DSE.
export class Sound {
  constructor() {
    this.eq = {enabled:true, auto:false, preamp:0, balance:0, bands:[]};
    this.reset();
  }

  reset() {
    this.enabled = true;
    this.match = false;
    this.widthTouched = false;
    this.preset(3);
  }

  preset(mode) {
    this.mode = mode;
    if (!this.widthTouched) this.width = mode === 3 ? 130 : 115;
    if (mode !== 5) {
      this.smart = 2;
      this.dynamics = mode === 3 ? 3 : 0;
      this.contrast = mode === 3 ? 1 : 0;
    }
  }

  get activeBands() { return this.eq.bands.filter(b => b.enabled).length; }

  trim(engine, rate) {
    if (this.eq.enabled && this.eq.auto && engine)
      return engine.response(this.eq, rate).suggested;
    return this.eq.preamp;
  }

  bypassBands(engine, rate) {
    this.eq.preamp = this.trim(engine, rate);
    this.eq.enabled = false;
  }

  // A greater dB value means less attenuation. Never make that decision
  // implicitly while editing or changing processing rates.
  atRate(engine, before, after) {
    if (before === after || !this.eq.auto || !this.eq.enabled) return false;
    const previous = this.trim(engine, before);
    if (this.trim(engine, after) <= previous+1e-8) return false;
    this.eq.auto = false;
    this.eq.preamp = previous;
    return true;
  }

  selection() {
    const {mode, smart, width, dynamics, contrast, eq, enabled, match} = this;
    const bands = eq.enabled ? eq : {...eq, auto:false};
    return {enabled, match, settings: {
      mode, smart, width, dynamics, contrast, eq:bands, gain:1, crossfeed:0,
    }};
  }
}

const frequencies = Array.from({length: 241}, (_, i) => 20 * 1000**(i/240));

export function drawResponse(el, engine, eq, rate) {
  const result = engine?.response(eq,rate,frequencies);
  const pairs = result?.pairs || new Float64Array(2*frequencies.length);
  let max = 0, separate = false;
  for (let i=0; i<pairs.length; i+=2) {
    max = Math.max(max, Math.abs(pairs[i]), Math.abs(pairs[i+1]));
    separate ||= Math.abs(pairs[i] - pairs[i+1]) > .001;
  }
  const range = Math.max(6, Math.ceil(max/6)*6);
  const x = hz => 37 + 352*Math.log10(hz/20)/3;
  const y = v => 44 - v*33/range;
  let grid = '', labels = '', paths = '';
  for (const n of [20,100,1000,10000,20000]) {
    const t = x(n);
    grid += 'M'+t+' 10V78';
    labels += `<text x="${t}" y="96" text-anchor="middle">${n >= 1000 ? n/1000+'k' : n}</text>`;
  }
  for (const n of [range,0,-range]) {
    grid += 'M37 '+y(n)+'H389';
    labels += `<text x="29" y="${y(n)+4}" text-anchor="end">${n>0 ? '+' : ''}${n}</text>`;
  }
  for (let ch=0; ch<1+separate; ++ch) {
    let d = '';
    for (let i=0; i<frequencies.length; ++i) {
      d += `${i ? 'L' : 'M'}${x(frequencies[i]).toFixed(2)} ${y(pairs[i*2+ch]).toFixed(2)}`;
    }
    paths += `<path class="plot ${ch ? 'right' : ''}" d="${d}"/>`;
  }
  // Only numeric values derived from the validated coefficients enter the SVG.
  el.innerHTML = `<svg viewBox="0 0 412 103" role="img" aria-label="EQ response in decibels from 20 Hz to 20 kHz. ${separate ? 'Solid left, dashed right.' : 'Both ears match.'} Suggested cut ${db(result?.suggested ?? 0)}"><path class="grid" d="${grid}"/>${labels}${paths}</svg>`;
  return result?.suggested ?? 0;
}
