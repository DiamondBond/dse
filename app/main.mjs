import {LocalPlayer} from './player.mjs';
import {Sound, db, drawResponse, modes, rateLabel} from './sound.mjs';
import {confirmCut, setupEditor} from './editor.mjs';
import {pin} from './pin.mjs';

const $ = id => document.getElementById(id);
const mobile = matchMedia('(max-width: 820px)');
const scheme = matchMedia('(prefers-color-scheme: dark)');
const sound = new Sound();
const player = new LocalPlayer(() => sound.selection(), render);
const artwork = $('art');
let appearance, dirty = true, lastRate = 48000, engineReady = false, muted = .65, scrubbing = false;
let lastTitle = '', animation = 0;

function setText(id, value) {
  if ($(id).textContent !== value) $(id).textContent = value;
}
function switchOn(id, yes) { $(id).setAttribute('aria-checked', String(yes)); }
function pressed(button, value) { button.setAttribute('aria-pressed', String(value)); }
function icon(id, name, label) {
  const b = $(id);
  if (b.title === label) return;
  b.querySelector('use').setAttribute('href','#'+name+'-icon');
  b.setAttribute('aria-label', label);
  b.title = label;
}
function tint(el) {
  const fraction = (el.valueAsNumber - +el.min) / (+el.max - +el.min || 1);
  el.parentElement.style.setProperty('--value', (100*fraction)+'%');
}
for (const el of document.querySelectorAll('input[type=range]')) {
  const wrap = document.createElement('div');
  wrap.className = 'slider';
  el.before(wrap);
  wrap.append(el);
  el.addEventListener('input', () => tint(el));
  tint(el);
}

