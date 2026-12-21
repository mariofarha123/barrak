(() => {
  const byId = id => document.getElementById(id);
  const data = window.barrakData;
  const { hasPhoto, orderCode } = data;
  const { maxQuantity: quantityLimit, orderActive, nextStatus } = BARRAK;
  const pageSize = 9;
  const number = new Intl.NumberFormat('en');
  const date = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Beirut'
  });
  const state = {
    catalog: [], categories: [], orders: [], draft: new Map(),
    page: 1, loaded: false, loading: false, saving: false,
    requestId: null, photoItem: null, activeOrder: null
  };

  const search = byId('search');
  const category = byId('category');
  const sort = byId('sort');
  const grid = byId('item-grid');
  const addItemForm = byId('add-item-form');
  const addItemDialog = byId('add-item-modal');
  const addItemModal = bootstrap.Modal.getOrCreateInstance(addItemDialog);
  const addItemButton = byId('add-item');
  const saveItemButton = byId('save-item');
  const newItemName = byId('new-item-name');
  const newItemCategory = byId('new-item-category');
  const newItemPhoto = byId('new-item-photo');
  let itemRequestId;
  const photoForm = byId('photo-form');
  const photoUpload = byId('photo-upload');
  const photoRemove = byId('photo-remove');
  const savePhotoButton = byId('save-photo');
  let photoRequestId;
  const photoDialog = byId('photo-modal');
  const orderDialog = byId('order-modal');
  const completeOrderButton = byId('complete-order');
  const cancelOrderButton = byId('cancel-order');
  const deleteOrderButton = byId('delete-order');
  const confirmOrderButton = byId('confirm-order-action');
  const backToOrderButton = byId('back-to-order');
  const photoModal = bootstrap.Modal.getOrCreateInstance(photoDialog);
  const orderModal = bootstrap.Modal.getOrCreateInstance(orderDialog);
  let orderChangePending = false;
  let pendingOrderAction;
  const counterPhone = byId('counter-phone');
  const counterLookup = byId('counter-lookup');
  const lookupPhone = byId('lookup-phone');
  const rewardItem = byId('reward-item');
  const rewardPoints = byId('reward-points');
  const redemptionForm = byId('cashier-redemption');
  let counterCustomer;
  let loyaltyCustomer;
  let redemption;
  let redeeming = false;
  let refreshingOrders = false;
  let queueVersion = 0;
  const photoObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      photoObserver.unobserve(entry.target);
      showCardPhoto(entry.target);
    }
  }, { rootMargin: '160px' });

  function make(tag, classes, text) {
    const element = document.createElement(tag);
    if (classes) element.className = classes;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function message(id, text = '') {
    const element = byId(id);
    element.textContent = text;
    element.hidden = !text;
  }

  function announce(text) {
    byId('announcement').textContent = text;
  }

  function errorText(error) {
    return error?.message || 'Something went wrong. Please try again.';
  }

  function itemCount(count) {
    return `${number.format(count)} ${count === 1 ? 'item' : 'items'}`;
  }

  function totalQuantity(lines) {
    return lines.reduce((total, line) => total + line.quantity, 0);
  }

  function showView(view, focus = false) {
    const catalog = view === 'catalog';
    byId('catalog-view').hidden = !catalog;
    byId('orders-view').hidden = view !== 'orders';
    byId('customers-view').hidden = view !== 'customers';
    const label = { catalog: 'Catalog', orders: 'Orders', customers: 'Customers' }[view];
    byId('page-title').textContent = catalog ? 'Menu catalog' : label;
    byId('page-crumb').textContent = label;
    byId('catalog-stats').hidden = !catalog;
    for (const button of document.querySelectorAll('[data-view]')) {
      const current = button.dataset.view === view;
      button.classList.toggle('active', current);
      if (current) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    if (focus) {
      byId('page-title').tabIndex = -1;
      byId('page-title').focus();
    }
    if (view === 'orders' && state.loaded) refreshOrders();
  }

  function fillCategories() {
    const selected = category.value;
    const counts = new Map();
    for (const item of state.catalog) {
      counts.set(item.categoryId, (counts.get(item.categoryId) || 0) + 1);
    }
    category.replaceChildren(new Option('All categories', ''));
    for (const entry of state.categories) {
      category.add(new Option(`${entry.name} (${counts.get(entry.id) || 0})`, entry.id));
    }
    if (state.categories.some(entry => entry.id === selected)) category.value = selected;
    byId('item-count').textContent = number.format(state.catalog.length);
    byId('category-count').textContent = number.format(state.categories.length);
    showPhotoCount();
    const currentReward = rewardItem.value;
    const items = state.catalog.slice().sort((a, b) => a.name.localeCompare(b.name));
    rewardItem.replaceChildren(new Option('Choose an item', ''), ...items.map(item => new Option(`${item.name} · ${item.categoryName}`, item.id)));
    if (currentReward) rewardItem.value = currentReward;
  }

  function showPhotoCount() {
    byId('photo-count').textContent = number.format(state.catalog.filter(item => hasPhoto(item.imageUrl)).length);
  }

  async function showCardPhoto(photo) {
    const image = photo.querySelector('img');
    const placeholder = photo.querySelector('.photo-placeholder');
    const unavailable = () => {
      image.hidden = true;
      placeholder.hidden = false;
      placeholder.querySelector('.placeholder-label').textContent = 'Photo unavailable';
    };
    try {
      const url = await data.photoSource(photo.dataset.photoReference);
      if (!photo.isConnected) return;
      image.addEventListener('load', () => {
        image.classList.add('is-loaded');
        placeholder.hidden = true;
      }, { once: true });
      image.addEventListener('error', unavailable, { once: true });
      image.hidden = false;
      image.src = url;
    } catch {
      unavailable();
    }
  }

  function makeItemCard(item) {
    const card = byId('item-template').content.firstElementChild.cloneNode(true);
    const photo = card.querySelector('.item-photo');
    photo.dataset.itemId = item.id;
    photo.setAttribute('aria-label', `Edit photo for ${item.name}, item ${item.id}`);
    photo.title = hasPhoto(item.imageUrl) ? 'Edit item photo' : 'Upload item photo';
    photo.addEventListener('click', () => {
      state.photoItem = item;
      byId('photo-item').textContent = `${item.name} · #${item.id}`;
      photoForm.reset();
      photoRequestId = undefined;
      byId('photo-remove-option').hidden = !hasPhoto(item.imageUrl);
      message('photo-error');
      photoModal.show(photo);
    });
    if (hasPhoto(item.imageUrl)) {
      photo.dataset.photoReference = item.imageUrl;
      photoObserver.observe(photo);
    }
    card.querySelector('.item-category').textContent = item.categoryName;
    card.querySelector('.item-name').textContent = item.name;
    card.querySelector('.item-code').textContent = `#${item.id}`;
    const add = card.querySelector('.item-add');
    add.setAttribute('aria-label', `Add ${item.name} to order`);
    add.addEventListener('click', () => changeQuantity(item, 1));
    add.disabled = state.saving;
    return card;
  }

  function renderCatalog(revealItemId) {
    const searchValue = search.value.trim().toLocaleLowerCase();
    const byItemId = searchValue.startsWith('#');
    const query = byItemId ? searchValue.slice(1).trim() : searchValue;
    const filtered = state.catalog.filter(item =>
      (!category.value || item.categoryId === category.value) &&
      (!query || (byItemId ? item.id.toLocaleLowerCase() === query :
        [item.name, item.secondName, item.id].some(value => value.toLocaleLowerCase().includes(query))))
    );
    if (sort.value === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    if (revealItemId) {
      const index = filtered.findIndex(item => item.id === revealItemId);
      if (index >= 0) state.page = Math.floor(index / pageSize) + 1;
    }
    const pageCount = Math.ceil(filtered.length / pageSize);
    state.page = Math.max(1, Math.min(state.page, pageCount));
    const start = (state.page - 1) * pageSize;
    const visible = filtered.slice(start, start + pageSize);

    photoObserver.disconnect();
    grid.replaceChildren(...visible.map(makeItemCard));
    byId('catalog-table-wrap').hidden = !visible.length;
    byId('catalog-empty').hidden = filtered.length !== 0;
    byId('catalog-pagination').hidden = pageCount <= 1;
    byId('page-number').textContent = `Page ${state.page} of ${pageCount}`;
    byId('prev-page').disabled = state.page <= 1;
    byId('next-page').disabled = state.page >= pageCount;
    byId('results-count').textContent = visible.length
      ? `Showing ${start + 1}–${start + visible.length} of ${itemCount(filtered.length)}`
      : '0 items';
  }

  function changeQuantity(item, change, focusControl) {
    if (state.saving) return;
    const current = state.draft.get(item.id)?.quantity || 0;
    const quantity = current + change;
    if (quantity > quantityLimit) {
      announce(`The maximum quantity per item is ${quantityLimit}.`);
      return;
    }
    if (quantity > 0) state.draft.set(item.id, { itemId: item.id, name: item.name, quantity });
    else state.draft.delete(item.id);
    state.requestId = null;
    message('order-message');
    renderDraft();
    if (focusControl) {
      const control = Array.from(byId('order-lines').querySelectorAll('button'))
        .find(button => button.dataset.id === item.id && button.dataset.change === String(change));
      if (control && !control.disabled) control.focus();
      else byId('order-heading').focus();
    }
    announce(quantity ? `${item.name}, quantity ${quantity}.` : `${item.name} removed.`);
  }

  function quantityButton(line, change) {
    const increase = change > 0;
    const button = make('button', 'btn btn-icon');
    button.type = 'button';
    button.dataset.id = line.itemId;
    button.dataset.change = change;
    button.disabled = state.saving || (increase && line.quantity >= quantityLimit);
    button.setAttribute('aria-label', `${increase ? 'Add one' : 'Remove one'} ${line.name}`);
    const icon = make('i', increase ? 'bi bi-plus' : 'bi bi-dash');
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
    button.addEventListener('click', () => changeQuantity({ id: line.itemId, name: line.name }, change, true));
    return button;
  }

  function renderDraft() {
    const lines = Array.from(state.draft.values());
    const quantity = totalQuantity(lines);
    const list = byId('order-lines');
    list.replaceChildren(...lines.map(line => {
      const entry = make('li', 'list-group-item');
      const controls = make('div', 'quantity-control');
      controls.append(quantityButton(line, -1), make('strong', 'text-small', line.quantity), quantityButton(line, 1));
      entry.append(make('span', 'text-small order-line-name', line.name), controls);
      return entry;
    }));
    list.hidden = !quantity;
    byId('order-empty').hidden = Boolean(quantity);
    byId('order-quantity').textContent = number.format(quantity);
    byId('mobile-quantity').textContent = `(${number.format(quantity)})`;
    byId('view-order').hidden = !quantity;
    byId('save-order').disabled = !quantity || state.saving || state.loading || Boolean(counterPhone.value.trim() && !counterCustomer);
    counterLookup.disabled = state.saving || !state.loaded || !counterPhone.value.trim();
    byId('new-order').disabled = !state.loaded || state.saving;
    byId('new-order').querySelector('span').textContent = quantity ? 'Current order' : 'New order';
  }

  function orderType(order) {
    if (order.kind === 'customer') return 'Pickup';
    if (order.kind === 'reward') return 'Reward';
    return 'Counter';
  }

  function orderStatus(order) {
    if (order.status === 'Cancelled') return 'Cancelled';
    if (order.kind === 'reward') return order.status === 'Completed' ? 'Redeemed' : 'To collect';
    if (order.kind === 'customer') {
      if (order.status === 'Open') return 'New';
      if (order.status === 'Completed') return 'Collected';
    }
    return order.status;
  }

  function disableOrderActions(disabled) {
    for (const button of [completeOrderButton, cancelOrderButton, deleteOrderButton, confirmOrderButton, backToOrderButton]) {
      button.disabled = disabled;
    }
  }

  function showOrderConfirmation(action) {
    pendingOrderAction = action;
    byId('order-actions').hidden = Boolean(action);
    byId('order-confirmation').hidden = !action;
    byId('order-confirmation-actions').hidden = !action;
    message('status-error');
    if (!action) return;

    const order = state.activeOrder;
    const deleting = action === 'delete';
    const verb = deleting ? 'Delete' : 'Cancel';
    let effect = deleting ? 'This permanently removes the order.' : 'This marks the order as cancelled.';
    if (order.kind && order.status === 'Completed') effect += ' The completed points transaction stays in the customer balance.';
    if (order.kind === 'customer' && orderActive(order)) effect += ' The customer’s pending points will be removed.';
    if (order.kind === 'reward' && order.status === 'Open') effect += ' The customer’s points will be returned.';
    byId('order-confirmation-title').textContent = `${verb} order ${orderCode(order)}?`;
    byId('order-confirmation-message').textContent = effect;
    confirmOrderButton.textContent = deleting ? 'Delete permanently' : 'Yes, cancel order';
    byId('order-confirmation-title').focus();
  }

  function openOrder(order, trigger) {
    state.activeOrder = order;
    byId('order-modal-title').textContent = `Order ${orderCode(order)}`;
    const points = order.kind === 'reward' ? ` · ${number.format(order.pointsSpent)} points redeemed` : '';
    byId('order-meta').textContent = `${date.format(new Date(order.savedAt))} · ${orderType(order)} · ${orderStatus(order)}${points}`;
    message('order-customer', order.customerPhone ? [order.customerName, order.customerPhone].filter(Boolean).join(' · ') : '');
    byId('order-detail-lines').replaceChildren(...order.lines.map(line => {
      const row = make('li', 'list-group-item d-flex justify-content-between gap-3');
      row.append(make('span', '', line.name), make('strong', '', `×${line.quantity}`));
      return row;
    }));
    const next = nextStatus(order);
    completeOrderButton.hidden = !next;
    cancelOrderButton.hidden = !orderActive(order);
    const completionLabel = ['customer', 'reward'].includes(order.kind) ? 'Mark collected' : 'Mark completed';
    completeOrderButton.textContent = { Preparing: 'Start preparing', Ready: 'Mark ready', Completed: completionLabel }[next] || '';
    disableOrderActions(true);
    showOrderConfirmation();
    orderModal.show(trigger);
  }

  function renderOrders() {
    const rows = state.orders.map(order => {
      const row = make('tr');
      const cell = make('th', '', orderCode(order));
      cell.scope = 'row';
      const statusCell = make('td');
      const customerCell = make('td', '', order.customerName || (order.customerPhone ? 'Customer' : 'Guest'));
      if (order.customerPhone) customerCell.append(make('span', 'd-block text-small text-muted-brand', order.customerPhone));
      const tone = order.status === 'Completed' ? 'tone-sage' : order.status === 'Cancelled' ? 'tone-cream' : 'tone-red';
      statusCell.append(make('span', `order-status text-small ${tone}`, orderStatus(order)));
      const actionCell = make('td', 'text-end');
      const view = make('button', 'btn btn-soft', 'View');
      view.type = 'button';
      view.dataset.orderId = order.id;
      view.setAttribute('aria-label', `View order ${orderCode(order)}`);
      view.addEventListener('click', () => openOrder(order, view));
      actionCell.append(view);
      row.append(cell, make('td', '', orderType(order)), customerCell, make('td', '', date.format(new Date(order.savedAt))),
        make('td', '', number.format(totalQuantity(order.lines))), statusCell, actionCell);
      return row;
    });
    byId('orders-rows').replaceChildren(...rows);
    byId('orders-empty').hidden = Boolean(rows.length);
    byId('orders-table').hidden = !rows.length;
    byId('orders-count').textContent = `${number.format(state.orders.filter(orderActive).length)} active · ${number.format(rows.length)} shown`;
  }

  function replaceOrder(order) {
    queueVersion += 1;
    const index = state.orders.findIndex(entry => entry.id === order.id);
    if (index >= 0) state.orders[index] = order;
    else state.orders.unshift(order);
    state.orders = BARRAK.staffQueue(state.orders.sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
    renderOrders();
  }

  async function load() {
    state.loading = true;
    byId('refresh').disabled = true;
    addItemButton.disabled = true;
    byId('catalog-view').setAttribute('aria-busy', 'true');
    renderDraft();
    message('load-error');
    try {
      const result = await data.load();
      state.catalog = result.items;
      state.categories = result.categories;
      state.orders = result.orders;
      state.loaded = true;
      for (const control of [search, category, sort]) control.disabled = false;
      fillCategories();
      renderCatalog();
      renderOrders();
      announce('Data loaded.');
    } catch (error) {
      message('load-error', errorText(error));
      if (!state.loaded) {
        byId('results-count').textContent = 'Menu unavailable';
        byId('orders-count').textContent = 'Orders unavailable';
      }
    } finally {
      state.loading = false;
      byId('refresh').disabled = false;
      addItemButton.disabled = !state.loaded || !state.categories.length;
      byId('catalog-view').setAttribute('aria-busy', 'false');
      renderDraft();
    }
  }

  function openAddItem() {
    addItemForm.reset();
    itemRequestId = undefined;
    message('add-item-error');
    message('item-added');
    newItemCategory.replaceChildren(
      new Option('Choose a category', ''),
      ...state.categories.map(entry => new Option(entry.name, entry.id))
    );
    newItemCategory.value = category.value;
    addItemModal.show(addItemButton);
  }

  async function addItem(event) {
    event.preventDefault();
    if (saveItemButton.disabled) return;
    const name = newItemName.value.trim();
    if (!name || name.startsWith('=')) {
      const error = name ? 'Start the item name with a character other than an equals sign.' : 'Enter an item name.';
      message('add-item-error', error);
      newItemName.focus();
      return;
    }
    itemRequestId ??= crypto.randomUUID();
    const controls = [newItemName, newItemCategory, newItemPhoto, saveItemButton];
    const request = { requestId: itemRequestId, name, categoryId: newItemCategory.value };
    const file = newItemPhoto.files[0];
    controls.forEach(control => { control.disabled = true; });
    saveItemButton.textContent = 'Saving…';
    message('add-item-error');
    let result;
    try {
      result = await data.createItem(request, file);
    } catch (error) {
      message('add-item-error', errorText(error));
    } finally {
      controls.forEach(control => { control.disabled = false; });
      saveItemButton.textContent = 'Save item';
    }
    if (!result) return;

    state.catalog = result.items;
    state.categories = result.categories;
    fillCategories();
    const item = state.catalog.find(entry => entry.id === result.itemId);
    search.value = '';
    category.value = item.categoryId;
    renderCatalog(item.id);
    message('item-added', `${item.name} was added to ${item.categoryName}.`);
    addItemModal.hide();
  }

  async function saveDraft() {
    if (byId('save-order').disabled) return;
    state.requestId ??= crypto.randomUUID();
    state.saving = true;
    byId('refresh').disabled = true;
    counterPhone.disabled = true;
    byId('save-order').querySelector('span').textContent = 'Completing…';
    grid.querySelectorAll('.item-add').forEach(button => { button.disabled = true; });
    renderDraft();
    message('order-message');
    try {
      const lines = Array.from(state.draft.values(), ({ itemId, quantity }) => ({ itemId, quantity }));
      const order = await data.completeCounterSale({ id: state.requestId, lines, phone: counterCustomer?.phone || '' });
      replaceOrder(order);
      state.draft.clear();
      state.requestId = null;
      counterPhone.value = '';
      counterCustomer = undefined;
      message('counter-customer', 'Check the phone to award points on this sale.');
      const points = order.pointsEarned ? ` ${number.format(order.pointsEarned)} points added to ${order.customerPhone}.` : '';
      message('order-message', `Sale ${orderCode(order)} completed.${points}`);
    } catch (error) {
      message('order-message', errorText(error));
    } finally {
      state.saving = false;
      counterPhone.disabled = false;
      byId('refresh').disabled = false;
      byId('save-order').querySelector('span').textContent = 'Complete sale';
      grid.querySelectorAll('.item-add').forEach(button => { button.disabled = false; });
      renderDraft();
    }
  }

  function customerName(result) {
    const name = result.profile ? `${result.profile.firstName} ${result.profile.lastName}`.trim() : '';
    return name || result.phone;
  }

  async function checkCounterPhone() {
    if (counterLookup.disabled) return;
    const value = counterPhone.value;
    counterLookup.disabled = true;
    try {
      const result = await data.lookupCustomer(value);
      if (counterPhone.value !== value) return;
      counterCustomer = result;
      const description = result.profile
        ? `${customerName(result)} · ${number.format(result.balance)} available points`
        : `Points will be credited to ${result.phone}.`;
      message('counter-customer', description);
    } catch (error) {
      if (counterPhone.value === value) message('counter-customer', errorText(error));
    } finally {
      renderDraft();
    }
  }

  function showRedemptionReview() {
    byId('redemption-confirm').hidden = !redemption;
    byId('review-redemption').hidden = Boolean(redemption);
    rewardItem.disabled = Boolean(redemption);
    rewardPoints.disabled = Boolean(redemption);
  }

  async function findLoyaltyCustomer(event) {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    if (redeeming || button.disabled) return;
    const value = lookupPhone.value;
    button.disabled = true;
    message('customer-feedback');
    try {
      const result = await data.lookupCustomer(value);
      if (value !== lookupPhone.value) return;
      loyaltyCustomer = result;
      redemption = undefined;
      showRedemptionReview();
      byId('customer-metadata').hidden = false;
      byId('customer-name').textContent = result.profile ? customerName(result) : 'No customer account';
      byId('customer-number').textContent = result.phone;
      byId('customer-balance').textContent = number.format(result.balance);
      redemptionForm.hidden = !result.profile || result.balance < 1;
      rewardPoints.max = result.balance;
    } catch (error) {
      if (value === lookupPhone.value) message('customer-feedback', errorText(error));
    } finally {
      button.disabled = false;
    }
  }

  function reviewRedemption(event) {
    event.preventDefault();
    if (!loyaltyCustomer || redemption) return;
    const item = state.catalog.find(entry => entry.id === rewardItem.value);
    const points = rewardPoints.valueAsNumber;
    if (!item || !Number.isSafeInteger(points) || points < 1 || points > loyaltyCustomer.balance) {
      message('customer-feedback', 'Choose a reward item and an amount within the available balance.');
      return;
    }
    redemption = { id: crypto.randomUUID(), phone: loyaltyCustomer.phone, itemId: item.id, points };
    message('customer-feedback');
    showRedemptionReview();
    byId('redemption-summary').textContent = `Give ${item.name} to ${customerName(loyaltyCustomer)} and redeem ${number.format(points)} points.`;
    byId('redemption-summary').focus();
  }

  async function confirmRedemption() {
    if (!redemption || redeeming) return;
    redeeming = true;
    for (const id of ['confirm-redemption', 'edit-redemption', 'lookup-phone']) byId(id).disabled = true;
    try {
      const order = await data.redeemPoints(redemption);
      replaceOrder(order);
      loyaltyCustomer.balance = order.pointsRemaining;
      byId('customer-balance').textContent = number.format(loyaltyCustomer.balance);
      rewardPoints.max = loyaltyCustomer.balance;
      redemption = undefined;
      showRedemptionReview();
      redemptionForm.reset();
      redemptionForm.hidden = loyaltyCustomer.balance < 1;
      message('customer-feedback', `Redeemed ${number.format(order.pointsSpent)} points for ${order.lines[0].name}.`);
    } catch (error) {
      message('customer-feedback', errorText(error));
    } finally {
      redeeming = false;
      for (const id of ['confirm-redemption', 'edit-redemption', 'lookup-phone']) byId(id).disabled = false;
    }
  }

  async function refreshOrders() {
    if (refreshingOrders || state.loading || state.saving || orderChangePending || redeeming) return;
    const version = queueVersion;
    refreshingOrders = true;
    try {
      const orders = await data.listOrders();
      if (version === queueVersion && !orderChangePending && !state.saving && !redeeming &&
          JSON.stringify(orders) !== JSON.stringify(state.orders)) {
        state.orders = orders;
        renderOrders();
      }
    } catch (error) {
      message('load-error', errorText(error));
    } finally {
      refreshingOrders = false;
    }
  }

  function focusOrder() {
    byId('order-panel').scrollIntoView({ block: 'nearest' });
    byId('order-heading').focus({ preventScroll: true });
  }

  for (const button of document.querySelectorAll('[data-view]')) {
    button.addEventListener('click', () => {
      const navigation = byId('navigation');
      showView(button.dataset.view, !navigation.classList.contains('show'));
      if (navigation.classList.contains('show')) bootstrap.Offcanvas.getInstance(navigation)?.hide();
    });
  }

  for (const control of [search, category, sort]) {
    control.addEventListener(control === search ? 'input' : 'change', () => {
      state.page = 1;
      message('item-added');
      renderCatalog();
    });
  }
  for (const [id, direction] of [['prev-page', -1], ['next-page', 1]]) {
    byId(id).addEventListener('click', () => {
      state.page += direction;
      renderCatalog();
      byId('items-heading').scrollIntoView({ block: 'nearest' });
    });
  }
  byId('clear-filters').addEventListener('click', () => {
    search.value = '';
    category.value = '';
    state.page = 1;
    renderCatalog();
    search.focus();
  });
  byId('new-order').addEventListener('click', () => {
    showView('catalog');
    if (state.draft.size) focusOrder();
    else search.focus();
  });
  byId('view-order').addEventListener('click', focusOrder);
  byId('save-order').addEventListener('click', saveDraft);
  counterPhone.addEventListener('input', () => {
    counterCustomer = undefined;
    state.requestId = null;
    message('counter-customer', 'Check the phone to award points on this sale.');
    renderDraft();
  });
  counterLookup.addEventListener('click', checkCounterPhone);
  byId('customer-search').addEventListener('submit', findLoyaltyCustomer);
  lookupPhone.addEventListener('input', () => {
    loyaltyCustomer = undefined;
    redemption = undefined;
    showRedemptionReview();
    byId('customer-metadata').hidden = true;
    redemptionForm.hidden = true;
    message('customer-feedback');
  });
  redemptionForm.addEventListener('submit', reviewRedemption);
  byId('edit-redemption').addEventListener('click', () => {
    redemption = undefined;
    showRedemptionReview();
    rewardItem.focus();
  });
  byId('confirm-redemption').addEventListener('click', confirmRedemption);
  byId('refresh').addEventListener('click', load);
  addItemButton.addEventListener('click', openAddItem);
  addItemForm.addEventListener('submit', addItem);
  addItemForm.addEventListener('input', () => { itemRequestId = undefined; });
  addItemDialog.addEventListener('shown.bs.modal', () => newItemName.focus());
  addItemDialog.addEventListener('hide.bs.modal', event => {
    if (saveItemButton.disabled) event.preventDefault();
  });
  addItemDialog.addEventListener('hidden.bs.modal', () => addItemButton.focus());

  photoDialog.addEventListener('shown.bs.modal', () => photoUpload.focus());
  photoDialog.addEventListener('hide.bs.modal', event => {
    if (savePhotoButton.disabled) event.preventDefault();
  });
  photoDialog.addEventListener('hidden.bs.modal', () => {
    grid.querySelector(`[data-item-id="${CSS.escape(state.photoItem.id)}"]`)?.focus();
  });
  orderDialog.addEventListener('hidden.bs.modal', () => {
    const trigger = byId('orders-rows').querySelector(`[data-order-id="${CSS.escape(state.activeOrder.id)}"]`);
    (trigger || byId('orders-heading')).focus();
  });
  orderDialog.addEventListener('shown.bs.modal', () => disableOrderActions(false));
  orderDialog.addEventListener('hide.bs.modal', event => { if (orderChangePending) event.preventDefault(); });
  photoUpload.addEventListener('change', () => {
    if (photoUpload.files.length) photoRemove.checked = false;
    photoRequestId = undefined;
  });
  photoRemove.addEventListener('change', () => {
    if (photoRemove.checked) photoUpload.value = '';
    photoRequestId = undefined;
  });
  photoForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (savePhotoButton.disabled) return;
    const file = photoUpload.files[0];
    if (!file && !photoRemove.checked) {
      message('photo-error', 'Choose a photo file.');
      photoUpload.focus();
      return;
    }
    const item = state.photoItem;
    photoRequestId ??= crypto.randomUUID();
    const controls = [photoUpload, photoRemove, savePhotoButton];
    controls.forEach(control => { control.disabled = true; });
    savePhotoButton.textContent = 'Saving…';
    message('photo-error');
    let saved;
    try {
      saved = await data.savePhoto(item.id, photoRequestId, file);
    } catch (error) {
      message('photo-error', errorText(error));
    } finally {
      controls.forEach(control => { control.disabled = false; });
      savePhotoButton.textContent = 'Save photo';
    }
    if (saved === undefined) return;
    const current = state.catalog.find(entry => entry.id === item.id);
    if (current) current.imageUrl = saved;
    photoModal.hide();
    renderCatalog();
    showPhotoCount();
    announce(saved ? 'Item photo saved.' : 'Item photo removed.');
  });

  async function applyOrderAction(action) {
    if (orderChangePending) return;
    orderChangePending = true;
    disableOrderActions(true);
    message('status-error');
    const order = state.activeOrder;
    let feedback;
    try {
      if (action === 'delete') {
        state.orders = await data.deleteOrder(order.id);
        queueVersion += 1;
        renderOrders();
        feedback = `Order ${orderCode(order)} deleted.`;
      } else {
        const updated = await data.updateOrderStatus(order.id, action === 'cancel' ? 'Cancelled' : nextStatus(order));
        replaceOrder(updated);
        feedback = `Order ${orderCode(updated)} updated to ${orderStatus(updated).toLowerCase()}.`;
      }
    } catch (error) {
      message('status-error', errorText(error));
    } finally {
      orderChangePending = false;
      disableOrderActions(false);
    }
    if (feedback) {
      orderModal.hide();
      announce(feedback);
    }
  }

  completeOrderButton.addEventListener('click', () => applyOrderAction('complete'));
  cancelOrderButton.addEventListener('click', () => showOrderConfirmation('cancel'));
  deleteOrderButton.addEventListener('click', () => showOrderConfirmation('delete'));
  confirmOrderButton.addEventListener('click', () => { if (pendingOrderAction) applyOrderAction(pendingOrderAction); });
  backToOrderButton.addEventListener('click', () => {
    const trigger = pendingOrderAction === 'delete' ? deleteOrderButton : cancelOrderButton;
    showOrderConfirmation();
    trigger.focus();
  });

  byId('source-name').textContent = data.source;
  data.onPreviewChange(refreshOrders);
  if (data.live) window.setInterval(() => { if (!document.hidden) refreshOrders(); }, 10000);
  load();
})();
