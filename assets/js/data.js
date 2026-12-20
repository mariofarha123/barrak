(() => {
  const bridge = window.google?.script?.run;
  const scriptUrl = document.currentScript?.src;
  const previewKey = 'barrak-admin-preview-v1';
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
    return { images: {}, orders: [], createdItems: [], deletedOrderPoints: 0, ...JSON.parse(localStorage.getItem(previewKey)) };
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

  function customerActivity(state) {
    const orders = state.orders.filter(order => order.kind === 'customer' || order.kind === 'reward');
    let balance = state.deletedOrderPoints;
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
    return { ...previewCatalog(state), ...customerActivity(state) };
  }

  async function createItem(request) {
    if (bridge) return callGoogle('createItem', request);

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
        imageUrl: request.imageUrl
      };
      state.createdItems.push({ requestId: request.requestId, item });
      return { ...previewCatalog(state), itemId: item.id };
    });
  }

  async function saveImage(itemId, url) {
    if (bridge) return callGoogle('saveItemImage', itemId, url);

    return updatePreview(state => {
      state.images[itemId] = url;
      return url;
    });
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
    return updatePreview(state => {
      const existing = state.orders.find(order => order.id === request.id);
      if (existing) return existing;

      const items = new Map(previewCatalog(state).items.map(item => [item.id, item]));
      let selections = request.lines;
      let pointsSpent = 0;
      if (kind === 'reward') {
        const reward = loyalty.rewards.find(entry => entry.itemId === request.itemId);
        if (!reward || !items.has(reward.itemId)) throw new Error('This reward is currently unavailable.');
        if (customerActivity(state).balance < reward.points) throw new Error('You need more available points to claim this reward.');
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
      if (kind) order.kind = kind;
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
        if (order.status === 'Completed') state.deletedOrderPoints += orderPoints(order);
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
    load,
    loadShop,
    createItem,
    saveImage,
    saveOrder,
    placeCustomerOrder,
    redeemReward,
    completeOrder,
    cancelOrder,
    deleteOrder,
    onPreviewChange,
    orderCode,
    imageLink
  };
})();