function time(seconds) {
  const n = Math.max(0,Math.floor(seconds || 0));
  return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
function timeline() {
  const seek = $('seek'), duration = player.duration;
  const pos = scrubbing ? seek.valueAsNumber : player.media.currentTime;
  if (!scrubbing) {
    seek.max = duration || 1;
    seek.value = pos || 0;
    tint(seek);
  }
  seek.disabled = !duration;
  $('back').disabled = $('forward').disabled = !duration;
  setText('elapsed',time(pos));
  setText('left','−'+time(duration-pos));
  seek.setAttribute('aria-valuetext',time(pos)+' of '+time(duration));
}
function tick() {
  animation = 0;
  if (player.phase !== 'playing' || document.hidden) return;
  timeline();
  animation = requestAnimationFrame(tick);
}

function updateSound() {
  const {eq,mode,smart,width,dynamics,contrast} = sound;
  switchOn('power', sound.enabled);
  switchOn('match', sound.match);
  for (const b of document.querySelectorAll('[data-mode]')) pressed(b,+b.dataset.mode === mode);
  const activeHint = 'hint-' + (sound.enabled ? mode : 'bypass');
  for (const hint of $('description').children)
    hint.setAttribute('aria-hidden', String(hint.id !== activeHint));
  $('smart').value = smart;
  $('width').disabled = smart === 2;
  $('width').value = width;
  tint($('width'));
  setText('width-value',width+'%');
  $('dynamics').value = dynamics;
  $('contrast').value = contrast;
  setText('width-summary',smart === 2 ? 'Width Auto' : 'Width '+width+'%');
  const rate = player.rate;
  const suggestion = drawResponse($('response'),player.engine,eq,rate);
  const trim = sound.trim(player.engine,rate);
  $('trim').value = trim;
  $('trim').disabled = eq.auto;
  tint($('trim'));
  setText('trim-value',db(trim));
  $('trim').setAttribute('aria-valuetext',db(trim));
  pressed($('manual'),!eq.auto);
  pressed($('auto'),eq.auto);
  $('auto').disabled = !player.engine || !eq.enabled;
  setText('suggestion', !eq.enabled ? 'Trim held while EQ bands are bypassed.' :
    eq.bands.length ? `Suggested ${db(suggestion)} at ${rateLabel(rate)} · ${eq.auto ? 'Auto' : 'Manual'} active` :
    eq.auto ? 'Auto never boosts. No active bands.' : 'Set an input cut before playback.');
  const has = !!(eq.bands.length || eq.balance);
  const label = !has ? 'Flat' : !eq.enabled ? 'Bypassed' :
    sound.activeBands ? sound.activeBands+' on' : eq.balance ? 'Balance' : 'Flat';
  switchOn('bands', has && eq.enabled);
  $('bands').disabled = !has;
  setText('bands-state',label);
  setText('summary',db(trim)+' · EQ '+label.toLowerCase());
  $('import').disabled = $('edit').disabled = !player.engine;
  $('response').classList.toggle('bypassed',!eq.enabled);
  dirty = false;
}

function render() {
  const {track, active, phase, context, problem, engineError} = player;
  if (player.rate !== lastRate) {
    if (sound.atRate(player.engine, lastRate, player.rate)) {
      setText('notice','Held the previous cut at the new rate. Choose Auto to recheck it.');
    }
    lastRate = player.rate;
    dirty = true;
  }
  if (!!player.engine !== engineReady) { engineReady = !!player.engine; dirty = true; }
  if (dirty) updateSound();

  // Keep the local cover loaded between tracks, including while offline.
  const currentArt = track?.art || null;
  if (artwork.getAttribute('src') !== currentArt) {
    $('cover').hidden = false;
    artwork.hidden = true;
    if (currentArt) artwork.src = currentArt;
    else artwork.removeAttribute('src');
  }
  const title = track?.title || track?.name || (mobile.matches ? 'Choose a song' : 'Drop a song here');
  if (lastTitle !== title) {
    setText('title', title);
    $('title').title = title;
    lastTitle = title;
  }
  const artist = track ? track.artist || track.format+' · Stereo' :
    'Your music stays on this device';
  setText('artist',artist);
  $('artist').title = artist;
  artwork.alt = currentArt ? 'Cover for '+title : '';
  const openLabel = track ? 'Open another song' : 'Open a song';
  const short = track && mobile.matches && innerWidth < 440 ? 'Open another' : openLabel;
  const open = $('open').querySelector('span');
  if (open.textContent !== short) open.textContent = short;
  document.body.classList.toggle('empty', !track);
  $('open').setAttribute('aria-label',openLabel);
  $('play').disabled = !track || phase === 'seeking' || !!player.media.error;
  icon('play',player.playing ? 'pause' : 'play',player.playing ? 'Pause' : 'Play');
  setText('rate', track ? rateLabel(track.rate)+' source'+(context ? ' · DSE at '+rateLabel(player.rate) : '') : '');
  setText('rate-note', track?.rate && context && track.rate !== player.rate
    ? `Your browser converts ${rateLabel(track.rate)} to ${rateLabel(player.rate)} for DSE.`
    : 'Your browser may resample audio.');
  $('volume').value = Math.round(player.volume*100);
  tint($('volume'));
  setText('level',$('volume').value+'%');
  icon('mute',player.volume ? 'volume' : 'mute',player.volume ? 'Mute' : 'Unmute');
  timeline();
  if (phase === 'playing' && !animation) tick();

  const moving = active && !player.resetNext &&
    (active.moving || active.mode !== sound.mode || active.revision < player.lastChange);
  const audible = moving && modes[active.mode] ? modes[active.mode] : modes[sound.mode];
  setText('state',`DSE ${sound.enabled ? 'On' : 'Off'} · ${audible}`);
  let pending = '';
  if (phase === 'preparing') pending = 'Preparing '+modes[sound.mode]+'…';
  else if (phase === 'ending') pending = 'Finishing…';
  else if (moving) pending = active.mode !== sound.mode ?
    `${modes[sound.mode]} pending` : 'Applying sound settings…';
  setText('pending',pending);
  $('pending').hidden = !pending;
  let match = '';
  if (sound.match) {
    match = !active?.held || player.resetNext ? (player.playing ? 'Measuring…' : 'On playback') :
      (active.wet < 1 ? 'DSE ' : 'Bypass ')+ db(20*Math.log10(Math.min(active.wet,active.dry)));
  }
  setText('matching',match);
  $('issue').hidden = !(problem || engineError);
  $('issue').querySelector('span').textContent = problem || engineError || '';
  $('retry').textContent = problem && player.recovery === 'file' ? 'Choose a song' : 'Retry';
}

function commit(kind) {
  dirty = true;
  player.update(kind);
  render();
}
function appearanceTo(theme) {
  document.documentElement.dataset.theme = theme;
  if (appearance) $('dark-palette').media = theme === 'dark' ? 'all' : 'not all';
  const title = 'Switch to '+(theme === 'dark' ? 'light' : 'dark')+' appearance';
  $('theme').title = title;
  $('theme').setAttribute('aria-label', title);
}
function layout() {
  if (!mobile.matches && $('sheet').open) $('sheet').close();
  const host = mobile.matches ? $('sheet').querySelector('.body') : $('sound-host');
  host.append($('controls'));
  render();
}

$('theme').onclick = () => {
  appearance = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  appearanceTo(appearance);
};
scheme.onchange = () => { if (!appearance) appearanceTo(scheme.matches ? 'dark' : 'light'); };
appearanceTo(scheme.matches ? 'dark' : 'light');
mobile.onchange = layout;
$('sound').onclick = () => $('sheet').showModal();
$('sheet').onclose = () => { if (mobile.matches) $('sound').focus(); };
$('help').onclick = () => $('about').showModal();
setText('version',`DSE ${pin.player} · libdse ${pin.version}`);
for (const b of document.querySelectorAll('.close')) b.onclick = () => b.closest('dialog').close();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
}

