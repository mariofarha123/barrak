const barrakVisits = (() => {
  const byId = id => document.getElementById(id);
  const data = window.barrakData;
  const view = byId('visits-view');
  const form = byId('visit-program-form');
  const target = byId('visit-target');
  const gift = byId('visit-gift');
  const save = byId('save-visit-program');
  const search = byId('visit-customer-search');
  const rows = byId('visit-customer-rows');
  const qrUpload = byId('visit-qr-upload');
  const giftDialog = byId('stamp-gift-modal');
  const giftModal = bootstrap.Modal.getOrCreateInstance(giftDialog);
  const giftForm = byId('stamp-gift-form');
  const giftChoice = byId('stamp-gift-choice');
  const giftConfirm = byId('confirm-stamp-gift');
  const pending = new Map();
  let giftFor;
  let snapshot;
  let loading = false;
  let busy = false;
  let editing = false;
  let version = 0;
  let displayedQr;

  function feedback(text) {
    const output = byId('visit-admin-feedback');
    output.textContent = text;
    output.hidden = !text;
  }

  function renderQr(program) {
    const content = byId('visit-qr-content');
    content.hidden = !program;
    if (!program) return;
    byId('visit-qr-note').textContent = 'Display it at the counter. Each customer account gets one stamp per day.';
    const url = data.siteUrl();
    url.searchParams.set('visit', program.code);
    const link = byId('visit-qr-link');
    link.value = url.href;
    const key = `${url.href}|${program.qrImage || ''}`;
    if (displayedQr === key) return;
    displayedQr = key;
    const image = byId('visit-qr-image');
    const download = byId('download-visit-qr');
    function showImage(source, extension) {
      if (displayedQr !== key) return;
      image.src = source;
      download.href = source;
      download.download = `barrak-shop-visits.${extension}`;
      image.hidden = download.hidden = false;
    }
    if (typeof window.qrcode === 'function') {
      const qr = window.qrcode(0, 'M');
      qr.addData(url.href);
      qr.make();
      showImage(qr.createDataURL(6), 'gif');
    }
    if (program.qrImage) {
      data.photoSource(program.qrImage).then(source => showImage(source, 'png')).catch(() => {
        if (displayedQr === key) feedback('The uploaded QR could not load. Use the check-in link to generate it again.');
      });
    }
  }

  async function validateQr(photo) {
    if (typeof window.jsQR !== 'function') throw new Error('The QR reader could not load. Reload the dashboard and try again.');
    const bitmap = await createImageBitmap(photo);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    try {
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = window.jsQR(pixels.data, pixels.width, pixels.height);
      if (!decoded) throw new Error('No readable QR code was found. Upload a clear QR image.');
      if (decoded.data.trim() !== byId('visit-qr-link').value) {
        throw new Error('This QR opens a different link. Generate your QR using the check-in link shown here.');
      }
    } finally {
      bitmap.close();
    }
  }

  function renderCustomers() {
    if (!snapshot) return;
    const query = search.value.trim().toLocaleLowerCase();
    const matches = snapshot.customers.map(customer => ({
      ...customer, name: [customer.firstName, customer.lastName].filter(Boolean).join(' ')
    })).filter(customer => `${customer.name} ${customer.phone}`.toLocaleLowerCase().includes(query))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    rows.replaceChildren(...matches.map(customer => {
      const row = document.createElement('tr');
      row.insertCell().textContent = customer.name || customer.phone;
      if (customer.name) {
        const phone = document.createElement('span');
        phone.className = 'd-block text-small text-muted-brand';
        phone.textContent = customer.phone;
        row.cells[0].append(phone);
      }
      const card = row.insertCell();
      if (customer.target) {
        const stamps = document.createElement('div');
        stamps.className = 'stamp-cell';
        stamps.append(barrakCatalog.stampSlots(customer, 'compact'), stampLabel(customer));
        card.append(stamps);
      } else card.textContent = 'No stamp card set';
      row.cells[0].className = 'cell-customer';
      card.className = 'cell-card';
      const visits = row.insertCell();
      visits.className = 'cell-count';
      visits.dataset.label = 'Visits';
      visits.textContent = customer.count;
      const gifts = row.insertCell();
      gifts.className = 'cell-count';
      gifts.dataset.label = 'Gifts given';
      gifts.textContent = customer.giftsGiven;
      const action = row.insertCell();
      action.className = 'text-end cell-actions';
      if (customer.ready) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-brand';
        button.textContent = 'Give gift';
        button.setAttribute('aria-label', `Give stamp card gift to ${customer.name || customer.phone}`);
        button.addEventListener('click', () => giveGift(customer, { trigger: button, done: result => {
          feedback(`${result.gift} given to ${customer.name || customer.phone}. Their stamp card is back to zero.`);
        } }));
        action.append(button);
      }
      return row;
    }));
    const empty = byId('visit-customers-empty');
    empty.hidden = matches.length > 0;
    empty.textContent = query ? 'No matching customers.' : 'No customers yet.';
  }

  function update(result) {
    const changed = JSON.stringify(snapshot) !== JSON.stringify(result);
    snapshot = result;
    if (!editing) {
      target.value = result.program?.target ?? BARRAK.defaultStamps;
      gift.value = result.program?.gift ?? '';
    }
    renderQr(result.program);
    if (changed) renderCustomers();
  }

  async function load(ahead = false) {
    if ((view.hidden && !ahead) || loading || busy) return;
    const request = version;
    loading = true;
    try {
      const result = await data.loadVisitDashboard();
      if (request === version) update(result);
    } catch (error) {
      if (request === version) feedback(error.message || 'Shop visits could not be loaded.');
    } finally {
      loading = false;
      save.disabled = busy || !snapshot;
    }
  }

  function stampLabel(progress) {
    const label = document.createElement('span');
    label.className = 'text-small fw-bold';
    label.textContent = progress.ready ? 'Gift ready' : `${progress.stamps}/${progress.target}`;
    return label;
  }

  // Opens the gift form for a customer with a full card. Used here and by the Customers lookup.
  function giveGift(customer, { trigger, done } = {}) {
    if (busy || !customer?.ready) return;
    giftFor = { customer, trigger, done };
    const name = customer.name || customer.phone;
    byId('stamp-gift-customer').textContent = customer.name ? `${customer.name} · ${customer.phone}` : customer.phone;
    byId('stamp-gift-slots').replaceChildren(barrakCatalog.stampSlots(customer, 'compact'));
    giftChoice.value = pending.get(customer.phone)?.gift || customer.gift || snapshot?.program?.gift || '';
    giftConfirm.setAttribute('aria-label', `Give gift to ${name} and reset the stamp card`);
    message('');
    giftModal.show();
    return true;
  }

  function message(text) {
    const output = byId('stamp-gift-error');
    output.textContent = text;
    output.hidden = !text;
  }

  giftDialog.addEventListener('shown.bs.modal', () => giftChoice.select());
  byId('stamp-gift-picks').addEventListener('click', event => {
    const pick = event.target.closest('button');
    if (!pick || busy) return;
    giftChoice.value = pick.textContent;
    message('');
    giftChoice.focus();
  });
  giftDialog.addEventListener('hide.bs.modal', event => { if (busy && giftFor) event.preventDefault(); });
  giftDialog.addEventListener('hidden.bs.modal', () => {
    if (giftFor?.trigger?.isConnected) giftFor.trigger.focus();
    giftFor = undefined;
  });
  giftForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !giftFor) return;
    const { customer, done } = giftFor;
    const gift = giftChoice.value.trim();
    if (!gift) {
      message('Enter the gift you are giving, such as a coffee.');
      giftChoice.focus();
      return;
    }
    busy = true;
    version += 1;
    save.disabled = giftConfirm.disabled = giftChoice.disabled = true;
    giftConfirm.textContent = 'Saving…';
    message('');
    const previous = pending.get(customer.phone);
    const request = { ...(previous || { id: crypto.randomUUID(), phone: customer.phone, used: customer.used, target: customer.target }), gift };
    pending.set(customer.phone, request);
    let result;
    try {
      result = await data.redeemVisitGift(request);
      pending.delete(customer.phone);
    } catch (error) {
      if (/changed|not full/.test(error.message)) pending.delete(customer.phone);
      message(error.message || 'The gift could not be confirmed. Try again.');
    } finally {
      busy = false;
      save.disabled = giftConfirm.disabled = giftChoice.disabled = false;
      giftConfirm.textContent = 'Give gift and reset card';
    }
    if (!result) return;
    giftModal.hide();
    done?.(result);
    load();
  });

  form.addEventListener('input', () => { editing = true; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !snapshot) return;
    busy = true;
    version += 1;
    save.disabled = target.disabled = gift.disabled = true;
    feedback('');
    try {
      const program = await data.saveVisitProgram({ target: target.valueAsNumber, gift: gift.value });
      editing = false;
      renderQr(program);
      feedback('Stamp card saved.');
    } catch (error) {
      feedback(error.message || 'The visit reward could not be saved.');
    } finally {
      busy = false;
      save.disabled = target.disabled = gift.disabled = false;
      load();
    }
  });
  search.addEventListener('input', renderCustomers);
  qrUpload.addEventListener('change', async () => {
    const file = qrUpload.files[0];
    qrUpload.value = '';
    if (!file || busy) return;
    busy = true;
    version += 1;
    save.disabled = qrUpload.disabled = true;
    feedback('Checking QR image…');
    try {
      renderQr(await data.saveVisitQr(file, validateQr));
      feedback('Your QR image was saved.');
    } catch (error) {
      feedback(error.message || 'The QR image could not be saved.');
    } finally {
      busy = false;
      save.disabled = qrUpload.disabled = false;
      load();
    }
  });
  return { load, giveGift, stampLabel };
})();
