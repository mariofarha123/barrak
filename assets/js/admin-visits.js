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
  const pending = new Map();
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
    byId('visit-qr-note').textContent = 'Display at the counter. Each account can check in once per day.';
    const url = new URL('../', location.href);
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
      for (const value of [customer.name || customer.phone, customer.count, customer.giftsGiven]) {
        row.insertCell().textContent = value;
      }
      if (customer.name) {
        const phone = document.createElement('span');
        phone.className = 'd-block text-small text-muted-brand';
        phone.textContent = customer.phone;
        row.cells[0].append(phone);
      }
      const reward = row.insertCell();
      if (customer.ready) {
        const label = document.createElement('p');
        label.className = 'text-small mb-1';
        label.textContent = customer.gift;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-soft';
        button.textContent = 'Mark gift given';
        button.setAttribute('aria-label', `Mark gift given for ${customer.name || customer.phone}`);
        button.addEventListener('click', () => giveGift(customer, button));
        reward.append(label, button);
      } else {
        reward.textContent = customer.target ? `${customer.available} / ${customer.target} visits` : 'No visit reward set';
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
      target.value = result.program?.target ?? 7;
      gift.value = result.program?.gift ?? '';
    }
    renderQr(result.program);
    if (changed) renderCustomers();
  }

  async function load() {
    if (view.hidden || loading || busy) return;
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

  async function giveGift(customer, button) {
    if (busy) return;
    busy = true;
    version += 1;
    save.disabled = button.disabled = true;
    feedback('');
    const request = pending.get(customer.phone) || {
      id: crypto.randomUUID(), phone: customer.phone, used: customer.used, target: customer.target, gift: customer.gift
    };
    pending.set(customer.phone, request);
    try {
      const result = await data.redeemVisitGift(request);
      pending.delete(customer.phone);
      feedback(`${result.gift} marked as given to ${customer.name || customer.phone}.`);
    } catch (error) {
      if (error.message.includes('changed') || error.message.includes('has not earned')) pending.delete(customer.phone);
      feedback(error.message || 'The gift could not be confirmed.');
    } finally {
      busy = false;
      save.disabled = button.disabled = false;
      load();
    }
  }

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
      feedback('Visit reward saved.');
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
  return { load };
})();
