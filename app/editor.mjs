import {db, drawResponse, rateLabel} from './sound.mjs';

const $ = id => document.getElementById(id);
const modal = $('editor');
const fields = [
  ['enabled','On','checkbox'],
  ['type','Filter',['Peak','Low shelf','High shelf']],
  ['channel','Channel',['Both','Left','Right']],
  ['hz','Hz',20,20000],
  ['db','Gain (dB)',-24,24],
  ['q','Q',.1,10],
];

function bandRow(b, index, update, remove) {
  const row = document.createElement('div');
  row.className = 'band';
  for (const [key, name, options, max] of fields) {
    const select = Array.isArray(options);
    const label = document.createElement('label');
    label.textContent = name;
    const input = document.createElement(select ? 'select' : 'input');
    input.setAttribute('aria-label', 'Band '+(index+1)+' '+name);
    if (select) {
      options.forEach((text, i) => input.add(new Option(text, i + (key === 'channel' ? 1 : 0))));
      input.value = b[key];
    } else if (options === 'checkbox') {
      label.className = 'checkbox';
      input.type = 'checkbox';
      input.checked = b.enabled;
    } else {
      input.type = 'number';
      input.required = true;
      input.min = options;
      input.max = max;
      input.step = 'any';
      input.value = b[key];
      input.setAttribute('aria-describedby','limits');
    }
    input.addEventListener('input', () => {
      b[key] = key === 'enabled' ? input.checked : select ? +input.value : input.valueAsNumber;
      update();
    });
    label.append(input);
    row.append(label);
  }
  const button = document.createElement('button');
  button.className = 'icon';
  button.setAttribute('aria-label','Remove band '+(index+1));
  button.innerHTML = '<svg aria-hidden="true"><use href="#close-icon"/></svg>';
  button.onclick = remove;
  row.append(button);
  return row;
}

export function confirmCut(from, to, action) {
  if (to <= from+1e-8) return action();
  $('confirm-message').textContent =
    `Changing from ${db(from)} to ${db(to)} will make playback louder. Check your master volume first.`;
  $('accept').onclick = () => { $('confirm').close(); action(); };
  $('confirm').showModal();
}

export function setupEditor(player, sound, commit) {
  let draft, imported, suggested, reading = 0;
  const error = text => {
    $('eq-error').textContent = text;
    $('eq-error').hidden = !text;
    $('apply').disabled = !!text;
  };
  const update = () => {
    error('');
    const count = draft.bands.length;
    $('band-count').textContent = `Bands · ${count} of 30`;
    $('add').disabled = count >= 30;
    if ($('rows').querySelector(':invalid')) {
      error('Check the highlighted values. Frequency, gain and Q must be within the listed ranges.');
      return;
    }
    try {
      suggested = drawResponse($('draft-graph'), player.engine, draft, player.rate);
    } catch (e) { error(e.message); return; }
    $('graph-rate').textContent = rateLabel(player.rate);
    const active = sound.trim(player.engine, player.rate);
    const choices = [['Imported', imported == null ? 'None' : db(imported)],
                     ['Suggested',db(suggested)],['Active',db(active)]];
    if (draft.balance) choices.push(['Balance',db(draft.balance)]);
    $('values').replaceChildren(...choices.map(([title,value]) => {
      const item = document.createElement('span'), amount = document.createElement('b');
      amount.textContent = value;
      item.append(title,amount);
      return item;
    }));
    $('warning').textContent = imported > 0
      ? 'The imported preamp is positive. Keep the current cut or choose Auto. Manual preamp is available in Controls.'
      : draft.balance ? 'A channel-specific preamp adds the displayed balance while EQ bands are on.' :
        'Apply replaces all bands. Only the selected preamp is used.';
  };

  function rows() {
    $('rows').replaceChildren(...draft.bands.map((band, index) => bandRow(band,index,update,() => {
      draft.bands.splice(index,1);
      rows();
      ($('rows').children[index]?.querySelector('input') || $('add')).focus();
    })));
    update();
  }

  function review() {
    $('review').hidden = false;
    const choice = $('choice');
    choice.replaceChildren(new Option('Keep current cut','keep'), new Option('Auto','auto'));
    if (imported != null && imported <= 0) choice.add(new Option('Use imported '+db(imported),'import'));
    choice.value = sound.eq.auto && sound.eq.enabled ? 'auto' : 'keep';
    rows();
  }

  function preview() {
    if (!player.engine) return;
    try {
      if (!$('text').value.trim()) throw new Error('Paste an EQ preset or open a text file first.');
      draft = player.engine.parse($('text').value);
      imported = draft.auto ? null : draft.preamp;
      review();
      $('review').scrollIntoView({block:'nearest'});
    } catch (e) {
      $('review').hidden = true;
      error(e.message);
    }
  }

  function start(isImport) {
    ++reading;
    error('');
    $('importer').hidden = !isImport;
    $('review').hidden = isImport;
    $('eq-label').textContent = isImport ? 'Import EQ preset' : 'Edit EQ bands';
    $('text').value = '';
    imported = null;
    draft = structuredClone(sound.eq);
    if (!isImport) review();
    else $('apply').disabled = true;
    modal.showModal();
    modal.querySelector('.body').scrollTop = 0;
    (isImport ? $('text') : $('add')).focus({preventScroll:true});
  }

  $('edit').onclick = () => start(false);
  $('import').onclick = () => start(true);
  $('preview').onclick = preview;
  $('text').oninput = () => {
    ++reading;
    error('');
    $('review').hidden = true;
    $('apply').disabled = true;
  };
  $('load-text').onclick = () => $('preset-file').click();
  $('preset-file').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const token = ++reading;
    $('review').hidden = true;
    $('apply').disabled = true;
    try {
      if (file.size > 16384) throw new Error('Preset exceeds 16,384 bytes.');
      const text = await file.text();
      if (token !== reading || !modal.open) return;
      $('text').value = text;
      preview();
    } catch (err) {
      if (token === reading) error(err.message);
    }
  };
  $('add').onclick = () => {
    if (draft.bands.length >= 30) return;
    draft.bands.push({enabled:true,channel:1,type:0,hz:1000,db:0,q:1.41});
    rows();
    $('rows').lastChild.querySelector('input[type=number]').focus();
  };
  $('apply').onclick = () => {
    if ($('review').hidden || $('apply').disabled) return;
    const cut = sound.trim(player.engine,player.rate);
    const choice = $('choice').value;
    const next = choice === 'auto' ? suggested : choice === 'import' ? imported : cut;
    if (!(next <= 0 && next >= -60)) return error('Choose a non-positive preamp.');
    const eq = {...draft, enabled:true, auto:choice === 'auto', preamp:next};
    try {
      player.engine.packet({...sound.selection().settings, eq}, player.rate);
    } catch (e) { error(e.message); return; }
    confirmCut(cut, next, () => {
      sound.eq = eq;
      modal.close();
      commit();
      $('notice').textContent = `Applied ${eq.bands.length} bands with ${db(next)} preamp.`;
    });
  };
}