$('open').onclick = () => $('file').click();
$('file').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) player.open(file);
};
artwork.onload = () => {
  if (artwork.currentSrc !== player.track?.art) return;
  $('cover').hidden = true;
  artwork.hidden = false;
};
$('retry').onclick = () => {
  if (player.problem && player.recovery === 'file') $('file').click();
  else player.retry();
};
$('play').onclick = () => player.playing ? player.pause() : player.play();
$('seek').oninput = () => { scrubbing = true; timeline(); };
$('seek').onchange = () => { scrubbing = false; player.seek($('seek').valueAsNumber); };
$('seek').onpointercancel = () => { scrubbing = false; timeline(); };
$('back').onclick = () => player.seek(player.media.currentTime - 10);
$('forward').onclick = () => player.seek(player.media.currentTime + 10);
$('volume').oninput = () => player.volumeTo($('volume').valueAsNumber / 100);
$('mute').onclick = () => {
  if (player.volume) { muted = player.volume; player.volumeTo(0); }
  else player.volumeTo(muted);
};
document.addEventListener('keydown', event => {
  if (event.code === 'Space' && event.target === document.body && !event.repeat &&
      !document.querySelector('dialog[open]')) {
    event.preventDefault();
    $('play').click();
  }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
window.addEventListener('pagehide', event => {
  if (event.persisted) player.pause();
  else player.dispose();
});
window.addEventListener('dragover', event => {
  event.preventDefault();
  if (event.dataTransfer.types.includes('Files') && !document.querySelector('dialog[open]'))
    $('drop').hidden = false;
});
window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true; });
window.addEventListener('drop', event => {
  event.preventDefault();
  $('drop').hidden = true;
  if (!document.querySelector('dialog[open]')) player.open(event.dataTransfer.files[0]);
});

$('power').onclick = () => { sound.enabled = !sound.enabled; commit('compare'); };
$('match').onclick = () => { sound.match = !sound.match; commit('compare'); };
for (const button of document.querySelectorAll('[data-mode]')) {
  button.onclick = () => { sound.preset(+button.dataset.mode); commit(); };
}
$('reset').onclick = $('reset-mobile').onclick = () => { sound.reset(); commit(); };
for (const name of ['smart','dynamics','contrast']) {
  $(name).onchange = () => { sound[name] = +$(name).value; commit(); };
}
$('width').oninput = () => {
  sound.widthTouched = true;
  sound.width = $('width').valueAsNumber;
  commit();
};
$('trim').oninput = () => { sound.eq.preamp = $('trim').valueAsNumber; commit(); };
$('manual').onclick = () => {
  sound.eq.preamp = sound.trim(player.engine,player.rate);
  sound.eq.auto = false;
  commit();
};
$('auto').onclick = () => {
  const suggestion = player.engine.response(sound.eq, player.rate).suggested;
  confirmCut(sound.trim(player.engine,player.rate), suggestion, () => {
    sound.eq.auto = true;
    sound.eq.preamp = suggestion;
    commit();
  });
};
$('bands').onclick = () => {
  if (sound.eq.enabled) {
    sound.bypassBands(player.engine,player.rate);
    commit();
  } else {
    const next = sound.eq.auto ? player.engine.response(sound.eq,player.rate).suggested : sound.eq.preamp;
    confirmCut(sound.eq.preamp, next, () => { sound.eq.enabled = true; commit(); });
  }
};
setupEditor(player,sound,commit);
layout();
