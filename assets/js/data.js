(() => {
  const gateway = document.body.dataset.barrakApi;
  const { api = '', site = '' } = window.barrakConfig || {};
  // The browser talks to the shop's Apps Script web app directly unless a website server is in between.
  const direct = !gateway && /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(api) ? api : '';
  const website = gateway || direct;
  const bridge = website || window.google?.script?.run;
  const scriptUrl = document.currentScript?.src;
  const previewKey = 'barrak-admin-preview-v1';
  const sessionKey = 'barrak-customer-phone';
  const previewSessionKey = 'barrak-preview-sign-in';
  const liveSessionKey = 'barrak-customer-session';
  const staffSessionKey = 'barrak-staff-session';
  // The last content seen on this device. It shows at once while the latest version loads, and goes at sign-out.
  const shopCopyKey = 'barrak-shop-copy';
  const staffCopyKey = 'barrak-staff-copy';
  const backgroundMethods = new Set(['prepare', 'getCustomerActivity', 'getStaffOrders', 'getVisitDashboard', 'getWheelDashboard',
    'getItemPhoto', 'getCustomerItemPhoto', 'getDashboard', 'getCustomerDashboard']);
  const retryable = /^(?:get|prepare|lookup|staffSession)/;
  const sessionStore = direct ? localStorage : sessionStorage;
  const photoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const photoRefPattern = /^photo:([a-z\d_-]+)$/i;
  const pickupHour = new Intl.DateTimeFormat('en-GB', { timeZone: BARRAK.pickupTimeZone, hour: 'numeric', hourCycle: 'h23' });
  let workbook;
  let gatewaySession;
  let freshShop;
  let activeRequests = 0;

  function savedCopy(key) {
    try {
      return direct ? JSON.parse(localStorage.getItem(key)) : null;
    } catch {
      return null;
    }
  }

  function saveCopy(key, copy) {
    if (!direct) return;
    try {
      localStorage.setItem(key, JSON.stringify(copy));
    } catch {
      localStorage.removeItem(key);
    }
  }

  // A thin line at the top of the page while something the person asked for is on its way.
  function showProgress(change) {
    activeRequests += change;
    let line = document.getElementById('request-progress');
    if (!line) {
      line = document.createElement('div');
      line.id = 'request-progress';
      line.setAttribute('aria-hidden', 'true');
      document.body.append(line);
    }
    line.classList.toggle('is-active', activeRequests > 0);
  }

  function callGoogle(method, ...args) {
    if (website) return websiteRequest(method, ...args);
    return new Promise((resolve, reject) => {
      bridge.withSuccessHandler(resolve).withFailureHandler(reject)[method](...args);
    });
  }

  async function directRequest(method, args) {
    // A plain text body keeps this a simple request, which Apps Script can answer across origins.
    const send = async () => (await fetch(direct, {
      method: 'POST', credentials: 'omit', signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ method, args, session: localStorage.getItem(staffSessionKey) || undefined })
    })).json();
    const visible = !backgroundMethods.has(method);
    let body;
    if (visible) showProgress(1);
    try {
      try {
        body = await send();
      } catch (error) {
        // Google sometimes drops a request. Reading again is safe; anything that saves is left to the person.
        if (!retryable.test(method)) throw error;
        await new Promise(resolve => window.setTimeout(resolve, 800));
        body = await send();
      }
    } catch {
      throw new Error('The shop connection is unavailable. Check your internet and try again.');
    } finally {
      if (visible) showProgress(-1);
    }
    if (body.error === 'Sign in as staff to continue.') {
      forgetStaff();
      window.dispatchEvent(new Event('barrak-staff-expired'));
    }
    if (body.error) throw new Error(body.error);
    return body.result;
  }

  async function staffSignIn(method, ...args) {
    const { dashboard, ...session } = await websiteRequest(method, ...args);
    if (direct) {
      localStorage.setItem(staffSessionKey, session.token);
      if (dashboard) saveCopy(staffCopyKey, dashboard);
    }
    return session;
  }

  function forgetStaff() {
    localStorage.removeItem(staffSessionKey);
    localStorage.removeItem(staffCopyKey);
  }

  async function staffSession() {
    if (direct && !localStorage.getItem(staffSessionKey)) return { signedIn: false, mustChangePassword: false };
    // The dashboard was opened with this sign-in before. An expired one is caught by the first request.
    if (savedCopy(staffCopyKey)) return { signedIn: true, mustChangePassword: false };
    return websiteRequest('staffSession');
  }

  async function signOutStaff() {
    if (direct) forgetStaff();
    else await websiteRequest('signOutStaff');
  }

  async function websiteRequest(method, ...args) {
    if (direct) return directRequest(method, args);
    const response = await fetch(gateway, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, args })
    });
    const { result, error } = await response.json();
    if (response.status === 401) {
      window.dispatchEvent(new Event('barrak-staff-expired'));
    }
    if (error || !response.ok) throw new Error(error || 'The website connection is unavailable.');
    return result;
  }

  function previewState() {
    return {
      images: {}, orders: [], redemptions: [], createdItems: [], customers: {}, customerPointAdjustments: {}, deletedOrders: {},
      prices: {}, catalogEdits: {}, catalogCategories: {},
      exchangeRate: null, pickupOrdersPaused: false,
      visitProgram: null, visitEvents: [], wheel: null, wheelSpins: [],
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

  function previewCatalog(state, staff = false) {
    const categories = [...workbook.categories, { id: 'custom-cakes', name: 'Custom' }]
      .map(category => ({ ...category, ...state.catalogCategories[category.id] }));
    const originalIds = new Set(categories.map(category => category.id));
    categories.push(...Object.values(state.catalogCategories).filter(category => !originalIds.has(category.id)));
    for (const category of categories) category.staffOnly = Boolean(category.staffOnly && !BARRAK.customCategory(category.name));
    const visible = categories.filter(category => !category.deleted && (staff || !category.staffOnly));
    const byId = new Map(visible.map(category => [category.id, category]));
    const categoryOrder = new Map(categories.map(({ id }, index) => [id, index]));
    const items = [...workbook.items, ...state.createdItems.map(entry => entry.item)]
      .map(item => ({ ...item, ...state.catalogEdits[item.id], ...state.prices[item.id], imageUrl: state.images[item.id] ?? item.imageUrl }))
      .filter(item => !item.deleted && byId.has(item.categoryId) && (staff || !item.hidden))
      .map(({ notes, ...item }) => ({ ...item, categoryName: byId.get(item.categoryId).name, ...(staff ? { notes: notes || '' }
        : BARRAK.customCategory(byId.get(item.categoryId).name) ? { madeToOrder: true } : {}) }))
      .sort((a, b) => categoryOrder.get(a.categoryId) - categoryOrder.get(b.categoryId));
    return { categories: visible, items, exchangeRate: state.exchangeRate };
  }

  async function loadWorkbook() {
    if (!workbook) {
      const response = await fetch(new URL('../../data/catalog.json', scriptUrl));
      if (!response.ok) throw new Error('The workbook snapshot could not be loaded.');
      workbook = await response.json();
    }
  }

  async function load() {
    if (bridge) {
      const dashboard = await callGoogle('getDashboard');
      saveCopy(staffCopyKey, dashboard);
      return dashboard;
    }

    await loadWorkbook();
    const state = previewState();
    return { ...previewCatalog(state, true), orders: BARRAK.staffQueue(state.orders), pickupOrdering: previewPickupOrdering(state) };
  }

  function liveSession() {
    return gatewaySession || JSON.parse(sessionStore.getItem(liveSessionKey));
  }

  function customerSessionId() {
    return liveSession()?.id || liveSession()?.token || '';
  }

  async function resumeCustomer() {
    if (gateway) gatewaySession = await websiteRequest('getCustomerSession');
    if (!bridge && !sessionStorage.getItem(sessionKey)) {
      const phone = localStorage.getItem(previewSessionKey);
      if (phone && previewState().customers[phone]) sessionStorage.setItem(sessionKey, phone);
    }
    return currentCustomer();
  }

  function currentCustomer(state) {
    if (bridge) return liveSession()?.profile || null;
    const phone = sessionStorage.getItem(sessionKey);
    return (state || previewState()).customers[phone] || null;
  }

  async function signInCustomer(details) {
    if (website) return storeCustomerSession(await websiteRequest('signInCustomer', details));
    if (bridge) throw new Error('Sign in on the Barrak website.');
    const phone = BARRAK.requirePhone(details.phone);
    const existing = previewAccount(previewState(), phone);
    if (existing) return startPreviewSession(existing);
    return { registration: true };
  }

  function startPreviewSession(profile) {
    sessionStorage.setItem(sessionKey, profile.phone);
    localStorage.setItem(previewSessionKey, profile.phone);
    return profile;
  }

  async function registerPreview(phone, details) {
    const names = BARRAK.customerNames(details);
    const profile = await updatePreview(state => {
      const existing = previewAccount(state, phone);
      if (existing) return existing;
      const account = { phone, ...names };
      state.customers[phone] = account;
      return account;
    });
    return startPreviewSession(profile);
  }

  async function activateCustomerAccount(details) {
    if (website) return storeCustomerSession(await websiteRequest('activateCustomerAccount', details));
    if (bridge) throw new Error('Sign in on the Barrak website.');
    return registerPreview(BARRAK.requirePhone(details.phone), details);
  }

  function storeCustomerSession(session) {
    if (gateway) {
      gatewaySession = session;
      sessionStorage.removeItem(liveSessionKey);
    } else {
      const { shop, ...saved } = session;
      sessionStore.setItem(liveSessionKey, JSON.stringify(saved));
      if (shop) {
        freshShop = shop;
        saveCopy(shopCopyKey, { phone: session.profile.phone, shop });
      }
    }
    return session.profile;
  }

  function signOutCustomer() {
    if (bridge) {
      const token = customerSessionId();
      gatewaySession = undefined;
      sessionStore.removeItem(liveSessionKey);
      freshShop = undefined;
      localStorage.removeItem(shopCopyKey);
      if (token && !direct) callGoogle('endCustomerSession', token).catch(() => {});
      return;
    }
    if (localStorage.getItem(previewSessionKey) === sessionStorage.getItem(sessionKey)) localStorage.removeItem(previewSessionKey);
    sessionStorage.removeItem(sessionKey);
  }

  // Preview accounts come from sign-in, which always saves a name. Older previews could
  // hold phone-only entries from counter sales; those are not accounts.
  function previewAccount(state, phone) {
    const customer = state.customers[phone];
    return customer?.firstName ? customer : null;
  }

  function customerActivity(state, phone, staff = false) {
    const orders = state.orders.filter(order => order.customerPhone === phone);
    const redemptions = state.redemptions.filter(receipt => receipt.customerPhone === phone);
    const points = previewCustomerPoints(orders, redemptions, state.customerPointAdjustments[phone]);
    const visits = BARRAK.visitProgress(state.visitEvents.filter(event => event.phone === phone), state.visitProgram);
    const wheel = BARRAK.customerWheel(previewWheel(state), state.wheelSpins, phone);
    return { ...points, orders: staff ? orders : orders.map(BARRAK.customerOrder), redemptions: redemptions.slice(0, 20), visits, wheel };
  }

  function previewCustomerPoints(orders, redemptions, adjustment = 0) {
    let balance = adjustment - redemptions.reduce((total, receipt) => total + receipt.pointsSpent, 0);
    let pending = 0;
    for (const order of orders) {
      if (order.status === 'Completed' || (order.status === 'Open' && order.kind === 'reward')) {
        balance += orderPoints(order);
      } else if (BARRAK.orderActive(order)) {
        pending += order.pointsEarned ?? 0;
      }
    }
    return { balance, pending };
  }

  function orderPoints(order) {
    if (order.kind === 'reward') return -order.pointsSpent;
    return order.pointsEarned ?? 0;
  }

  function savedShop() {
    const copy = savedCopy(shopCopyKey);
    return copy && copy.phone === currentCustomer()?.phone ? copy.shop : null;
  }

  async function loadShop() {
    // Signing in already brought the menu, points and wheel with it.
    if (freshShop) {
      const shop = freshShop;
      freshShop = undefined;
      return shop;
    }
    if (bridge) {
      const session = customerSessionId();
      const shop = await callGoogle('getCustomerDashboard', session);
      if (session === customerSessionId()) saveCopy(shopCopyKey, { phone: currentCustomer().phone, shop });
      return shop;
    }
    await loadWorkbook();
    const state = previewState();
    const customer = currentCustomer(state);
    if (!customer) throw new Error('Sign in to see your menu and points.');
    return { ...previewCatalog(state), ...customerActivity(state, customer.phone), pickupOrdering: previewPickupOrdering(state) };
  }

  async function loadActivity() {
    if (bridge) return callGoogle('getCustomerActivity', customerSessionId());
    const state = previewState();
    const customer = currentCustomer(state);
    if (!customer) throw new Error('Sign in to continue.');
    return { ...customerActivity(state, customer.phone), exchangeRate: state.exchangeRate, pickupOrdering: previewPickupOrdering(state) };
  }

  async function loadStaffActivity() {
    if (bridge) {
      const result = await callGoogle('getStaffOrders', true);
      return Array.isArray(result) ? { orders: result } : result;
    }
    const state = previewState();
    return { orders: BARRAK.staffQueue(state.orders), exchangeRate: state.exchangeRate, pickupOrdering: previewPickupOrdering(state) };
  }

  function pickupClosure(paused, time = Date.now()) {
    return BARRAK.pickupClosure(paused, Number(pickupHour.format(time)));
  }

  function previewPickupOrdering(state) {
    return { paused: state.pickupOrdersPaused === true, checkedAt: Date.now() };
  }

  async function savePickupOrdering(paused) {
    if (bridge) return callGoogle('savePickupOrdering', paused);
    if (typeof paused !== 'boolean') throw new Error('Choose whether to pause or resume online orders.');
    return updatePreview(state => {
      state.pickupOrdersPaused = paused;
      return previewPickupOrdering(state);
    });
  }

  async function saveExchangeRate(rate, expected) {
    if (bridge) return callGoogle('saveExchangeRate', rate, expected);
    return updatePreview(state => {
      BARRAK.validateExchangeRateChange(rate, state.exchangeRate, expected);
      state.exchangeRate = rate;
      return rate;
    });
  }

  async function loadVisitDashboard(includeAccountActivity = false) {
    if (bridge) return callGoogle('getVisitDashboard', includeAccountActivity);
    const { customers, visitProgram, visitEvents, orders, redemptions, customerPointAdjustments } = previewState();
    const accounts = Object.values(customers).filter(customer => customer.firstName);
    const profiles = BARRAK.visitCustomers(accounts, visitEvents, visitProgram);
    if (includeAccountActivity) {
      const activity = new Map(accounts.map(({ phone }) => [phone, { orders: [], redemptions: [] }]));
      for (const order of orders) activity.get(order.customerPhone)?.orders.push(order);
      for (const receipt of redemptions) activity.get(receipt.customerPhone)?.redemptions.push(receipt);
      for (const profile of profiles) {
        const account = activity.get(profile.phone);
        if (!account) continue;
        Object.assign(profile, previewCustomerPoints(account.orders, account.redemptions, customerPointAdjustments[profile.phone]),
          { orderCount: account.orders.length });
      }
    }
    return { program: visitProgram, customers: profiles };
  }

  async function saveVisitProgram(request) {
    if (bridge) return callGoogle('saveVisitProgram', request);
    const details = BARRAK.visitProgram(request, { saving: true });
    return updatePreview(state => {
      state.visitProgram = { ...state.visitProgram, code: state.visitProgram?.code || crypto.randomUUID(), ...details };
      return state.visitProgram;
    });
  }

  async function saveVisitQr(file, validate) {
    const id = crypto.randomUUID();
    const photo = await preparePhoto(file, { qr: true });
    await validate(photo);
    if (bridge) return callGoogle('saveVisitQr', id, await encodePhoto(photo));
    const qrImage = await savePreviewPhoto(id, photo);
    return updatePreview(state => {
      if (!state.visitProgram) throw new Error('Save a visit reward before uploading a QR.');
      state.visitProgram.qrImage = qrImage;
      return state.visitProgram;
    });
  }

  async function loadCustomerVisits() {
    if (bridge) return callGoogle('getCustomerVisits', customerSessionId());
    const state = previewState();
    const phone = currentCustomer(state)?.phone;
    if (!phone) throw new Error('Sign in to see your visits.');
    return BARRAK.visitProgress(state.visitEvents.filter(event => event.phone === phone), state.visitProgram);
  }

  async function recordCustomerVisit(code) {
    if (bridge) return callGoogle('recordCustomerVisit', customerSessionId(), code);
    return updatePreview(state => {
      const phone = currentCustomer(state)?.phone;
      if (!phone) throw new Error('Sign in to record your visit.');
      const program = state.visitProgram;
      if (!program || program.code !== code) throw new Error('This shop QR code is unavailable. Ask the cashier for the current code.');
      const now = new Date();
      const parts = new Intl.DateTimeFormat('en', {
        timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(now);
      const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
      const day = `${date.year}-${date.month}-${date.day}`;
      const id = `visit:${phone}:${day}`;
      const recorded = !state.visitEvents.some(event => event.id === id);
      if (recorded) state.visitEvents.push({ id, phone, type: 'visit', day, recordedAt: now.toISOString() });
      return { ...BARRAK.visitProgress(state.visitEvents.filter(event => event.phone === phone), program), recorded };
    });
  }

  async function redeemVisitGift(request) {
    if (bridge) return callGoogle('redeemVisitGift', request);
    return updatePreview(state => {
      const gift = BARRAK.visitGift(state.visitEvents, state.visitProgram, request);
      if (!state.visitEvents.some(event => event.id === gift.id)) state.visitEvents.push(gift);
      return gift;
    });
  }

  // Spin the wheel. In the browser preview the wheel lives in this browser only.
  function previewWheel(state) {
    return state.wheel && { ...state.wheel, active: state.wheel.active && state.wheel.slices.length >= 2 };
  }

  function randomHex() {
    return crypto.randomUUID().replaceAll('-', '');
  }

  async function loadCustomerWheel() {
    if (bridge) return callGoogle('getCustomerWheel', customerSessionId());
    const state = previewState();
    const phone = currentCustomer(state)?.phone;
    if (!phone) throw new Error('Sign in to spin the wheel.');
    return BARRAK.customerWheel(previewWheel(state), state.wheelSpins, phone);
  }

  async function spinWheel(requestId) {
    if (bridge) return callGoogle('spinWheel', customerSessionId(), requestId);
    return updatePreview(state => {
      const customer = currentCustomer(state);
      if (!customer?.phone) throw new Error('Sign in to spin the wheel.');
      const wheel = previewWheel(state);
      const name = `${customer.firstName} ${customer.lastName}`.trim();
      const result = BARRAK.spinWheel(wheel, state.wheelSpins, { id: requestId, phone: customer.phone, name }, { newHex: randomHex });
      if (!state.wheelSpins.some(spin => spin.id === result.spin.id)) state.wheelSpins.push(result.spin);
      return {
        alreadySpun: result.alreadySpun,
        spin: BARRAK.customerSpin(result.spin),
        wheel: BARRAK.customerWheel(wheel, state.wheelSpins, customer.phone)
      };
    });
  }

  async function loadWheelDashboard() {
    if (bridge) return callGoogle('getWheelDashboard');
    const state = previewState();
    return BARRAK.wheelDashboard(previewWheel(state), state.wheelSpins);
  }

  async function saveWheel(request) {
    if (bridge) return callGoogle('saveWheel', request);
    return updatePreview(state => {
      state.wheel = BARRAK.saveWheel(state.wheel, request, () => crypto.randomUUID());
      return BARRAK.wheelDashboard(previewWheel(state), state.wheelSpins).wheel;
    });
  }

  async function startWheelRound(expectedRound) {
    if (bridge) return callGoogle('startWheelRound', expectedRound);
    return updatePreview(state => {
      state.wheel = BARRAK.newWheelRound(state.wheel, expectedRound, () => crypto.randomUUID());
      return BARRAK.wheelDashboard(previewWheel(state), state.wheelSpins).wheel;
    });
  }

  async function redeemWheelPrize(request) {
    if (bridge) return callGoogle('redeemWheelPrize', request);
    return updatePreview(state => {
      const redeemed = BARRAK.redeemWheelPrize(state.wheelSpins, request);
      state.wheelSpins = state.wheelSpins.map(spin => spin.id === redeemed.id ? redeemed : spin);
      return { ...redeemed, status: 'Redeemed' };
    });
  }

  async function createItem(request, file) {
    const photo = file ? await preparePhoto(file) : null;
    if (bridge) return callGoogle('createItem', { ...request, photo: photo ? await encodePhoto(photo) : null });

    const price = BARRAK.catalogPrice(request.price);
    const hidden = BARRAK.catalogHidden(request.hidden);
    const imageUrl = photo ? await savePreviewPhoto(request.requestId, photo) : '';

    return updatePreview(state => {
      const existing = state.createdItems.find(entry => entry.requestId === request.requestId);
      if (existing) {
        if (state.catalogEdits[existing.item.id]?.deleted) throw new Error('This item was deleted. Open Add item to start again.');
        return { ...previewCatalog(state, true), itemId: existing.item.id };
      }

      const { items, categories } = previewCatalog(state, true);
      const category = categories.find(entry => entry.id === request.categoryId);
      if (!category) throw new Error('Choose a category from the catalog.');
      const highestId = [...workbook.items, ...state.createdItems.map(entry => entry.item)]
        .reduce((highest, item) => Math.max(highest, Number(item.id) || 0), 0);
      const name = BARRAK.catalogName(request.name);
      const item = {
        id: String(highestId + 1),
        name,
        secondName: name,
        categoryId: category.id,
        categoryName: category.name,
        currency: 'USD',
        price,
        lbpPerUsd: BARRAK.catalogRate(items),
        hidden,
        notes: BARRAK.catalogNotes(request.notes),
        imageUrl
      };
      state.createdItems.push({ requestId: request.requestId, item });
      return { ...previewCatalog(state, true), itemId: item.id };
    });
  }

  async function savePhoto(itemId, requestId, file) {
    const photo = file ? await preparePhoto(file) : null;
    if (bridge) return callGoogle('saveItemPhoto', itemId, requestId, photo ? await encodePhoto(photo) : null);

    const imageUrl = photo ? await savePreviewPhoto(requestId, photo) : '';
    return updatePreview(state => {
      if (!previewCatalog(state, true).items.some(item => item.id === itemId)) throw new Error('This item could not be found.');
      state.images[itemId] = imageUrl;
      return imageUrl;
    });
  }

  async function saveItemPrice(itemId, value, expected) {
    if (bridge) return callGoogle('saveItemPrice', itemId, value, expected);
    await loadWorkbook();
    return updatePreview(state => {
      const item = previewCatalog(state, true).items.find(entry => entry.id === itemId);
      if (!item) throw new Error('This item could not be found.');
      const current = BARRAK.hasPrice(item) ? item.price : null;
      const price = BARRAK.editCatalogPrice(value, current, expected);
      const update = { price, currency: 'USD' };
      state.prices = { ...state.prices, [itemId]: update };
      return update;
    });
  }

  async function saveCatalogItem(itemId, request, file) {
    const photoChanged = request.photoRequestId !== undefined;
    const photo = photoChanged && file ? await preparePhoto(file) : null;
    if (bridge) {
      return callGoogle('saveCatalogItem', itemId, { ...request, ...(photoChanged ? { photo: photo ? await encodePhoto(photo) : null } : {}) });
    }
    await loadWorkbook();
    const imageUrl = photo ? await savePreviewPhoto(request.photoRequestId, photo) : '';
    return updatePreview(state => {
      const { items, categories } = previewCatalog(state, true);
      const item = items.find(entry => entry.id === itemId);
      if (!item) throw new Error('This item could not be found.');
      const changes = BARRAK.catalogChanges(request, item);
      if ('categoryId' in changes) {
        const category = categories.find(entry => entry.id === changes.categoryId);
        if (!category) throw new Error('Choose an available category.');
        changes.categoryName = category.name;
      }
      if ('price' in changes) state.prices[itemId] = { price: changes.price, currency: changes.currency };
      if (photoChanged) state.images[itemId] = changes.imageUrl = imageUrl;
      state.catalogEdits[itemId] = { ...state.catalogEdits[itemId], ...changes };
      return changes;
    });
  }

  async function deleteCatalogItem(itemId) {
    if (bridge) return callGoogle('deleteCatalogItem', itemId);
    await loadWorkbook();
    return updatePreview(state => {
      if (!state.catalogEdits[itemId]?.deleted && !previewCatalog(state, true).items.some(item => item.id === itemId)) {
        throw new Error('This item could not be found.');
      }
      state.catalogEdits[itemId] = { ...state.catalogEdits[itemId], deleted: true };
      return { id: itemId, deleted: true };
    });
  }

  async function saveCatalogCategory(request) {
    if (bridge) return callGoogle('saveCatalogCategory', request);
    await loadWorkbook();
    return updatePreview(state => {
      const { categories } = previewCatalog(state, true);
      const name = BARRAK.catalogName(request.name);
      if (typeof request.staffOnly !== 'boolean') throw new Error('Choose who can see the category.');
      const category = categories.find(entry => entry.id === request.id);
      if (request.id && !category) throw new Error('This category could not be found.');
      const requestId = category ? '' : BARRAK.requireRecordId(request.requestId);
      if (requestId && Object.values(state.catalogCategories).some(entry => entry.requestId === requestId)) return previewCatalog(state, true);
      if (categories.some(entry => entry !== category && entry.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('A category with this name already exists.');
      }
      if (category && ((request.expectedName !== category.name && name !== category.name) ||
          (request.expectedStaffOnly !== Boolean(category.staffOnly) && request.staffOnly !== Boolean(category.staffOnly)))) {
        throw new Error('This category changed. Reopen it before trying again.');
      }
      const id = category?.id || requestId;
      state.catalogCategories[id] = { ...state.catalogCategories[id], id, name, staffOnly: request.staffOnly,
        ...(requestId ? { requestId } : {}) };
      return previewCatalog(state, true);
    });
  }

  async function deleteCatalogCategory(id, replacementId) {
    if (bridge) return callGoogle('deleteCatalogCategory', id, replacementId);
    await loadWorkbook();
    return updatePreview(state => {
      const { categories, items } = previewCatalog(state, true);
      if (state.catalogCategories[id]?.deleted) return previewCatalog(state, true);
      const category = categories.find(entry => entry.id === id);
      if (!category) throw new Error('This category could not be found.');
      const replacement = categories.find(entry => entry.id === replacementId && entry.id !== id);
      const assigned = items.filter(item => item.categoryId === id);
      if (assigned.length && !replacement) throw new Error('Choose a category to move the items to before deleting.');
      for (const item of assigned) {
        state.catalogEdits[item.id] = { ...state.catalogEdits[item.id], categoryId: replacement.id,
          hidden: Boolean(item.hidden || (category.staffOnly && !replacement.staffOnly)) };
      }
      state.catalogCategories[id] = { ...state.catalogCategories[id], id, deleted: true };
      return previewCatalog(state, true);
    });
  }

  async function preparePhoto(file, { qr = false, thumbnail = false } = {}) {
    if ((!photoTypes.has(file.type) && !(qr && file.type === 'image/gif')) || !file.size) {
      throw new Error(qr ? 'Choose a PNG, JPEG, WebP, or GIF image.' : 'Choose a JPEG, PNG, or WebP image.');
    }
    if (file.size > 15 * 1024 * 1024) throw new Error('Choose an image up to 15 MB.');

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error('This image could not be opened. Choose another file.');
    }
    const canvas = document.createElement('canvas');
    try {
      // Twenty compact photos fit within the counter-sale request limit.
      const sizes = thumbnail ? [480, 320, 240] : [1200];
      const byteLimit = (thumbnail ? 80 : 1536) * 1024;
      const type = qr ? 'image/png' : thumbnail || file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
      for (const size of sizes) {
        const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const drawing = canvas.getContext('2d');
        if (thumbnail) {
          drawing.fillStyle = '#fff';
          drawing.fillRect(0, 0, canvas.width, canvas.height);
        }
        drawing.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const photo = await new Promise(resolve => canvas.toBlob(resolve, type, thumbnail ? 0.75 : 0.85));
        if (photo?.size && photo.size <= byteLimit) return photo;
      }
      throw new Error('Choose a smaller image.');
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

  // A saved photo never changes under the same reference, so each device downloads it once.
  async function keptPhoto(id, download) {
    const store = await window.caches?.open('barrak-photos').catch(() => null);
    const address = new URL(`/photo/${id}`, location.origin).href;
    const kept = await store?.match(address).catch(() => null);
    if (kept) return kept.text();
    const source = await download();
    await store?.put(address, new Response(source)).catch(() => {});
    return source;
  }

  async function photoSource(reference, customer = false) {
    const match = photoRefPattern.exec(reference);
    if (!match) return imageLink(reference);
    if (bridge) return keptPhoto(match[1], () => customer
      ? callGoogle('getCustomerItemPhoto', customerSessionId(), reference)
      : callGoogle('getItemPhoto', reference));

    const photo = await previewPhotoStore('readonly', photos => photos.get(match[1]));
    if (!photo) throw new Error('Photo unavailable.');
    return readPhotoData(photo);
  }

  async function lookupCustomer(value) {
    if (bridge) return callGoogle('lookupCustomer', value);
    const phone = BARRAK.requirePhone(value);
    const state = previewState();
    return { phone, profile: previewAccount(state, phone), ...customerActivity(state, phone, true) };
  }

  async function completeCounterSale(request) {
    const phone = request?.phone ? BARRAK.requirePhone(request.phone) : '';
    const lines = request.lines;
    const hasPhotos = Array.isArray(lines) && lines.some(line => line?.custom && line.photo);
    if (!hasPhotos) {
      if (bridge) return callGoogle('completeCounterSale', { ...request, phone });
      return savePreviewOrder(request, 'counter', phone);
    }
    if (bridge) {
      const uploads = await Promise.all(lines.map(async line => line?.custom && line.photo
        ? { ...line, photo: await encodePhoto(line.photo) } : line));
      return callGoogle('completeCounterSale', { ...request, phone, lines: uploads });
    }
    const photos = new Map();
    if (!previewState().orders.some(order => order.id === request.id)) {
      for (const line of lines) {
        if (line?.custom && line.photo) {
          const photoId = `sale-${BARRAK.requireRecordId(request.id)}-${BARRAK.customItem(line).itemId}`;
          photos.set(line.itemId, await savePreviewPhoto(photoId, line.photo));
        }
      }
    }
    return savePreviewOrder(request, 'counter', phone, photos);
  }

  async function creditCounterSale(orderId, value) {
    const phone = BARRAK.requirePhone(value);
    if (bridge) return callGoogle('creditCounterSale', orderId, phone);
    return updatePreview(state => {
      const index = state.orders.findIndex(order => order.id === orderId);
      const order = state.orders[index];
      const linked = BARRAK.linkCounterSale(order, phone);
      if (linked === order) return order;
      const customer = previewAccount(state, phone);
      if (!customer) throw new Error(BARRAK.noAccountMessage);
      linked.customerName = `${customer.firstName} ${customer.lastName}`.trim();
      state.orders[index] = linked;
      return linked;
    });
  }

  async function placeCustomerOrder(request) {
    if (bridge) return callGoogle('placeCustomerOrder', customerSessionId(), request);
    const phone = currentCustomer()?.phone;
    if (!phone) throw new Error('Sign in before placing an order.');
    return savePreviewOrder(request, 'customer', phone);
  }

  async function redeemPoints(request) {
    const id = BARRAK.requireRecordId(request?.id);
    const phone = BARRAK.requirePhone(request?.phone);
    const points = BARRAK.requirePointsAmount(request?.points);
    if (bridge) return callGoogle('redeemPoints', { id, phone, points });
    return updatePreview(state => {
      const balance = customerActivity(state, phone).balance;
      const legacy = state.orders.find(order => order.id === id);
      const existing = state.redemptions.find(receipt => receipt.id === id) || (legacy?.kind === 'reward' ? legacy : null);
      if (existing) {
        if (existing.customerPhone !== phone || existing.pointsSpent !== points) throw new Error('This request has already been used.');
        if (existing.status === 'Cancelled') throw new Error('This redemption was already refunded.');
        const { savedAt } = existing;
        return { id, customerPhone: phone, pointsSpent: points, savedAt, pointsRemaining: balance };
      }
      if (legacy || state.deletedOrders[id]) throw new Error('This request has already been used.');
      if (!previewAccount(state, phone)) throw new Error(BARRAK.noAccountMessage);
      if (points > balance) throw new Error('The customer does not have enough available points.');
      const receipt = { id, customerPhone: phone, pointsSpent: points, savedAt: new Date().toISOString() };
      state.redemptions.unshift(receipt);
      return { ...receipt, pointsRemaining: balance - points };
    });
  }

  function savePreviewOrder(request, kind, phone, photos = new Map()) {
    return updatePreview(state => {
      const customer = phone ? previewAccount(state, phone) : null;
      if (kind === 'customer' && !customer) throw new Error('Sign in again to continue.');
      if (phone && !customer) throw new Error(BARRAK.noAccountMessage);
      if (state.deletedOrders[request.id]) throw new Error('This order has already been deleted.');
      if (state.redemptions.some(receipt => receipt.id === request.id)) throw new Error('This request has already been used.');
      const existing = state.orders.find(order => order.id === request.id);
      if (existing) {
        const anonymousCounterRetry = kind === 'counter' && !phone;
        if (existing.kind !== kind || (!anonymousCounterRetry && (existing.customerPhone || '') !== phone)) {
          throw new Error('This request has already been used.');
        }
        return existing;
      }

      const lines = BARRAK.orderLines(previewCatalog(state, kind === 'counter').items, request.lines, { custom: kind === 'counter', exchangeRate: state.exchangeRate })
        .map(line => line.custom && photos.has(line.itemId) ? { ...line, photoRef: photos.get(line.itemId) } : line);
      const now = new Date();
      if (kind === 'customer') {
        const closed = pickupClosure(state.pickupOrdersPaused, now);
        if (closed) throw new Error(closed);
      }
      const order = { id: request.id, savedAt: now.toISOString(), status: kind === 'customer' ? 'Open' : 'Completed', kind, lines };
      if (phone) {
        order.pointsEarned = BARRAK.earnedPoints(lines);
        order.customerPhone = phone;
        order.customerName = `${customer.firstName} ${customer.lastName}`.trim();
      }
      state.orders.unshift(order);
      return order;
    });
  }

  async function editPickupOrder(orderId, request) {
    if (bridge) return callGoogle('editPickupOrder', orderId, request);
    await loadWorkbook();
    return updatePreview(state => {
      const index = state.orders.findIndex(entry => entry.id === orderId);
      const edited = BARRAK.revisePickupOrder(state.orders[index], previewCatalog(state, true).items, request, state.exchangeRate);
      state.orders[index] = edited;
      return edited;
    });
  }

  async function updateOrderStatus(orderId, status, expectedRevision) {
    if (bridge) return expectedRevision === undefined
      ? callGoogle('updateOrderStatus', orderId, status)
      : callGoogle('updateOrderStatus', orderId, status, expectedRevision);
    return updatePreview(state => {
      const order = state.orders.find(entry => entry.id === orderId);
      if (!order) throw new Error('This order could not be found.');
      if (order.status === status) return order;
      if (expectedRevision !== undefined) BARRAK.checkOrderRevision(order, expectedRevision);
      if (!BARRAK.orderActive(order) || (status !== 'Cancelled' && status !== BARRAK.nextStatus(order))) {
        throw new Error('This order changed. Refresh the order before updating it.');
      }
      order.status = status;
      order.updatedAt = BARRAK.nextOrderUpdate(order);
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

  async function deleteCustomer(value) {
    const phone = BARRAK.requirePhone(value);
    if (bridge) return callGoogle('deleteCustomer', phone);
    return updatePreview(state => {
      const orders = state.orders.filter(order => order.customerPhone === phone);
      BARRAK.checkCustomerDeletion(orders);
      for (const order of orders) Object.assign(order, { customerPhone: '', customerName: BARRAK.deletedCustomer });
      delete state.customers[phone];
      delete state.customerPointAdjustments[phone];
      state.redemptions = state.redemptions.filter(receipt => receipt.customerPhone !== phone);
      state.visitEvents = state.visitEvents.filter(event => event.phone !== phone);
      state.wheelSpins = state.wheelSpins.filter(spin => spin.phone !== phone || spin.redeemedAt);
      for (const spin of state.wheelSpins) if (spin.phone === phone) Object.assign(spin, { phone: '', name: BARRAK.deletedCustomer });
      return { phone, deleted: true };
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

  function redemptionCode(receipt) {
    return `R-${receipt.id.replaceAll('-', '').slice(0, 12).toUpperCase()}`;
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
    // Customers of the directly connected site choose their own PIN; Apps Script is slower, so pages refresh less often.
    pinSignIn: Boolean(direct),
    refreshEvery: direct ? 20000 : 8000,
    staffRefreshEvery: direct ? 10000 : 8000,
    prepare: () => { if (direct) websiteRequest('prepare').catch(() => {}); },
    savedShop,
    savedDashboard: () => savedCopy(staffCopyKey),
    siteUrl: () => direct ? new URL(site) : new URL('../', location.href),
    staffLoginRequired: Boolean(website),
    staffSession,
    signInStaff: (username, password) => staffSignIn('signInStaff', username, password),
    changeStaffPassword: (current, password) => staffSignIn('changeStaffPassword', current, password),
    signOutStaff,
    currentCustomer,
    resumeCustomer,
    signInCustomer,
    activateCustomerAccount,
    signOutCustomer,
    load,
    loadShop,
    loadActivity,
    loadStaffActivity,
    pickupClosure,
    savePickupOrdering,
    saveExchangeRate,
    loadVisitDashboard,
    saveVisitProgram,
    saveVisitQr,
    loadCustomerVisits,
    recordCustomerVisit,
    redeemVisitGift,
    loadCustomerWheel,
    spinWheel,
    loadWheelDashboard,
    saveWheel,
    startWheelRound,
    redeemWheelPrize,
    createItem,
    saveItemPrice,
    saveCatalogItem,
    deleteCatalogItem,
    saveCatalogCategory,
    deleteCatalogCategory,
    savePhoto,
    prepareOneOffPhoto: file => preparePhoto(file, { thumbnail: true }),
    lookupCustomer,
    issueCustomerSetup: (phone, mode) => websiteRequest('issueCustomerSetup', phone, mode),
    completeCounterSale,
    creditCounterSale,
    placeCustomerOrder,
    redeemPoints,
    editPickupOrder,
    updateOrderStatus,
    deleteOrder,
    deleteCustomer,
    onPreviewChange,
    orderCode,
    redemptionCode,
    hasPhoto,
    photoSource
  };
})();
