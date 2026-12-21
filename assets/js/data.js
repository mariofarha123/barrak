(() => {
  const bridge = window.google?.script?.run;
  const scriptUrl = document.currentScript?.src;
  const previewKey = 'barrak-admin-preview-v1';
  const sessionKey = 'barrak-customer-phone';
  const liveSessionKey = 'barrak-customer-session';
  const photoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const photoRefPattern = /^photo:([a-z\d_-]+)$/i;
  let workbook;

  function callGoogle(method, ...args) {
    return new Promise((resolve, reject) => {
      bridge.withSuccessHandler(resolve).withFailureHandler(reject)[method](...args);
    });
  }

  function previewState() {
    return {
      images: {}, orders: [], createdItems: [], customers: {}, customerPointAdjustments: {}, deletedOrders: {},
      ...JSON.parse(localStorage.getItem(previewKey))
    };
  }

  function updatePreview(update) {
    const commit = () => {
      const state = previewState();
      const result = update(state);
      localStorage.setItem(previewKey, JSON.stringify(state));
      return result;
    };
    return navigator.locks ? navigator.locks.request(previewKey, commit) : commit();
  }

  function previewCatalog(state) {
    const categories = workbook.categories;
    const categoryOrder = new Map(categories.map(({ id }, index) => [id, index]));
    const items = [...workbook.items, ...state.createdItems.map(entry => entry.item)]
      .sort((a, b) => categoryOrder.get(a.categoryId) - categoryOrder.get(b.categoryId))
      .map(item => ({ ...item, imageUrl: state.images[item.id] ?? item.imageUrl }));
    return { categories, items };
  }

  async function loadWorkbook() {
    if (!workbook) {
      const response = await fetch(new URL('../../data/catalog.json', scriptUrl));
      if (!response.ok) throw new Error('The workbook snapshot could not be loaded.');
      workbook = await response.json();
    }
  }

  async function load() {
    if (bridge) return callGoogle('getDashboard');

    await loadWorkbook();
    const state = previewState();
    return { ...previewCatalog(state), orders: BARRAK.staffQueue(state.orders) };
  }

  function liveSession() {
    return JSON.parse(sessionStorage.getItem(liveSessionKey));
  }

  function currentCustomer(state) {
    if (bridge) return liveSession()?.profile || null;
    const phone = sessionStorage.getItem(sessionKey);
    return (state || previewState()).customers[phone] || null;
  }

  async function signInCustomer(details) {
    if (bridge) return callGoogle('sendCustomerCode', details);
    const firstName = details.firstName.trim();
    const lastName = details.lastName.trim();
    const phone = BARRAK.requirePhone(details.phone);
    if (!firstName || !lastName || firstName.length > 60 || lastName.length > 60) {
      throw new Error('Enter a first and last name, up to 60 characters each.');
    }
    const profile = { firstName, lastName, phone };
    await updatePreview(state => { state.customers[phone] = profile; });
    sessionStorage.setItem(sessionKey, phone);
    return profile;
  }

  async function verifyCustomer(challenge, code) {
    const session = await callGoogle('verifyCustomerCode', challenge, code);
    sessionStorage.setItem(liveSessionKey, JSON.stringify(session));
    return session.profile;
  }

  function signOutCustomer() {
    if (bridge) {
      const token = liveSession()?.token;
      sessionStorage.removeItem(liveSessionKey);
      if (token) callGoogle('endCustomerSession', token).catch(() => {});
      return;
    }
    sessionStorage.removeItem(sessionKey);
  }

  function customerActivity(state, phone) {
    const orders = state.orders.filter(order => order.customerPhone === phone);
    let balance = state.customerPointAdjustments[phone] || 0;
    let pending = 0;
    for (const order of orders) {
      if (order.status === 'Completed' || (order.status === 'Open' && order.kind === 'reward')) {
        balance += orderPoints(order);
      } else if (BARRAK.orderActive(order)) {
        pending += order.pointsEarned ?? 0;
      }
    }
    return { balance, pending, orders };
  }

  function orderPoints(order) {
    if (order.kind === 'reward') return -order.pointsSpent;
    return order.pointsEarned ?? 0;
  }

  async function loadShop() {
    if (bridge) return callGoogle('getCustomerDashboard', liveSession()?.token || '');
    await loadWorkbook();
    const state = previewState();
    const customer = currentCustomer(state);
    if (!customer) throw new Error('Sign in to see your menu and points.');
    return { ...previewCatalog(state), ...customerActivity(state, customer.phone) };
  }

  async function loadActivity() {
    if (bridge) return callGoogle('getCustomerActivity', liveSession()?.token || '');
    const state = previewState();
    const customer = currentCustomer(state);
    if (!customer) throw new Error('Sign in to continue.');
    return customerActivity(state, customer.phone);
  }

  async function listOrders() {
    if (bridge) return callGoogle('getStaffOrders');
    return BARRAK.staffQueue(previewState().orders);
  }

  async function createItem(request, file) {
    const photo = file ? await preparePhoto(file) : null;
    if (bridge) return callGoogle('createItem', { ...request, photo: photo ? await encodePhoto(photo) : null });

    const imageUrl = photo ? await savePreviewPhoto(request.requestId, photo) : '';

    return updatePreview(state => {
      const existing = state.createdItems.find(entry => entry.requestId === request.requestId);
      if (existing) return { ...previewCatalog(state), itemId: existing.item.id };

      const category = workbook.categories.find(entry => entry.id === request.categoryId);
      if (!category) throw new Error('Choose a category from the catalog.');
      const highestId = previewCatalog(state).items.reduce((highest, item) => Math.max(highest, Number(item.id)), 0);
      const item = {
        id: String(highestId + 1),
        name: request.name,
        secondName: request.name,
        categoryId: category.id,
        categoryName: category.name,
        imageUrl
      };
      state.createdItems.push({ requestId: request.requestId, item });
      return { ...previewCatalog(state), itemId: item.id };
    });
  }

  async function savePhoto(itemId, requestId, file) {
    const photo = file ? await preparePhoto(file) : null;
    if (bridge) return callGoogle('saveItemPhoto', itemId, requestId, photo ? await encodePhoto(photo) : null);

    const imageUrl = photo ? await savePreviewPhoto(requestId, photo) : '';
    return updatePreview(state => {
      if (!previewCatalog(state).items.some(item => item.id === itemId)) throw new Error('This item could not be found.');
      state.images[itemId] = imageUrl;
      return imageUrl;
    });
  }

  async function preparePhoto(file) {
    if (!photoTypes.has(file.type) || !file.size) throw new Error('Choose a JPEG, PNG, or WebP image.');
    if (file.size > 15 * 1024 * 1024) throw new Error('Choose an image up to 15 MB.');

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error('This image could not be opened. Choose another file.');
    }
    const canvas = document.createElement('canvas');
    try {
      const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
      const photo = await new Promise(resolve => canvas.toBlob(resolve, type, 0.85));
      if (!photo || photo.size > 1536 * 1024) throw new Error('Choose a smaller image.');
      return photo;
    } finally {
      bitmap.close();
      canvas.width = 0;
    }
  }

  function readPhotoData(photo) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('The photo could not be read.'));
      reader.readAsDataURL(photo);
    });
  }

  async function encodePhoto(photo) {
    const url = await readPhotoData(photo);
    return { type: photo.type, data: url.slice(url.indexOf(',') + 1) };
  }

  async function previewPhotoStore(mode, operation) {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('barrak-photos', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('photos');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('The browser could not open photo storage.'));
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('photos', mode);
        const request = operation(transaction.objectStore('photos'));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(new Error('The browser could not access the saved photo.'));
      });
    } finally {
      database.close();
    }
  }

  async function savePreviewPhoto(requestId, photo) {
    await previewPhotoStore('readwrite', photos => photos.put(photo, requestId));
    return `photo:${requestId}`;
  }

  function hasPhoto(reference) {
    return photoRefPattern.test(reference) || Boolean(imageLink(reference));
  }

  async function photoSource(reference) {
    const match = photoRefPattern.exec(reference);
    if (!match) return imageLink(reference);
    if (bridge) return callGoogle('getItemPhoto', reference);

    const photo = await previewPhotoStore('readonly', photos => photos.get(match[1]));
    if (!photo) throw new Error('Photo unavailable.');
    return readPhotoData(photo);
  }

  async function lookupCustomer(value) {
    if (bridge) return callGoogle('lookupCustomer', value);
    const phone = BARRAK.requirePhone(value);
    const state = previewState();
    return { phone, profile: state.customers[phone] || null, balance: customerActivity(state, phone).balance };
  }

  async function completeCounterSale(request) {
    if (bridge) return callGoogle('completeCounterSale', request);
    return savePreviewOrder(request, 'counter', request.phone ? BARRAK.requirePhone(request.phone) : '');
  }

  async function placeCustomerOrder(request) {
    if (bridge) return callGoogle('placeCustomerOrder', liveSession()?.token || '', request);
    const phone = currentCustomer()?.phone;
    if (!phone) throw new Error('Sign in before placing an order.');
    return savePreviewOrder(request, 'customer', phone);
  }

  async function redeemPoints(request) {
    if (bridge) return callGoogle('redeemPoints', request);
    return savePreviewOrder(request, 'reward', BARRAK.requirePhone(request.phone));
  }

  function savePreviewOrder(request, kind, phone) {
    return updatePreview(state => {
      const customer = state.customers[phone];
      if (kind === 'customer' && !customer) throw new Error('Sign in again to continue.');
      if (state.deletedOrders[request.id]) throw new Error('This order has already been deleted.');
      const existing = state.orders.find(order => order.id === request.id);
      if (existing) {
        if ((existing.customerPhone || '') !== phone || existing.kind !== kind) throw new Error('This request has already been used.');
        return kind === 'reward' ? { ...existing, pointsRemaining: customerActivity(state, phone).balance } : existing;
      }

      const selections = kind === 'reward' ? [{ itemId: request.itemId, quantity: 1 }] : request.lines;
      const lines = BARRAK.orderLines(previewCatalog(state).items, selections);
      const order = { id: request.id, savedAt: new Date().toISOString(), status: kind === 'customer' ? 'Open' : 'Completed', kind, lines };
      if (kind === 'reward') {
        if (!Number.isSafeInteger(request.points) || request.points < 1) throw new Error('Enter a positive whole number of points.');
        if (customerActivity(state, phone).balance < request.points) throw new Error('The customer does not have enough available points.');
        order.pointsSpent = request.points;
      } else if (phone) {
        order.pointsEarned = BARRAK.earnedPoints(lines);
      }
      if (phone) {
        order.customerPhone = phone;
        order.customerName = customer ? `${customer.firstName} ${customer.lastName}`.trim() : '';
        if (!customer) state.customers[phone] = { phone, firstName: '', lastName: '' };
      }
      state.orders.unshift(order);
      return kind === 'reward' ? { ...order, pointsRemaining: customerActivity(state, phone).balance } : order;
    });
  }

  async function updateOrderStatus(orderId, status) {
    if (bridge) return callGoogle('updateOrderStatus', orderId, status);
    return updatePreview(state => {
      const order = state.orders.find(entry => entry.id === orderId);
      if (!order) throw new Error('This order could not be found.');
      if (order.status === status) return order;
      if (!BARRAK.orderActive(order) || (status !== 'Cancelled' && status !== BARRAK.nextStatus(order))) {
        throw new Error('This order changed. Refresh the order before updating it.');
      }
      order.status = status;
      return order;
    });
  }

  async function deleteOrder(orderId) {
    if (bridge) return callGoogle('deleteOrder', orderId);

    return updatePreview(state => {
      const index = state.orders.findIndex(order => order.id === orderId);
      if (index >= 0) {
        const [order] = state.orders.splice(index, 1);
        state.deletedOrders[orderId] = true;
        if (order.status === 'Completed' && order.customerPhone) {
          const phone = order.customerPhone;
          state.customerPointAdjustments[phone] = (state.customerPointAdjustments[phone] || 0) + orderPoints(order);
        }
      }
      return BARRAK.staffQueue(state.orders);
    });
  }

  function onPreviewChange(listener) {
    if (!bridge) window.addEventListener('storage', event => {
      if (event.storageArea === localStorage && (event.key === previewKey || event.key === null)) listener();
    });
  }

  function orderCode(order) {
    return `#${order.id.slice(0, 8).toUpperCase()}`;
  }

  function imageLink(value) {
    if (!value) return '';
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch {
      return '';
    }
  }

  window.barrakData = {
    source: bridge ? 'Google Sheets' : 'Workbook preview',
    live: Boolean(bridge),
    currentCustomer,
    signInCustomer,
    verifyCustomer,
    signOutCustomer,
    load,
    loadShop,
    loadActivity,
    listOrders,
    createItem,
    savePhoto,
    lookupCustomer,
    completeCounterSale,
    placeCustomerOrder,
    redeemPoints,
    updateOrderStatus,
    deleteOrder,
    onPreviewChange,
    orderCode,
    hasPhoto,
    photoSource
  };
})();
