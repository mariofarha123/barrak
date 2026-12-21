(() => {
  const bridge = window.google?.script?.run;
  const scriptUrl = document.currentScript?.src;
  const previewKey = 'barrak-admin-preview-v1';
  const sessionKey = 'barrak-customer-phone';
  const photoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const photoRefPattern = /^photo:([a-z\d_-]+)$/i;
  const maxQuantity = 99;
  const loyalty = {
    pointsPerItem: 10,
    rewards: [
      { itemId: '57', points: 30 },
      { itemId: '1', points: 40 },
      { itemId: '2', points: 60 }
    ]
  };
  let workbook;

  function callGoogle(method, ...args) {
    return new Promise((resolve, reject) => {
      bridge.withSuccessHandler(resolve).withFailureHandler(reject)[method](...args);
    });
  }

  function previewState() {
    return {
      images: {}, orders: [], createdItems: [], customers: {}, customerPointAdjustments: {},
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
    return { ...previewCatalog(state), orders: state.orders.slice(0, 100) };
  }

  function normalizePhone(value) {
    const digits = value.trim().normalize('NFKC')
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
    if (!/^[+\d\s().-]+$/.test(digits)) return '';
    const compact = digits.replace(/[\s().-]/g, '');
    let number = compact;
    if (compact.startsWith('00')) number = `+${compact.slice(2)}`;
    else if (compact.startsWith('961') && compact.length >= 10) number = `+${compact}`;
    else if (!compact.startsWith('+')) number = `+961${compact}`;

    if (number.startsWith('+961')) {
      const national = number.slice(4).replace(/^0/, '');
      return /^[1-9]\d{6,7}$/.test(national) ? `+961${national}` : '';
    }
    return /^\+[1-9]\d{6,14}$/.test(number) ? number : '';
  }

  function currentCustomer(state = previewState()) {
    const phone = sessionStorage.getItem(sessionKey);
    return state.customers[phone] || null;
  }

  async function signInCustomer(details) {
    const firstName = details.firstName.trim();
    const lastName = details.lastName.trim();
    const phone = normalizePhone(details.phone);
    if (!firstName || !lastName || firstName.length > 60 || lastName.length > 60) {
      throw new Error('Enter a first and last name, up to 60 characters each.');
    }
    if (!phone) throw new Error('Enter a Lebanese phone number or include the country code.');

    const profile = { firstName, lastName, phone };
    await updatePreview(state => { state.customers[phone] = profile; });
    sessionStorage.setItem(sessionKey, phone);
    return profile;
  }

  function signOutCustomer() {
    sessionStorage.removeItem(sessionKey);
  }

  function customerActivity(state, phone) {
    const orders = state.orders.filter(order => order.customerPhone === phone);
    let balance = state.customerPointAdjustments[phone] || 0;
    let pending = 0;
    for (const order of orders) {
      if (order.status === 'Completed' || (order.status === 'Open' && order.kind === 'reward')) {
        balance += orderPoints(order);
      } else if (order.status === 'Open') {
        pending += order.pointsEarned;
      }
    }
    return { balance, pending, orders };
  }

  function orderPoints(order) {
    if (order.kind === 'reward') return -order.pointsSpent;
    return order.pointsEarned ?? 0;
  }

  async function loadShop() {
    await loadWorkbook();
    const state = previewState();
    const customer = currentCustomer(state);
    if (!customer) throw new Error('Sign in to see your menu and points.');
    return { ...previewCatalog(state), ...customerActivity(state, customer.phone) };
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

  async function saveOrder(request) {
    if (bridge) return callGoogle('saveOrder', request);
    return savePreviewOrder(request);
  }

  async function placeCustomerOrder(request) {
    return savePreviewOrder(request, 'customer');
  }

  async function redeemReward(request) {
    return savePreviewOrder(request, 'reward');
  }

  function savePreviewOrder(request, kind) {
    const phone = kind ? currentCustomer()?.phone : undefined;
    if (kind && !phone) throw new Error('Sign in before placing an order or claiming a reward.');
    return updatePreview(state => {
      const customer = phone ? state.customers[phone] : null;
      if (kind && !customer) throw new Error('Sign in again to continue.');
      const existing = state.orders.find(order => order.id === request.id);
      if (existing) {
        if (existing.customerPhone !== phone || existing.kind !== kind) throw new Error('This request has already been used.');
        return existing;
      }

      const items = new Map(previewCatalog(state).items.map(item => [item.id, item]));
      let selections = request.lines;
      let pointsSpent = 0;
      if (kind === 'reward') {
        const reward = loyalty.rewards.find(entry => entry.itemId === request.itemId);
        if (!reward || !items.has(reward.itemId)) throw new Error('This reward is currently unavailable.');
        if (customerActivity(state, phone).balance < reward.points) throw new Error('You need more available points to claim this reward.');
        selections = [{ itemId: reward.itemId, quantity: 1 }];
        pointsSpent = reward.points;
      }
      if (!selections?.length) throw new Error('Add an item before sending your order.');
      const usedIds = new Set();
      const lines = selections.map(({ itemId, quantity }) => {
        const item = items.get(itemId);
        if (!item) throw new Error('An item is currently unavailable.');
        if (usedIds.has(itemId) || !Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) {
          throw new Error(`Each item needs a quantity between 1 and ${maxQuantity}.`);
        }
        usedIds.add(itemId);
        return { itemId, quantity, name: item.name };
      });
      const order = {
        id: request.id,
        savedAt: new Date().toISOString(),
        status: 'Open',
        lines
      };
      if (customer) {
        order.kind = kind;
        order.customerPhone = phone;
        order.customerName = `${customer.firstName} ${customer.lastName}`;
      }
      if (kind === 'customer') order.pointsEarned = lines.reduce((total, line) => total + line.quantity, 0) * loyalty.pointsPerItem;
      if (kind === 'reward') order.pointsSpent = pointsSpent;
      state.orders.unshift(order);
      return order;
    });
  }

  async function completeOrder(orderId) {
    if (bridge) return callGoogle('completeOrder', orderId);
    return setPreviewOrderStatus(orderId, 'Completed');
  }

  async function cancelOrder(orderId) {
    if (bridge) return callGoogle('cancelOrder', orderId);
    return setPreviewOrderStatus(orderId, 'Cancelled');
  }

  function setPreviewOrderStatus(orderId, status) {
    return updatePreview(state => {
      const order = state.orders.find(entry => entry.id === orderId);
      if (!order) throw new Error('This order could not be found.');
      if (order.status !== status && order.status !== 'Open') throw new Error(`This order is already ${order.status.toLowerCase()}.`);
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
        if (order.status === 'Completed' && order.customerPhone) {
          const phone = order.customerPhone;
          state.customerPointAdjustments[phone] = (state.customerPointAdjustments[phone] || 0) + orderPoints(order);
        }
      }
      return state.orders.slice(0, 100);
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
    loyalty,
    maxQuantity,
    currentCustomer,
    signInCustomer,
    signOutCustomer,
    load,
    loadShop,
    createItem,
    savePhoto,
    saveOrder,
    placeCustomerOrder,
    redeemReward,
    completeOrder,
    cancelOrder,
    deleteOrder,
    onPreviewChange,
    orderCode,
    hasPhoto,
    photoSource
  };
})();
