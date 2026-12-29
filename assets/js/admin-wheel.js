// Staff side of Spin the wheel: set up the slices, reset spins, and give prizes.
const barrakWheelAdmin = (() => {
  const byId = id => document.getElementById(id);
  const data = window.barrakData;
  const number = new Intl.NumberFormat('en');
  const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const statusText = { Unused: 'Not collected', Redeemed: 'Collected', Expired: 'Expired', 'No prize': 'No prize' };
  const statusTone = { Unused: 'tone-red', Redeemed: 'tone-sage', Expired: 'tone-cream', 'No prize': 'tone-muted' };
  const form = byId('wheel-form');
  const list = byId('wheel-slices');
  const activeSwitch = byId('wheel-active');
  const validDays = byId('wheel-valid-days');
  const save = byId('save-wheel');
  const addSlice = byId('add-wheel-slice');
  const discard = byId('reset-wheel-form');
  const roundButton = byId('start-wheel-round');
  const roundConfirm = byId('wheel-round-confirm');
  const codeForm = byId('wheel-code-form');
  const codeInput = byId('wheel-code');
  const search = byId('wheel-spin-search');
  const filter = byId('wheel-spin-filter');
  const rows = byId('wheel-spin-rows');
  const more = byId('wheel-more-spins');
  const prizeDialog = byId('wheel-prize-modal');
  const prizeModal = bootstrap.Modal.getOrCreateInstance(prizeDialog);
  const prizeConfirm = byId('confirm-wheel-prize');
  const pageSize = 30;
  let snapshot = null;
  let loading = null;
  let busy = false;
  let dirty = false;
  let version = 0;
  let shown = pageSize;
  let prizeFor = null;
  let prizeTrigger = null;
  let prizeDone = null;
  let previewKey = '';

  function make(tag, className = '', text = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== '') node.textContent = text;
    return node;
  }

  function message(id, text = '') {
    const output = byId(id);
    output.textContent = text;
    output.hidden = !text;
  }

  function notify(text, error = false) {
    message('wheel-feedback', text);
    byId('wheel-feedback').classList.toggle('is-error', error);
  }

  // Suggested slices for a new wheel. Nothing is shown to customers until staff save and switch it on.
  function starterSlices() {
    return [
      ['Free espresso', true, 15, 30], ['Try again', false, 25, null], ['Free pastry', true, 15, 30],
      ['10% off your order', true, 15, 50], ['Try again', false, 25, null], ['Free coffee & sweet', true, 5, 10]
    ].map(([label, win, chance, stock]) => ({ id: crypto.randomUUID(), label, win, chance, stock, won: 0 }));
  }

  function numberInput(className, { min, max, placeholder = '' }) {
    const input = make('input', `form-control ${className}`);
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = min;
    if (max !== undefined) input.max = max;
    input.step = 1;
    input.placeholder = placeholder;
    return input;
  }

  function field(label, control) {
    const wrap = make('div', 'slice-field');
    const caption = make('span', 'slice-field-label', label);
    caption.setAttribute('aria-hidden', 'true');
    wrap.append(caption, control);
    return wrap;
  }

  function sliceRow(slice, index) {
    const position = index + 1;
    const row = make('li', 'slice-row');
    row.dataset.id = slice.id;
    row.dataset.won = slice.won || 0;
    const name = make('input', 'form-control slice-name');
    name.type = 'text';
    name.maxLength = 32;
    name.autocomplete = 'off';
    name.value = slice.label;
    name.setAttribute('aria-label', `Slice ${position} name`);
    const type = make('select', 'form-select slice-type');
    type.dataset.search = 'off';
    type.setAttribute('aria-label', `Slice ${position} type`);
    type.append(new Option('Prize', 'prize'), new Option('No prize', 'none'));
    type.value = slice.win ? 'prize' : 'none';
    const chance = numberInput('slice-chance', { min: 0, max: 100 });
    chance.value = Number.isFinite(slice.chance) ? slice.chance : '';
    chance.setAttribute('aria-label', `Slice ${position} chance in percent`);
    const chanceGroup = make('span', 'input-group');
    chanceGroup.append(chance, make('span', 'input-group-text', '%'));
    const stock = numberInput('slice-stock', { min: 0, placeholder: 'No limit' });
    stock.value = slice.stock ?? '';
    stock.setAttribute('aria-label', `Slice ${position} stock until spins are reset`);
    const won = make('span', 'slice-won', number.format(slice.won || 0));
    won.setAttribute('aria-label', `${number.format(slice.won || 0)} won since spins were reset`);
    const remove = make('button', 'btn btn-icon slice-remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove slice ${position}`);
    remove.append(make('i', 'bi bi-trash3'));
    remove.firstChild.setAttribute('aria-hidden', 'true');
    row.append(make('span', 'slice-swatch'), field('Name', name), field('Type', type), field('Chance', chanceGroup),
      field('Stock', stock), won, remove);
    return row;
  }

  function readSlices() {
    return Array.from(list.children, row => {
      const win = row.querySelector('select.slice-type').value === 'prize';
      const chance = row.querySelector('.slice-chance').value.trim();
      const stock = row.querySelector('.slice-stock').value.trim();
      return {
        id: row.dataset.id, label: row.querySelector('.slice-name').value.trim(), win,
        chance: chance === '' ? NaN : Number(chance),
        stock: !win || stock === '' ? null : Number(stock),
        won: Number(row.dataset.won) || 0
      };
    });
  }

  function readRequest() {
    return {
      active: activeSwitch.checked,
      validDays: validDays.value.trim() === '' ? NaN : Number(validDays.value),
      slices: readSlices().map(({ won, ...slice }) => slice)
    };
  }

  function showSlices(slices, focus) {
    list.replaceChildren(...slices.map(sliceRow));
    refreshEditor();
    focus?.(list);
  }

  function fillForm(wheel) {
    // Before the first save the wheel is off, so the switch shows what customers see.
    const setup = wheel || { active: false, validDays: 7, slices: starterSlices() };
    activeSwitch.checked = setup.active;
    validDays.value = setup.validDays;
    showSlices(setup.slices);
    setDirty(false);
  }

  function setDirty(value) {
    dirty = value;
    discard.hidden = !value || !snapshot;
  }

  function refreshEditor() {
    const slices = readSlices();
    const colors = barrakWheel.fills(slices);
    Array.from(list.children).forEach((row, index) => {
      row.querySelector('.slice-swatch').style.background = colors[index];
      const stock = row.querySelector('.slice-stock');
      stock.disabled = busy || !slices[index].win;
      if (!slices[index].win) stock.value = '';
      row.querySelector('.slice-remove').disabled = busy || slices.length <= 2;
    });
    addSlice.disabled = busy || slices.length >= BARRAK.maxWheelSlices;
    const total = slices.reduce((sum, slice) => sum + (Number.isFinite(slice.chance) ? slice.chance : 0), 0);
    const output = byId('wheel-chance-total');
    output.textContent = total === 100 ? 'Chances add up to 100%'
      : total < 100 ? `Chances add up to ${total}% · add ${100 - total}% more` : `Chances add up to ${total}% · remove ${total - 100}%`;
    output.classList.toggle('is-off', total !== 100);
    drawPreview(slices);
  }

  function drawPreview(slices) {
    const shown = slices.map((slice, index) => ({ id: slice.id, label: slice.label || `Slice ${index + 1}`, win: slice.win }));
    const key = JSON.stringify(shown);
    if (key === previewKey) return;
    previewKey = key;
    barrakWheel.create(byId('wheel-preview'), shown);
  }

  function setBusy(value) {
    busy = value;
    for (const control of form.querySelectorAll('input, select, button')) control.disabled = value;
    activeSwitch.disabled = value;
    roundButton.disabled = value || !snapshot?.wheel;
    refreshEditor();
  }

  function renderStatus() {
    const wheel = snapshot?.wheel;
    byId('wheel-status-note').textContent = !wheel
      ? 'Off · switch it on to show the wheel to customers.'
      : wheel.active ? 'On · every signed-in customer can spin once per phone number.' : 'Off · customers don’t see the wheel.';
    const round = snapshot?.round || { spins: 0, won: 0, given: 0 };
    byId('wheel-round-spins').textContent = number.format(round.spins);
    byId('wheel-round-won').textContent = number.format(round.won);
    byId('wheel-round-given').textContent = number.format(round.given);
    byId('wheel-round-note').textContent = wheel
      ? `Counting spins since ${day.format(new Date(wheel.roundStartedAt))}. Each phone number can spin once until you reset spins.`
      : 'Each phone number can spin once until you reset spins. Switch the wheel on to open it.';
    roundButton.disabled = busy || !wheel;
    // Keep the "won" column of an unsaved edit current.
    for (const row of list.children) {
      const slice = wheel?.slices.find(entry => entry.id === row.dataset.id);
      row.dataset.won = slice?.won || 0;
      const won = row.querySelector('.slice-won');
      won.textContent = number.format(slice?.won || 0);
      won.setAttribute('aria-label', `${number.format(slice?.won || 0)} won since spins were reset`);
    }
  }

  function spinRow(spin) {
    const row = make('tr');
    const customer = make('td', 'cell-customer', spin.name || spin.phone);
    if (spin.name) customer.append(make('span', 'd-block text-small text-muted-brand', spin.phone));
    const code = make('td', 'cell-code');
    if (spin.code) code.append(make('span', 'prize-code', spin.code));
    else code.textContent = '—';
    const status = make('td', 'cell-status');
    status.append(make('span', `order-status text-small ${statusTone[spin.status]}`, statusText[spin.status]));
    const action = make('td', 'text-end cell-actions');
    if (spin.status === 'Unused') {
      const give = make('button', 'btn btn-brand', 'Give prize');
      give.type = 'button';
      give.dataset.code = spin.code;
      give.disabled = busy;
      give.setAttribute('aria-label', `Give ${spin.prize} to ${spin.name || spin.phone}`);
      give.addEventListener('click', () => openPrize(spin, give));
      action.append(give);
    }
    row.append(customer, make('td', 'cell-prize', spin.prize), code, make('td', 'cell-time', when.format(new Date(spin.spunAt))), status, action);
    return row;
  }

  function renderSpins() {
    const query = search.value.trim().toLocaleLowerCase();
    const status = filter.value;
    const spins = snapshot?.spins || [];
    const matches = spins.filter(spin => (!status || spin.status === status) &&
      (!query || `${spin.name} ${spin.phone} ${spin.prize} ${spin.code}`.toLocaleLowerCase().includes(query)));
    rows.replaceChildren(...matches.slice(0, shown).map(spinRow));
    const empty = byId('wheel-spins-empty');
    empty.hidden = matches.length > 0;
    empty.textContent = spins.length ? 'No spins match this search.' : 'No spins yet. They appear here as customers spin the wheel.';
    more.hidden = matches.length <= shown;
  }

  function renderLink() {
    const link = byId('wheel-link');
    if (link.value) return;
    const url = data.siteUrl();
    url.searchParams.set('spin', '1');
    link.value = url.href;
    if (typeof window.qrcode === 'function') {
      const qr = window.qrcode(0, 'M');
      qr.addData(url.href);
      qr.make();
      const source = qr.createDataURL(6);
      byId('wheel-qr-image').src = source;
      byId('download-wheel-qr').href = source;
      byId('wheel-qr-image').hidden = byId('download-wheel-qr').hidden = false;
    }
  }

  function load() {
    // Callers that arrive during a refresh wait for that same refresh.
    loading ||= refresh().finally(() => { loading = null; });
    return loading;
  }

  async function refresh() {
    const request = ++version;
    renderLink();
    try {
      const result = await data.loadWheelDashboard();
      if (request !== version) return;
      const first = !snapshot;
      snapshot = result;
      if (first || (!dirty && !busy)) fillForm(result.wheel);
      if (!busy) setBusy(false);
      renderStatus();
      renderSpins();
    } catch (error) {
      notify(error.message || 'The wheel could not load. Refresh to try again.', true);
    }
  }

  function focusProblem(text) {
    const rowsList = Array.from(list.children);
    const slices = readSlices();
    let target = null;
    if (/^Name slice (\d+)/.test(text)) target = rowsList[Number(RegExp.$1) - 1]?.querySelector('.slice-name');
    else if (/chance|Chances|prize a chance/i.test(text)) target = rowsList[slices.findIndex(slice => !Number.isSafeInteger(slice.chance))]?.querySelector('.slice-chance') || rowsList[0]?.querySelector('.slice-chance');
    else if (/stock/i.test(text)) target = rowsList[slices.findIndex(slice => slice.stock !== null && !Number.isSafeInteger(slice.stock))]?.querySelector('.slice-stock');
    else if (/collectable/.test(text)) target = validDays;
    target?.focus();
  }

  form.addEventListener('input', () => {
    setDirty(true);
    message('wheel-form-error');
    refreshEditor();
  });
  form.addEventListener('change', event => {
    // The switch takes effect at once: flipping it saves the wheel, so "on" always means customers see it.
    if (event.target === activeSwitch) {
      form.requestSubmit();
      return;
    }
    setDirty(true);
    refreshEditor();
  });

  list.addEventListener('click', event => {
    const remove = event.target.closest('.slice-remove');
    if (!remove || busy) return;
    const rowsList = Array.from(list.children);
    const index = rowsList.indexOf(remove.closest('.slice-row'));
    const slices = readSlices();
    slices.splice(index, 1);
    setDirty(true);
    showSlices(slices, element => {
      const next = element.children[Math.min(index, element.children.length - 1)];
      (next?.querySelector('.slice-remove:enabled') || addSlice).focus();
    });
  });

  addSlice.addEventListener('click', () => {
    const slices = readSlices();
    if (slices.length >= BARRAK.maxWheelSlices) return;
    slices.push({ id: crypto.randomUUID(), label: '', win: true, chance: 0, stock: null, won: 0 });
    setDirty(true);
    showSlices(slices, element => element.lastElementChild.querySelector('.slice-name').focus());
  });

  discard.addEventListener('click', () => {
    fillForm(snapshot?.wheel);
    message('wheel-form-error');
    save.focus();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    // The switch submits without a submitter; the Save button (or Enter in a field) has one.
    const switched = !event.submitter;
    message('wheel-form-error');
    notify('');
    const request = readRequest();
    try {
      BARRAK.wheelSetup(request);
    } catch (error) {
      message('wheel-form-error', error.message);
      activeSwitch.checked = Boolean(snapshot?.wheel?.active);
      focusProblem(error.message);
      return;
    }
    setBusy(true);
    save.textContent = 'Saving…';
    try {
      const wheel = await data.saveWheel(request);
      snapshot = { ...snapshot, wheel };
      setDirty(false);
      busy = false;
      fillForm(wheel);
      if (switched) notify(wheel.active ? 'Wheel is on. Signed-in customers can spin it now.' : 'Wheel is off. Customers no longer see it.');
      else notify(wheel.active
        ? 'Wheel saved. Signed-in customers can spin it now.'
        : 'Wheel saved. Customers won’t see it until you switch it on.');
      load();
    } catch (error) {
      message('wheel-form-error', error.message || 'The wheel could not be saved.');
      activeSwitch.checked = Boolean(snapshot?.wheel?.active);
    } finally {
      save.textContent = 'Save wheel';
      setBusy(false);
      renderStatus();
    }
  });

  roundButton.addEventListener('click', () => {
    roundButton.hidden = true;
    roundConfirm.hidden = false;
    byId('wheel-round-confirm-text').focus();
  });
  byId('cancel-wheel-round').addEventListener('click', () => {
    roundConfirm.hidden = true;
    roundButton.hidden = false;
    roundButton.focus();
  });
  byId('confirm-wheel-round').addEventListener('click', async event => {
    const button = event.currentTarget;
    if (busy || !snapshot?.wheel) return;
    button.disabled = true;
    setBusy(true);
    try {
      await data.startWheelRound(snapshot.wheel.round);
      roundConfirm.hidden = true;
      roundButton.hidden = false;
      notify('Spins reset. Every phone number can spin once more.');
      busy = false;
      await load();
      roundButton.focus();
    } catch (error) {
      notify(error.message || 'Spins could not be reset.', true);
    } finally {
      button.disabled = false;
      setBusy(false);
      renderStatus();
    }
  });

  function openPrize(spin, trigger, done = null) {
    prizeFor = spin;
    prizeTrigger = trigger;
    prizeDone = done;
    byId('wheel-prize-name').textContent = spin.prize;
    byId('wheel-prize-customer').textContent = spin.name ? `${spin.name} · ${spin.phone}` : spin.phone;
    byId('wheel-prize-code').textContent = spin.code;
    byId('wheel-prize-valid').textContent = when.format(new Date(spin.validUntil));
    message('wheel-prize-error');
    prizeConfirm.disabled = false;
    prizeModal.show();
    return true;
  }

  prizeDialog.addEventListener('shown.bs.modal', () => prizeConfirm.focus());
  prizeDialog.addEventListener('hidden.bs.modal', () => {
    const trigger = prizeTrigger;
    prizeFor = prizeTrigger = prizeDone = null;
    if (trigger?.isConnected && !trigger.closest('[hidden]')) trigger.focus();
    else if (!codeInput.closest('[hidden]')) codeInput.focus();
  });

  byId('wheel-prize-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!prizeFor || prizeConfirm.disabled) return;
    const spin = prizeFor;
    prizeConfirm.disabled = true;
    prizeConfirm.textContent = 'Saving…';
    message('wheel-prize-error');
    try {
      const redeemed = await data.redeemWheelPrize({ code: spin.code });
      const done = prizeDone;
      if (snapshot) {
        version += 1; // A refresh that began before this must not show the prize as unused again.
        snapshot.spins = snapshot.spins.map(entry => entry.id === redeemed.id ? { ...entry, ...redeemed } : entry);
        renderSpins();
      }
      if (done) {
        // Given from the customer lookup: that view says what happened and moves focus.
        prizeTrigger = null;
        prizeModal.hide();
        done(redeemed);
        return;
      }
      codeInput.value = '';
      prizeTrigger = codeInput;
      prizeModal.hide();
      notify(`${redeemed.prize} given to ${redeemed.name || redeemed.phone}. The code can’t be used again.`);
      load();
    } catch (error) {
      message('wheel-prize-error', error.message || 'The prize could not be saved.');
      prizeConfirm.disabled = false;
      load();
    } finally {
      prizeConfirm.textContent = 'Prize given';
    }
  });

  codeForm.addEventListener('submit', async event => {
    event.preventDefault();
    const code = BARRAK.wheelCodeText(codeInput.value);
    message('wheel-code-error');
    codeInput.removeAttribute('aria-invalid');
    const fail = text => {
      message('wheel-code-error', text);
      codeInput.setAttribute('aria-invalid', 'true');
      codeInput.focus();
    };
    if (!/^[A-Z0-9]{6}$/.test(code)) return fail('Enter the 6-character prize code.');
    const find = () => snapshot?.spins.find(spin => spin.win && spin.code === code);
    // The customer may have spun a moment ago: get the latest spins before saying the code is unknown.
    // A refresh that was already running may have started before the spin, so follow it with a new one.
    if (!find()) {
      const button = codeForm.querySelector('button[type="submit"]');
      if (button.disabled) return;
      button.disabled = true;
      message('wheel-code-error', 'Checking the code…');
      const running = Boolean(loading);
      await load();
      if (running && !find()) await load();
      button.disabled = false;
      message('wheel-code-error');
    }
    const spin = find();
    if (!spin) return fail('No prize has this code. Check the code on the customer’s phone.');
    if (spin.status === 'Redeemed') return fail(`This prize was already given on ${when.format(new Date(spin.redeemedAt))}.`);
    if (spin.status === 'Expired') return fail(`This prize expired on ${when.format(new Date(spin.validUntil))}.`);
    openPrize(spin, codeForm.querySelector('button[type="submit"]'));
  });

  search.addEventListener('input', () => { shown = pageSize; renderSpins(); });
  filter.addEventListener('change', () => { shown = pageSize; renderSpins(); });
  more.addEventListener('click', () => {
    const first = shown;
    shown += pageSize;
    renderSpins();
    const row = rows.children[first];
    if (row) {
      row.tabIndex = -1;
      row.focus();
    }
  });
  byId('copy-wheel-link').addEventListener('click', async event => {
    const button = event.currentTarget;
    try {
      await navigator.clipboard.writeText(byId('wheel-link').value);
      button.textContent = 'Copied';
    } catch {
      byId('wheel-link').select();
      button.textContent = 'Press Ctrl+C';
    }
    window.setTimeout(() => { button.textContent = 'Copy'; }, 1800);
  });

  return { load, givePrize: (spin, { trigger, done }) => openPrize(spin, trigger, done) };
})();
