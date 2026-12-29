(() => {
  const byId = id => document.getElementById(id);
  const data = window.barrakData;
  const { hasPhoto, orderCode, redemptionCode } = data;
  const { maxQuantity: quantityLimit, orderActive, nextStatus, pickupEditable, orderRevision, earnedPoints } = BARRAK;
  const rowsPerPage = 5;
  const customerHistoryPageSize = 12;
  let pageSize = rowsPerPage;
  const number = new Intl.NumberFormat('en');
  const rateNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 20 });
  const usdMoney = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', currencyDisplay: 'code' });
  const lbpMoney = new Intl.NumberFormat('en', { style: 'currency', currency: 'LBP', currencyDisplay: 'code', maximumFractionDigits: 0 });
  const prizeTime = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const date = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Beirut'
  });
  const state = {
    catalog: [], categories: [], orders: [], draft: new Map(),
    page: 1, loaded: false, loading: false, saving: false,
    requestId: null, activeOrder: null, exchangeRate: null
  };

  const search = byId('search');
  const category = barrakCatalog.filters(byId('category'), () => {
    state.page = 1;
    message('item-added');
    renderCatalog();
  });
  const orderFilters = barrakCatalog.filters(byId('order-filter'), renderOrders);
  const sort = byId('sort');
  const catalogVisibility = byId('catalog-visibility');
  const grid = byId('item-grid');
  const exchangeRateForm = byId('exchange-rate-form');
  const exchangeRateInput = byId('lbp-exchange-rate');
  const saveExchangeRateButton = byId('save-exchange-rate');
  let exchangeRateDraft;
  let savingExchangeRate = false;
  let exchangeRateVersion = 0;
  const addItemForm = byId('add-item-form');
  const addItemDialog = byId('add-item-modal');
  const addItemModal = bootstrap.Modal.getOrCreateInstance(addItemDialog);
  const catalogSettings = byId('catalog-settings');
  const managePickupOrdering = byId('manage-pickup-ordering');
  const pickupOrderingDialog = byId('pickup-ordering-modal');
  const pickupOrderingModal = bootstrap.Modal.getOrCreateInstance(pickupOrderingDialog);
  const pickupOrderingButton = byId('toggle-pickup-ordering');
  let pickupOrdering;
  let pickupOrderingVersion = 0;
  let savingPickupOrdering = false;
  const addItemButton = byId('add-item');
  const createCustomItemButton = byId('create-custom-item');
  const saveItemButton = byId('save-item');
  const newItemName = byId('new-item-name');
  const newItemCategory = byId('new-item-category');
  const newItemPrice = byId('new-item-price');
  const newItemHidden = byId('new-item-hidden');
  const newItemPhoto = byId('new-item-photo');
  const newItemNotes = byId('new-item-notes');
  const itemEditDialog = byId('edit-item-modal');
  const itemEditModal = bootstrap.Modal.getOrCreateInstance(itemEditDialog);
  const itemEditForm = byId('edit-item-form');
  const itemPriceInput = byId('edit-item-price');
  const itemNameInput = byId('edit-item-name');
  const itemCategoryInput = byId('edit-item-category');
  const itemVisibilityInput = byId('edit-item-visibility');
  const itemNotesInput = byId('edit-item-notes');
  const saveItemEditButton = byId('save-item-edit');
  let itemEdit;
  let itemRequestId;
  const photoUpload = byId('photo-upload');
  const photoRemove = byId('photo-remove');
  let photoRequestId;
  const orderDialog = byId('order-modal');
  const editOrderButton = byId('edit-order');
  const editOrderForm = byId('edit-order-form');
  const editOrderItems = byId('edit-order-lines');
  const editItemSearch = byId('edit-item-search');
  const editItemFilter = byId('edit-item-category-filter');
  const editItemResults = byId('edit-item-results');
  let replaceLineId;
  const saveOrderEdit = byId('save-order-edit');
  const discardOrderEdit = byId('discard-order-edit');
  const completeOrderButton = byId('complete-order');
  const cancelOrderButton = byId('cancel-order');
  const deleteOrderButton = byId('delete-order');
  const confirmOrderButton = byId('confirm-order-action');
  const backToOrderButton = byId('back-to-order');
  const addOrderPoints = byId('add-order-points');
  const orderModal = bootstrap.Modal.getOrCreateInstance(orderDialog);
  const salePointsDialog = byId('sale-points-modal');
  const salePointsModal = bootstrap.Modal.getOrCreateInstance(salePointsDialog);
  const salePointsForm = byId('sale-points-form');
  const salePhone = barrakPhone.field(byId('sale-points-phone'));
  const saveSalePoints = byId('save-sale-points');
  const manageCategories = byId('manage-categories');
  const categoryModalElement = byId('category-modal');
  const categoryModal = bootstrap.Modal.getOrCreateInstance(categoryModalElement);
  const categoryForm = byId('category-form');
  const categoryChoice = byId('category-choice');
  const categoryNameInput = byId('category-name');
  const categoryStaffOnly = byId('category-staff-only');
  const categoryLinkUrl = byId('category-link-url');
  const categoryMove = byId('category-move');
  const saveCategoryButton = byId('save-category');
  const arrangeCategories = byId('arrange-categories');
  const categoryLayoutDialog = byId('category-layout-modal');
  const categoryLayoutModal = bootstrap.Modal.getOrCreateInstance(categoryLayoutDialog);
  const categoryLayoutBody = byId('category-layout-body');
  const categoryLayoutList = byId('category-layout-list');
  const categoryLayoutKey = 'barrak-admin-category-layout';
  let categoryLayout = { order: [], hidden: [] };
  let categoryDrag;
  let editingCategory;
  let categoryRequestId;
  let savingCategory = false;
  let orderChangePending = false;
  let pendingOrderAction;
  let orderEdit;
  const lookupForm = byId('customer-search');
  const lookupPhone = barrakPhone.field(byId('lookup-phone-fields'));
  const customersView = byId('customers-view');
  const lookupButton = lookupForm.querySelector('[type="submit"]');
  const customerDialog = byId('customer-modal');
  const customerModal = bootstrap.Modal.getOrCreateInstance(customerDialog);
  const customerSearchPanel = byId('customer-search-panel');
  const customerQuery = byId('customer-query');
  const customerSearchResults = byId('customer-search-results');
  const customerSearchButton = byId('open-customer-search');
  const customerBackToSearch = byId('customer-back-to-search');
  const directoryList = byId('customer-directory-list');
  let directoryAccounts;
  let directoryError = '';
  let directoryRequest = 0;
  let customerLookupRequest = 0;
  let customerTrigger;
  let customerActionOpen = false;
  const rewardPoints = byId('reward-points');
  const redemptionForm = byId('cashier-redemption');
  const redemptionStorageKey = 'barrak-pending-redemption:';
  let saleForPoints;
  let savingSalePoints = false;
  let loyaltyCustomer;
  let customerHistoryLimit = customerHistoryPageSize;
  let redemption;
  let redeeming = false;
  let refreshingLoyalty = false;
  let refreshingOrders = false;
  let queueVersion = 0;
  const photoObserver = barrakCatalog.photos(data.photoSource);
  const customItemDialog = byId('custom-item-modal');
  const customItemModal = bootstrap.Modal.getOrCreateInstance(customItemDialog);
  const customItemForm = byId('custom-item-form');
  const customItemName = byId('custom-item-name');
  const customItemDetails = byId('custom-item-details');
  const customItemPrice = byId('custom-item-price');
  const customItemPhoto = byId('custom-item-photo');
  const saveCustomItem = byId('save-custom-item');
  let customItemAdded = false;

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

  const views = {
    catalog: { label: 'Catalog', title: 'Menu catalog' },
    orders: { label: 'Orders', intro: 'Website pickups and counter sales. Move each pickup along until the customer collects it.' },
    customers: { label: 'Customers' },
    visits: { label: 'Shop visits', intro: 'Set up the QR stamp card and follow each customer’s stamps.' },
    wheel: { label: 'Spin the wheel', intro: 'Set the prizes and chances, then give prizes when customers show their code.' },
    'exchange-rate': { label: 'Exchange rate', intro: 'The LBP rate used for prices on the menu and at the counter.' }
  };

  function showView(view, focus = false) {
    const catalog = view === 'catalog';
    byId('catalog-view').hidden = !catalog;
    byId('orders-view').hidden = view !== 'orders';
    customersView.hidden = view !== 'customers';
    byId('exchange-rate-view').hidden = view !== 'exchange-rate';
    byId('visits-view').hidden = view !== 'visits';
    byId('wheel-view').hidden = view !== 'wheel';
    document.body.dataset.page = view;
    const { label, title = label, intro = '' } = views[view];
    byId('page-title').textContent = title;
    byId('page-crumb').textContent = label;
    byId('catalog-stats').hidden = !catalog;
    byId('page-intro').textContent = intro;
    byId('page-intro').hidden = !intro;
    document.title = `${label} · Barrak Admin`;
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
    if (view === 'customers') loadCustomerDirectory();
    if (view === 'visits') barrakVisits.load();
    if (view === 'wheel') barrakWheelAdmin.load();
    if (view === 'exchange-rate') {
      renderExchangeRate();
      if (state.loaded) refreshOrders();
    }
  }

  function fillCategories() {
    category.fill(adminCategories().filter(entry => !categoryLayout.hidden.includes(entry.id)));
    byId('item-count').textContent = number.format(state.catalog.length);
    byId('category-count').textContent = number.format(state.categories.length);
  }

  function adminCategories() {
    const positions = new Map(categoryLayout.order.map((id, index) => [id, index]));
    return [...state.categories].sort((a, b) =>
      (positions.get(a.id) ?? positions.size) - (positions.get(b.id) ?? positions.size));
  }

  function readCategoryLayout() {
    try {
      const saved = JSON.parse(localStorage.getItem(categoryLayoutKey));
      if (Array.isArray(saved?.order) && Array.isArray(saved.hidden)) categoryLayout = saved;
    } catch {
      // The current layout still works when browser storage is unavailable.
    }
  }

  function saveCategoryLayout(label) {
    const rows = Array.from(categoryLayoutList.querySelectorAll('[data-category-id]'));
    categoryLayout = {
      order: rows.map(row => row.dataset.categoryId),
      hidden: rows.filter(row => !row.querySelector('input').checked).map(row => row.dataset.categoryId)
    };
    let feedback = label;
    try {
      localStorage.setItem(categoryLayoutKey, JSON.stringify(categoryLayout));
    } catch {
      feedback += ' Browser storage is unavailable.';
    }
    byId('category-layout-status').textContent = feedback;
    fillCategories();
    state.page = 1;
    renderCatalog();
  }

  function renderCategoryLayout() {
    while (categoryLayoutList.children.length > 1) categoryLayoutList.lastElementChild.remove();
    byId('category-layout-status').textContent = '';
    for (const entry of adminCategories()) {
      const row = make('li', 'category-layout-row');
      row.dataset.categoryId = entry.id;
      const handle = make('span', 'category-drag-handle', '⠿');
      handle.tabIndex = 0;
      handle.setAttribute('role', 'group');
      handle.setAttribute('aria-label', `Reorder ${entry.name} with Up or Down`);
      handle.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown');
      handle.addEventListener('keydown', event => {
        if (categoryDrag || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const up = event.key === 'ArrowUp';
        const neighbor = up ? row.previousElementSibling : row.nextElementSibling;
        if (!neighbor?.dataset.categoryId) return;
        if (up) neighbor.before(row);
        else neighbor.after(row);
        saveCategoryLayout(`Moved ${entry.name} ${up ? 'up' : 'down'}.`);
        handle.focus();
      });
      const name = make('strong', 'category-layout-name', entry.name);
      name.dir = 'auto';
      const visibility = make('label', 'category-layout-visibility');
      const shown = make('input', 'form-check-input mt-0');
      shown.type = 'checkbox';
      shown.checked = !categoryLayout.hidden.includes(entry.id);
      shown.setAttribute('aria-label', `Show ${entry.name} in your catalog filters`);
      shown.addEventListener('change', () => saveCategoryLayout(`${entry.name} ${shown.checked ? 'shown' : 'hidden'}.`));
      visibility.append(shown, make('span', '', 'Show'));
      row.append(handle, name, visibility);
      categoryLayoutList.append(row);
    }
  }

  function placeDraggedCategory() {
    const { row, y } = categoryDrag;
    const target = Array.from(categoryLayoutList.querySelectorAll('[data-category-id]'))
      .find(entry => {
        if (entry === row) return false;
        const rect = entry.getBoundingClientRect();
        return y < rect.top + rect.height / 2;
      }) || null;
    if (target !== row.nextElementSibling) categoryLayoutList.insertBefore(row, target);
  }

  function moveCategoryDrag() {
    const { y } = categoryDrag;
    const bounds = categoryLayoutBody.getBoundingClientRect();
    if (y < bounds.top + 30) categoryLayoutBody.scrollTop -= 10;
    else if (y > bounds.bottom - 30) categoryLayoutBody.scrollTop += 10;
    placeDraggedCategory();
    categoryDrag.frame = requestAnimationFrame(moveCategoryDrag);
  }

  function finishCategoryDrag(commit) {
    if (!categoryDrag) return;
    const { row, next, frame, pointer } = categoryDrag;
    categoryDrag = undefined;
    cancelAnimationFrame(frame);
    if (categoryLayoutList.hasPointerCapture(pointer)) categoryLayoutList.releasePointerCapture(pointer);
    row.classList.remove('category-dragging');
    if (row.nextElementSibling === next) return;
    if (commit) saveCategoryLayout(`Moved ${row.querySelector('.category-layout-name').textContent}.`);
    else categoryLayoutList.insertBefore(row, next);
  }

  readCategoryLayout();
  arrangeCategories.addEventListener('click', () => {
    renderCategoryLayout();
    categoryLayoutModal.show(catalogSettings);
  });
  categoryLayoutDialog.addEventListener('hide.bs.modal', () => finishCategoryDrag(false));
  categoryLayoutDialog.addEventListener('hidden.bs.modal', () => catalogSettings.focus());
  categoryLayoutList.addEventListener('pointerdown', event => {
    const row = event.target.closest('.category-drag-handle')?.closest('li');
    if (!row || categoryDrag || event.button !== 0) return;
    event.preventDefault();
    categoryLayoutList.setPointerCapture(event.pointerId);
    row.classList.add('category-dragging');
    categoryDrag = { row, next: row.nextElementSibling, pointer: event.pointerId, y: event.clientY };
    categoryDrag.frame = requestAnimationFrame(moveCategoryDrag);
  });
  categoryLayoutList.addEventListener('pointermove', event => {
    if (categoryDrag?.pointer === event.pointerId) categoryDrag.y = event.clientY;
  });
  categoryLayoutList.addEventListener('pointerup', event => {
    if (categoryDrag?.pointer !== event.pointerId) return;
    categoryDrag.y = event.clientY;
    placeDraggedCategory();
    finishCategoryDrag(true);
  });
  categoryLayoutList.addEventListener('lostpointercapture', event => {
    if (categoryDrag?.pointer === event.pointerId) finishCategoryDrag(false);
  });

  function customCategory() {
    return state.categories.find(entry => BARRAK.customCategory(entry.name));
  }

  function categoryOptions(categories = state.categories) {
    return categories.map(entry => new Option(entry.staffOnly ? `${entry.name} · Staff only` : entry.name, entry.id));
  }

  function replaceCatalog(result) {
    state.catalog = result.items;
    state.categories = result.categories;
    if (!state.categories.some(entry => entry.id === category.value)) category.select('');
    fillCategories();
    renderCatalog();
    renderDraft();
  }

  function makeItemCard(item) {
    const card = byId('item-template').content.firstElementChild.cloneNode(true);
    const photo = card.querySelector('.item-photo');
    const edit = card.querySelector('.item-edit');
    edit.dataset.itemId = item.id;
    edit.setAttribute('aria-label', `Edit ${item.name}, item ${item.id}`);
    edit.addEventListener('click', () => openItemEdit(item, card.querySelector('.product-photo'), edit));
    if (hasPhoto(item.imageUrl)) {
      photo.dataset.photoReference = item.imageUrl;
      photoObserver.observe(photo);
    }
    card.querySelector('.item-category').textContent = item.categoryName;
    card.querySelector('.item-name').textContent = item.name;
    card.querySelector('.item-code').textContent = `#${item.id}`;
    card.querySelector('.item-hidden').hidden = !item.hidden;
    barrakCatalog.showPrice(card, item, state.exchangeRate);
    const add = card.querySelector('.item-add');
    add.dataset.itemId = item.id;
    const quantity = state.draft.get(item.id)?.quantity;
    add.querySelector('span').textContent = quantity ? `Add · ${number.format(quantity)}` : 'Add';
    add.setAttribute('aria-label', `Add ${item.name} to order`);
    add.addEventListener('click', () => changeQuantity(item, 1));
    add.disabled = state.saving || state.loading || quantity >= quantityLimit || item.hidden || !BARRAK.hasPrice(item);
    const photoAdd = card.querySelector('.item-photo-add');
    photoAdd.setAttribute('aria-label', `Add ${item.name} from photo`);
    photoAdd.disabled = add.disabled;
    photoAdd.addEventListener('click', () => changeQuantity(item, 1));
    return card;
  }

  function catalogPageSize() {
    if (!grid.clientWidth) return pageSize;
    const columns = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length;
    return rowsPerPage * columns;
  }

  function renderCatalog(revealItemId) {
    const firstItem = (state.page - 1) * pageSize;
    pageSize = catalogPageSize();
    state.page = Math.floor(firstItem / pageSize) + 1;
    const searchValue = search.value.trim().toLocaleLowerCase();
    const byItemId = searchValue.startsWith('#');
    const query = byItemId ? searchValue.slice(1).trim() : searchValue;
    const filtered = state.catalog.filter(item =>
      (!catalogVisibility.value || Boolean(item.hidden) === (catalogVisibility.value === 'hidden')) &&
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
    if (state.saving || (change > 0 && (state.loading || item.hidden))) return;
    const current = state.draft.get(item.id)?.quantity || 0;
    const quantity = current + change;
    if (quantity > quantityLimit) {
      announce(`The maximum quantity per item is ${quantityLimit}.`);
      return;
    }
    const line = state.draft.get(item.id) || { itemId: item.id, name: item.name };
    if (quantity > 0) state.draft.set(item.id, { ...line, quantity });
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
    const item = line.custom ? { id: line.itemId, name: line.name } : state.catalog.find(entry => entry.id === line.itemId);
    const button = make('button', 'btn btn-icon');
    button.type = 'button';
    button.dataset.id = line.itemId;
    button.dataset.change = change;
    button.disabled = state.saving || (increase && (state.loading || !item || item.hidden || line.quantity >= quantityLimit));
    button.setAttribute('aria-label', `${increase ? 'Add one' : 'Remove one'} ${line.name}`);
    const icon = make('i', increase ? 'bi bi-plus' : 'bi bi-dash');
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
    button.addEventListener('click', () => changeQuantity(item || { id: line.itemId, name: line.name }, change, true));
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
      entry.append(lineLabel(line, 'text-small order-line-name'), controls);
      return entry;
    }));
    const total = renderSaleTotal(lines);
    list.hidden = !quantity;
    byId('order-empty').hidden = Boolean(quantity);
    byId('order-quantity').textContent = number.format(quantity);
    byId('mobile-quantity').textContent = quantity
      ? `${itemCount(quantity)} · ${byId('order-total').textContent}` : '';
    byId('view-order').hidden = !quantity;
    const canAdd = !state.saving && !state.loading;
    byId('save-order').disabled = !quantity || !canAdd || total.unpriced > 0 || total.unavailable > 0;
    const pricedIds = new Set(state.catalog.filter(item => !item.hidden && BARRAK.hasPrice(item)).map(item => item.id));
    grid.querySelectorAll('.item-add').forEach(button => {
      const quantity = state.draft.get(button.dataset.itemId)?.quantity;
      button.querySelector('span').textContent = quantity ? `Add · ${number.format(quantity)}` : 'Add';
      button.disabled = !canAdd || quantity >= quantityLimit || !pricedIds.has(button.dataset.itemId);
      button.closest('.item-card').querySelector('.item-photo-add').disabled = button.disabled;
    });
    byId('new-order').disabled = !state.loaded || state.saving;
    byId('add-custom-item').disabled = !state.loaded || !canAdd;
    byId('new-order').querySelector('span').textContent = quantity ? 'Current order' : 'New order';
  }

  function lineLabel(line, classes = '') {
    const label = make('span', classes, line.name);
    if (line.custom) {
      const note = [`Custom · ${usdMoney.format(line.price)} each`, line.details, line.photo ? 'Photo attached' : ''].filter(Boolean).join(' · ');
      label.append(make('span', 'd-block text-small text-muted-brand fw-normal', note));
      if (line.photoRef) {
        const photo = make('img', 'order-line-photo');
        photo.alt = `Photo of ${line.name}`;
        photo.hidden = true;
        photo.addEventListener('load', () => { photo.hidden = false; }, { once: true });
        data.photoSource(line.photoRef).then(source => { photo.src = source; }).catch(() => {});
        label.append(photo);
      }
    } else if (BARRAK.hasPrice(line)) {
      label.append(make('span', 'd-block text-small text-muted-brand fw-normal', `${usdMoney.format(line.price)} each`));
    }
    return label;
  }

  // One LBP rate for custom prices: the saved shop rate, or the catalog's rate when every item shares one.
  function shopRate() {
    return state.exchangeRate ?? BARRAK.catalogRate(state.catalog);
  }

  function saleTotal(lines, saved = false) {
    const catalog = saved ? null : new Map(state.catalog.map(item => [item.id, item]));
    let cents = 0;
    let lbp = 0;
    let lbpKnown = true;
    let unpriced = 0;
    let unavailable = 0;
    for (const line of lines) {
      const item = saved || line.custom ? line : catalog.get(line.itemId);
      if (!saved && !line.custom && (!item || item.hidden)) {
        unavailable += line.quantity;
        continue;
      }
      if (!BARRAK.hasPrice(item)) {
        unpriced += line.quantity;
        continue;
      }
      cents += Math.round(item.price * 100) * line.quantity;
      const rate = saved ? item.lbpPerUsd : state.exchangeRate ?? (line.custom ? shopRate() : item.lbpPerUsd);
      if (rate > 0) lbp += item.price * line.quantity * rate;
      else lbpKnown = false;
    }
    return { usd: cents / 100, lbp: lbpKnown ? Math.round(lbp) : null, unpriced, unavailable };
  }

  function renderSaleTotal(lines) {
    const total = saleTotal(lines);
    byId('order-total-row').hidden = !lines.length;
    byId('order-total').textContent = usdMoney.format(total.usd);
    byId('order-total-lbp').textContent = [
      total.lbp !== null && total.usd ? lbpMoney.format(total.lbp) : '',
      total.unpriced ? `Remove ${itemCount(total.unpriced)} without a price before completing the sale.` : '',
      total.unavailable ? `Remove ${itemCount(total.unavailable)} that are unavailable before completing the sale.` : ''
    ].filter(Boolean).join(' · ');
    return total;
  }

  function openCustomItem() {
    if (byId('add-custom-item').disabled) return;
    customItemForm.reset();
    message('custom-item-error');
    showCustomItemRate();
    customItemModal.show();
  }

  function showCustomItemRate() {
    const price = customItemPrice.valueAsNumber;
    const rate = shopRate();
    byId('custom-item-lbp').textContent = price > 0 && rate > 0 ? lbpMoney.format(Math.round(price * rate)) : '';
  }

  async function addCustomItem(event) {
    event.preventDefault();
    if (state.saving || state.loading || saveCustomItem.disabled) return;
    message('custom-item-error');
    let line;
    try {
      if (Array.from(state.draft.values()).filter(line => line.custom).length >= BARRAK.maxCustomLines) {
        throw new Error(`A sale can have up to ${BARRAK.maxCustomLines} custom items.`);
      }
      line = {
        ...BARRAK.customItem({
          itemId: `custom-${crypto.randomUUID()}`,
          name: customItemName.value,
          details: customItemDetails.value,
          price: customItemPrice.valueAsNumber
        }),
        quantity: 1
      };
    } catch (error) {
      message('custom-item-error', errorText(error));
      return;
    }
    const file = customItemPhoto.files[0];
    if (file) {
      const controls = [customItemName, customItemDetails, customItemPrice, customItemPhoto, saveCustomItem];
      controls.forEach(control => { control.disabled = true; });
      saveCustomItem.textContent = 'Preparing photo…';
      try {
        line.photo = await data.prepareOneOffPhoto(file);
      } catch (error) {
        message('custom-item-error', errorText(error));
        return;
      } finally {
        controls.forEach(control => { control.disabled = false; });
        saveCustomItem.textContent = 'Add to sale';
      }
    }
    state.draft.set(line.itemId, line);
    state.requestId = null;
    message('order-message');
    renderDraft();
    announce(`${line.name} added, ${usdMoney.format(line.price)}.`);
    customItemAdded = true;
    customItemModal.hide();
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
    for (const button of [completeOrderButton, cancelOrderButton, deleteOrderButton, confirmOrderButton, backToOrderButton, addOrderPoints, editOrderButton]) {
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

  function renderOrderDetails(order) {
    state.activeOrder = order;
    byId('order-modal-title').textContent = `Order ${orderCode(order)}`;
    const points = order.kind === 'reward'
      ? ` · ${number.format(order.pointsSpent)} points redeemed`
      : pickupEditable(order) ? ` · ${number.format(order.pointsEarned ?? 0)} pending points` : '';
    byId('order-meta').textContent = `${date.format(new Date(order.savedAt))} · ${orderType(order)} · ${orderStatus(order)}${points}`;
    message('order-customer', order.customerPhone ? [order.customerName, order.customerPhone].filter(Boolean).join(' · ') : '');
    byId('order-detail-lines').replaceChildren(...order.lines.map(line => {
      const row = make('li', 'list-group-item d-flex justify-content-between gap-3');
      row.append(lineLabel(line), make('strong', '', `×${line.quantity}`));
      return row;
    }));
    const total = saleTotal(order.lines, true);
    message('order-detail-total', order.lines.length && !total.unpriced ?
      ['Order total', usdMoney.format(total.usd), total.lbp === null ? '' : lbpMoney.format(total.lbp)].filter(Boolean).join(' · ') : '');
    const next = nextStatus(order);
    completeOrderButton.hidden = !next;
    cancelOrderButton.hidden = !orderActive(order);
    addOrderPoints.hidden = !canCreditSale(order);
    editOrderButton.hidden = !pickupEditable(order);
    completeOrderButton.textContent = nextOrderLabel(order);
  }

  function openOrder(order, trigger) {
    closeOrderEditor();
    renderOrderDetails(order);
    disableOrderActions(true);
    message('order-saved');
    orderModal.show(trigger);
  }

  function closeOrderEditor() {
    orderEdit = undefined;
    replaceLineId = undefined;
    editOrderForm.hidden = true;
    byId('edit-order-actions').hidden = true;
    byId('order-details-pricing').hidden = false;
    showOrderConfirmation();
  }

  function startOrderEdit() {
    const order = state.activeOrder;
    if (orderChangePending || !pickupEditable(order)) return;
    orderEdit = new Map(order.lines.map(line => [line.itemId, { ...line }]));
    byId('order-actions').hidden = true;
    byId('order-details-pricing').hidden = true;
    editOrderForm.hidden = false;
    byId('edit-order-actions').hidden = false;
    byId('edit-ready-note').hidden = order.status !== 'Ready';
    message('status-error');
    message('order-saved');
    editItemSearch.value = '';
    editItemFilter.replaceChildren(new Option('All categories', ''), ...categoryOptions());
    renderOrderEdit();
    editItemSearch.focus();
  }

  function renderEditItemResults() {
    if (!orderEdit) return;
    const replacement = orderEdit.get(replaceLineId);
    byId('edit-item-search-label').textContent = replacement ? `Replace ${replacement.name}` : 'Find an item';
    byId('cancel-replacement').hidden = !replacement;
    const query = editItemSearch.value.trim().toLocaleLowerCase().replace(/^#/, '');
    const choices = state.catalog.filter(item => !item.hidden && BARRAK.hasPrice(item) && !orderEdit.has(item.id) &&
      (!editItemFilter.value || item.categoryId === editItemFilter.value) &&
      query.split(/\s+/).every(word => [item.name, item.secondName, item.categoryName, item.id].some(value => value?.toLocaleLowerCase().includes(word))));
    const shown = choices.slice(0, 8);
    byId('edit-item-count').textContent = choices.length > shown.length
      ? `${shown.length} of ${choices.length} results. Search to narrow the list.`
      : choices.length ? `${choices.length} matching items` : 'No matching items';
    editItemResults.replaceChildren(...shown.map(item => {
      const button = make('button', 'list-group-item list-group-item-action edit-item-result');
      button.type = 'button';
      const details = make('span', 'edit-item-result-details');
      details.append(make('strong', 'text-small', item.name),
        make('span', 'text-small text-muted-brand', `${item.categoryName} · #${item.id} · ${usdMoney.format(item.price)}`));
      button.append(details, make('span', 'text-small fw-bold', replacement ? 'Replace' : 'Add'));
      button.addEventListener('click', () => {
        if (orderChangePending) return;
        const quantity = replacement ? replacement.quantity : 1;
        if (replacement) orderEdit.delete(replacement.itemId);
        orderEdit.set(item.id, { itemId: item.id, name: item.name, price: item.price, currency: item.currency, quantity });
        replaceLineId = undefined;
        editItemSearch.value = '';
        renderOrderEdit();
        editItemSearch.focus();
      });
      return button;
    }));
  }

  function showEditPoints() {
    const lines = [...orderEdit.values()];
    const valid = lines.length > 0 && lines.every(line =>
      Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= editableQuantityLimit(line));
    saveOrderEdit.disabled = orderChangePending || !valid;
    message('edit-order-points', valid ? `${number.format(earnedPoints(lines))} pending points after saving` :
      lines.length ? '' : 'Add at least one item, or discard changes to cancel the order.');
  }

  function editableQuantityLimit(line) {
    return state.catalog.some(item => item.id === line.itemId && !item.hidden) ? quantityLimit
      : state.activeOrder.lines.find(item => item.itemId === line.itemId)?.quantity || 0;
  }

  function renderOrderEdit() {
    editOrderItems.replaceChildren(...Array.from(orderEdit.values(), line => {
      const row = make('li', 'list-group-item edit-order-line d-flex align-items-center justify-content-between gap-2 px-0');
      const controls = make('div', 'd-flex align-items-center gap-2 flex-shrink-0');
      const quantity = make('input', 'form-control edit-line-quantity');
      quantity.type = 'number';
      quantity.inputMode = 'numeric';
      quantity.min = 1;
      quantity.max = editableQuantityLimit(line);
      quantity.required = true;
      quantity.value = line.quantity;
      quantity.setAttribute('aria-label', `Quantity for ${line.name}`);
      quantity.addEventListener('input', () => {
        line.quantity = quantity.valueAsNumber;
        showEditPoints();
      });
      const remove = make('button', 'btn btn-soft', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${line.name}`);
      remove.addEventListener('click', () => {
        orderEdit.delete(line.itemId);
        if (replaceLineId === line.itemId) replaceLineId = undefined;
        renderOrderEdit();
        editItemSearch.focus();
      });
      const replace = make('button', 'btn btn-soft', 'Replace');
      replace.type = 'button';
      replace.setAttribute('aria-label', `Replace ${line.name}`);
      replace.addEventListener('click', () => {
        replaceLineId = line.itemId;
        editItemSearch.value = '';
        editItemFilter.value = '';
        renderEditItemResults();
        editItemSearch.focus();
        editItemSearch.scrollIntoView({ block: 'nearest' });
      });
      controls.append(quantity, replace, remove);
      row.append(make('span', 'text-small', line.name), controls);
      return row;
    }));
    renderEditItemResults();
    showEditPoints();
  }

  async function saveEditedOrder(event) {
    event.preventDefault();
    if (!orderEdit || saveOrderEdit.disabled || orderChangePending) return;
    const order = state.activeOrder;
    const lines = Array.from(orderEdit.values(), ({ itemId, quantity }) => ({ itemId, quantity }));
    orderChangePending = true;
    const controls = [...editOrderForm.querySelectorAll('input, select, button'), discardOrderEdit, saveOrderEdit];
    controls.forEach(control => { control.disabled = true; });
    saveOrderEdit.textContent = 'Saving…';
    message('status-error');
    let edited;
    try {
      edited = await data.editPickupOrder(order.id, { lines, updatedAt: orderRevision(order) });
      replaceOrder(edited);
    } catch (error) {
      message('status-error', errorText(error));
    } finally {
      orderChangePending = false;
      saveOrderEdit.textContent = 'Save changes';
      controls.forEach(control => { control.disabled = false; });
      showEditPoints();
    }
    if (edited) {
      closeOrderEditor();
      renderOrderDetails(edited);
      message('order-saved', order.status === 'Ready' && edited.status === 'Preparing'
        ? 'Changes saved. The pickup is back in Preparing.' : 'Changes saved.');
      editOrderButton.focus();
    } else {
      refreshOrders();
    }
  }

  function canCreditSale(order) {
    return order && (!order.kind || order.kind === 'counter') && order.status === 'Completed' && !order.customerPhone &&
      order.customerName !== BARRAK.deletedCustomer;
  }

  function nextOrderLabel(order) {
    const completion = ['customer', 'reward'].includes(order.kind) ? 'Mark collected' : 'Mark completed';
    return { Preparing: 'Start preparing', Ready: 'Mark ready', Completed: completion }[nextStatus(order)] || '';
  }

  function renderOrders() {
    const group = order => orderActive(order) ? order.status : 'History';
    const counts = new Map();
    for (const order of state.orders) counts.set(group(order), (counts.get(group(order)) || 0) + 1);
    orderFilters.fill([
      { id: 'Open', name: `New (${counts.get('Open') || 0})` },
      { id: 'Preparing', name: `Preparing (${counts.get('Preparing') || 0})` },
      { id: 'Ready', name: `Ready (${counts.get('Ready') || 0})` },
      { id: 'History', name: 'History' }
    ], 'All orders');
    const visible = state.orders.filter(order => !orderFilters.value || group(order) === orderFilters.value);
    const rows = visible.map(order => {
      const row = make('tr');
      const cell = make('th', 'cell-code', orderCode(order));
      cell.scope = 'row';
      const statusCell = make('td', 'cell-status');
      const customerCell = make('td', 'cell-customer', order.customerName || (order.customerPhone ? 'Customer' : 'Guest'));
      if (order.customerPhone) customerCell.append(make('span', 'd-block text-small text-muted-brand', order.customerPhone));
      const tone = order.status === 'Completed' ? 'tone-sage' : order.status === 'Cancelled' ? 'tone-cream' : 'tone-red';
      statusCell.append(make('span', `order-status text-small ${tone}`, orderStatus(order)));
      const actionCell = make('td', 'text-end order-row-actions cell-actions');
      const view = make('button', 'btn btn-soft', 'View');
      view.type = 'button';
      view.dataset.orderId = order.id;
      view.setAttribute('aria-label', `View order ${orderCode(order)}`);
      view.addEventListener('click', () => openOrder(order, view));
      const action = nextStatus(order);
      if (action) {
        const advance = make('button', 'btn btn-brand queue-advance', nextOrderLabel(order));
        advance.type = 'button';
        advance.disabled = orderChangePending;
        advance.addEventListener('click', () => applyOrderAction('complete', order));
        actionCell.append(advance);
      }
      actionCell.append(view);
      const quantity = totalQuantity(order.lines);
      const quantityCell = make('td', 'cell-quantity', number.format(quantity));
      quantityCell.dataset.unit = quantity === 1 ? 'item' : 'items';
      row.append(cell, make('td', 'cell-type', orderType(order)), customerCell, make('td', 'cell-time', date.format(new Date(order.savedAt))),
        quantityCell, statusCell, actionCell);
      return row;
    });
    const active = state.orders.filter(orderActive).length;
    for (const badge of document.querySelectorAll('.nav-count')) {
      badge.hidden = !active;
      badge.querySelector('.nav-count-number').textContent = number.format(active);
    }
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
    const rateVersion = exchangeRateVersion;
    const pickupVersion = pickupOrderingVersion;
    // The last dashboard seen on this device shows straight away and stays usable while the latest one loads.
    const saved = !state.loaded && data.savedDashboard();
    if (saved) {
      showDashboardData(saved);
      setPickupOrdering(saved.pickupOrdering);
    }
    const version = queueVersion;
    state.loading = !saved;
    byId('refresh').disabled = true;
    addItemButton.disabled = createCustomItemButton.disabled = true;
    byId('catalog-view').setAttribute('aria-busy', 'true');
    renderDraft();
    renderExchangeRate();
    message('load-error');
    try {
      const result = await data.load();
      const orders = version === queueVersion && !orderChangePending ? result.orders : state.orders;
      const exchangeRate = rateVersion === exchangeRateVersion ? result.exchangeRate : undefined;
      showDashboardData({ ...result, orders, exchangeRate });
      if (!savingPickupOrdering && pickupVersion === pickupOrderingVersion) setPickupOrdering(result.pickupOrdering);
      announce('Data loaded.');
    } catch (error) {
      message('load-error', errorText(error));
      if (!state.loaded) {
        byId('results-count').textContent = 'Menu unavailable';
        byId('orders-count').textContent = 'Orders unavailable';
        byId('catalog-loading')?.setAttribute('hidden', '');
      }
    } finally {
      state.loading = false;
      byId('refresh').disabled = false;
      addItemButton.disabled = !state.loaded || !state.categories.length;
      createCustomItemButton.disabled = !state.loaded;
      byId('catalog-view').setAttribute('aria-busy', 'false');
      renderDraft();
      renderExchangeRate();
    }
  }

  function showDashboardData({ items, categories, orders, exchangeRate }) {
    state.catalog = items;
    state.categories = categories;
    state.orders = orders;
    setDisplayedExchangeRate(exchangeRate);
    state.loaded = true;
    for (const control of [search, sort, catalogVisibility, catalogSettings, manageCategories, arrangeCategories, managePickupOrdering]) {
      control.disabled = false;
    }
    byId('catalog-loading')?.setAttribute('hidden', '');
    fillCategories();
    renderCatalog();
    renderOrders();
  }

  function setPickupOrdering(settings) {
    if (typeof settings?.paused !== 'boolean') return;
    pickupOrdering = settings;
    renderPickupOrdering();
  }

  function renderPickupOrdering() {
    let caption = 'Online ordering settings are unavailable.';
    if (pickupOrdering?.paused) caption = 'Online orders paused';
    else if (pickupOrdering) caption = data.pickupClosure(false) ? 'Outside pickup hours' : 'Accepting pickup orders';
    const status = byId('pickup-ordering-status');
    if (status.textContent !== caption) status.textContent = caption;
    managePickupOrdering.textContent = pickupOrdering?.paused ? 'Online ordering · Paused' : 'Online ordering';
    pickupOrderingButton.disabled = !pickupOrdering || savingPickupOrdering;
    pickupOrderingButton.textContent = savingPickupOrdering ? 'Saving…'
      : pickupOrdering?.paused ? 'Resume online orders' : 'Pause online orders';
  }

  async function togglePickupOrdering() {
    if (pickupOrderingButton.disabled) return;
    savingPickupOrdering = true;
    message('pickup-ordering-feedback');
    renderPickupOrdering();
    try {
      setPickupOrdering(await data.savePickupOrdering(!pickupOrdering.paused));
    } catch (error) {
      message('pickup-ordering-feedback', errorText(error));
    } finally {
      pickupOrderingVersion += 1;
      savingPickupOrdering = false;
      renderPickupOrdering();
      pickupOrderingButton.focus();
    }
  }

  function setDisplayedExchangeRate(rate) {
    if (rate === undefined || rate === state.exchangeRate) return false;
    state.exchangeRate = rate;
    exchangeRateVersion += 1;
    renderSaleTotal(Array.from(state.draft.values()));
    showCustomItemRate();
    return true;
  }

  function renderExchangeRate() {
    const itemRates = new Set(state.catalog.filter(item => item.currency === 'USD').map(item => item.lbpPerUsd));
    const rate = state.exchangeRate ?? (itemRates.size === 1 ? itemRates.values().next().value : null);
    let caption = state.loading ? 'Loading…' : 'No rate set';
    if (rate) caption = `1 USD = ${rateNumber.format(rate)} LBP`;
    else if (itemRates.size > 1) caption = 'Rates vary by item';
    const current = byId('current-exchange-rate');
    if (current.textContent !== caption) current.textContent = caption;
    if (!exchangeRateDraft) exchangeRateInput.value = rate ?? '';
    exchangeRateInput.disabled = saveExchangeRateButton.disabled = !state.loaded || state.loading || savingExchangeRate;
    saveExchangeRateButton.textContent = savingExchangeRate ? 'Saving…' : 'Save exchange rate';
  }

  async function saveExchangeRate(event) {
    event.preventDefault();
    if (saveExchangeRateButton.disabled) return;
    const rate = exchangeRateInput.valueAsNumber;
    const expected = exchangeRateDraft ? exchangeRateDraft.expected : state.exchangeRate;
    savingExchangeRate = true;
    renderExchangeRate();
    message('exchange-rate-feedback');
    let saved = false;
    try {
      BARRAK.validateExchangeRateChange(rate, state.exchangeRate, expected);
      setDisplayedExchangeRate(await data.saveExchangeRate(rate, expected));
      renderCatalog();
      message('exchange-rate-feedback', `Saved 1 USD = ${rateNumber.format(rate)} LBP.`);
      saved = true;
    } catch (error) {
      message('exchange-rate-feedback', errorText(error));
    } finally {
      savingExchangeRate = false;
      exchangeRateDraft = undefined;
      renderExchangeRate();
      if (!saved) refreshOrders();
    }
  }

  // The Custom category is created with the first custom item.
  const newCustomCategory = 'new-custom';
  let customCategoryRequestId;

  function openAddItem(custom = null) {
    addItemForm.reset();
    itemRequestId = undefined;
    byId('add-item-title').textContent = custom ? 'Create custom item' : 'Add menu item';
    byId('new-item-custom-help').hidden = !custom;
    message('add-item-error');
    message('item-added');
    newItemCategory.replaceChildren(
      new Option('Choose a category', ''),
      ...categoryOptions(),
      ...(custom && !custom.id ? [new Option('Custom', newCustomCategory)] : [])
    );
    newItemCategory.value = custom ? custom.id || newCustomCategory : category.value;
    newItemCategory.disabled = Boolean(custom);
    addItemModal.show(catalogSettings);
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
    const controls = [newItemName, newItemCategory, newItemPrice, newItemHidden, newItemPhoto, newItemNotes, saveItemButton]
      .filter(control => !control.disabled);
    const request = { requestId: itemRequestId, name, categoryId: newItemCategory.value,
      price: newItemPrice.valueAsNumber, notes: newItemNotes.value, hidden: newItemHidden.checked };
    const file = newItemPhoto.files[0];
    controls.forEach(control => { control.disabled = true; });
    saveItemButton.textContent = 'Saving…';
    message('add-item-error');
    let result;
    try {
      if (request.categoryId === newCustomCategory) {
        if (!customCategory()) {
          customCategoryRequestId ??= crypto.randomUUID();
          state.categories = (await data.saveCatalogCategory({ name: 'Custom', staffOnly: false, requestId: customCategoryRequestId })).categories;
        }
        request.categoryId = customCategory().id;
      }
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
    catalogVisibility.value = item.hidden ? 'hidden' : '';
    category.select(categoryLayout.hidden.includes(item.categoryId) ? '' : item.categoryId);
    renderCatalog(item.id);
    message('item-added', `${item.name} was added to ${item.categoryName}${item.hidden ? ' and saved as hidden' : ''}.`);
    addItemModal.hide();
  }

  function openItemEdit(item, preview, trigger) {
    if (state.loading || state.saving) return;
    const price = BARRAK.hasPrice(item) ? item.price : null;
    itemEdit = { ...item, price, hidden: Boolean(item.hidden), notes: item.notes || '' };
    itemEditForm.reset();
    itemNameInput.value = item.name;
    itemCategoryInput.replaceChildren(...categoryOptions());
    itemCategoryInput.value = item.categoryId;
    itemVisibilityInput.value = item.hidden ? 'hidden' : 'available';
    itemNotesInput.value = itemEdit.notes;
    itemPriceInput.required = price !== null;
    itemPriceInput.value = price === null ? '' : price.toFixed(2);
    byId('photo-item').textContent = item.name;
    byId('photo-item-meta').textContent = `${item.categoryName} · #${item.id}`;
    const currentPhoto = byId('photo-current');
    currentPhoto.hidden = preview.hidden || !preview.src;
    if (currentPhoto.hidden) currentPhoto.removeAttribute('src');
    else currentPhoto.src = preview.src;
    byId('photo-remove-option').hidden = !hasPhoto(item.imageUrl);
    photoRequestId = undefined;
    byId('item-delete-confirmation').hidden = true;
    showChosenPhoto();
    message('edit-item-error');
    itemEditModal.show(trigger);
  }

  function showCategoryEditor(id = '') {
    categoryChoice.replaceChildren(new Option('New category', ''), ...categoryOptions());
    categoryChoice.value = id;
    editingCategory = state.categories.find(entry => entry.id === id);
    categoryNameInput.value = editingCategory?.name || '';
    categoryStaffOnly.checked = Boolean(editingCategory?.staffOnly);
    const custom = BARRAK.customCategory(editingCategory?.name);
    categoryStaffOnly.closest('.form-check').hidden = custom;
    byId('category-visibility-help').textContent = custom
      ? 'Customers see custom items as examples and can’t order them online. Hide an item to keep it private.'
      : 'Use this for items ordered at the counter.';
    const publicCategories = state.categories.filter(entry => barrakCatalog.customerCategory(entry, state.catalog));
    const path = BARRAK.categoryPaths(publicCategories).get(id);
    byId('category-customer-link').hidden = !path;
    categoryLinkUrl.value = path ? new URL(encodeURIComponent(path), data.siteUrl()).href : '';
    message('category-link-copy-status');
    categoryRequestId = undefined;
    byId('delete-category').hidden = !editingCategory;
    byId('category-delete-confirmation').hidden = true;
    saveCategoryButton.textContent = editingCategory ? 'Save category' : 'Add category';
    message('category-feedback');
  }

  async function changeCategory(action) {
    if (savingCategory) return;
    savingCategory = true;
    const controls = [...categoryForm.querySelectorAll('input, select, button')].filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    message('category-feedback');
    try {
      const { catalog, selected, feedback } = await action();
      replaceCatalog(catalog);
      showCategoryEditor(selected);
      message('category-feedback', feedback);
    } catch (error) {
      message('category-feedback', errorText(error));
    } finally {
      controls.forEach(control => { control.disabled = false; });
      savingCategory = false;
    }
  }

  async function saveDraft() {
    if (byId('save-order').disabled) return;
    state.requestId ??= crypto.randomUUID();
    state.saving = true;
    byId('refresh').disabled = true;
    byId('save-order').querySelector('span').textContent = 'Completing…';
    renderDraft();
    message('order-message');
    let completed;
    try {
      const lines = Array.from(state.draft.values(), line => line.custom
        ? { custom: true, itemId: line.itemId, name: line.name, details: line.details, price: line.price, quantity: line.quantity, photo: line.photo }
        : { itemId: line.itemId, quantity: line.quantity });
      const order = await data.completeCounterSale({ id: state.requestId, lines });
      replaceOrder(order);
      state.draft.clear();
      state.requestId = null;
      message('order-message', `Sale ${orderCode(order)} completed.`);
      completed = order;
    } catch (error) {
      message('order-message', errorText(error));
    } finally {
      state.saving = false;
      byId('refresh').disabled = false;
      byId('save-order').querySelector('span').textContent = 'Complete sale';
      renderDraft();
      if (completed && canCreditSale(completed)) openSalePoints(completed);
    }
  }

  function customerName(result, fallback = result.phone) {
    const name = result.profile ? `${result.profile.firstName} ${result.profile.lastName}`.trim() : '';
    return name || fallback;
  }

  function openSalePoints(order) {
    saleForPoints = order;
    salePointsForm.reset();
    salePhone.refresh();
    byId('sale-points-summary').textContent = `Sale ${orderCode(order)} · ${number.format(BARRAK.earnedPoints(order.lines))} points`;
    message('sale-points-error');
    salePointsModal.show();
  }

  async function creditSale(event) {
    event.preventDefault();
    if (!saleForPoints || savingSalePoints) return;
    const order = saleForPoints;
    message('sale-points-error');
    savingSalePoints = true;
    const controls = salePointsForm.querySelectorAll('button, input, select');
    controls.forEach(control => { control.disabled = true; });
    saveSalePoints.textContent = 'Checking…';
    let linked;
    try {
      linked = await data.creditCounterSale(order.id, salePhone.number());
      replaceOrder(linked);
      const holder = [linked.customerName, linked.customerPhone].filter(Boolean).join(' · ');
      const status = `${number.format(linked.pointsEarned)} points credited to ${holder}.`;
      message(byId('orders-view').hidden ? 'order-message' : 'queue-feedback', status);
    } catch (error) {
      message('sale-points-error', errorText(error));
    } finally {
      savingSalePoints = false;
      controls.forEach(control => { control.disabled = false; });
      saveSalePoints.textContent = 'Credit points';
      if (linked) salePointsModal.hide();
      else salePhone.input.select();
    }
  }

  function showRedemptionReview() {
    const pending = redemption && pendingRedemption(redemption.phone)?.id === redemption.id;
    byId('redemption-confirm').hidden = !redemption;
    byId('review-redemption').hidden = Boolean(redemption);
    rewardPoints.disabled = Boolean(redemption);
    byId('edit-redemption').disabled = Boolean(pending) || redeeming;
    byId('confirm-redemption').textContent = pending ? 'Retry redemption' : 'Redeem points';
    byId('redemption-reference').textContent = redemption ? `Code ${redemptionCode(redemption)}` : '';
  }

  function pendingRedemption(phone) {
    try {
      const request = JSON.parse(sessionStorage.getItem(redemptionStorageKey + phone));
      return request?.phone === phone ? request : null;
    } catch {
      return null;
    }
  }

  function rememberRedemption(phone, request) {
    try {
      if (request) sessionStorage.setItem(redemptionStorageKey + phone, JSON.stringify(request));
      else sessionStorage.removeItem(redemptionStorageKey + phone);
    } catch {
      // The open confirmation still retains the request if session storage is unavailable.
    }
  }

  function showLoyaltyCustomer(result) {
    const changedAccount = loyaltyCustomer?.phone !== result.phone || Boolean(loyaltyCustomer?.profile) !== Boolean(result.profile);
    loyaltyCustomer = result;
    if (changedAccount) {
      clearCustomerSetup();
      closeCustomerDelete();
    }
    byId('customer-delete').hidden = !result.profile;
    // With PIN sign-in, customers create their own account and staff only help with a forgotten PIN.
    byId('customer-setup').hidden = !data.live || (data.pinSignIn && !result.profile);
    byId('open-customer-setup').textContent = !result.profile ? 'Set up customer sign-in' : data.pinSignIn ? 'Reset customer PIN' : 'Reset customer password';
    byId('customer-metadata').hidden = false;
    byId('customer-name').textContent = result.profile ? customerName(result, 'Points account') : 'No account for this number';
    byId('customer-number').textContent = result.phone;
    showCustomerStamps(result);
    showCustomerWheel(result);
    const balance = number.format(result.balance);
    if (byId('customer-balance').textContent !== balance) byId('customer-balance').textContent = balance;
    message('customer-pending', result.pending ? `+${number.format(result.pending)} pending points` : '');
    if (result.profile && directoryAccounts?.some(account => account.phone === result.phone)) {
      const { count, stamps, target, ready } = result.visits || {};
      updateCustomerDirectory(directoryAccounts.map(account => account.phone === result.phone ? {
        ...account, count: count ?? account.count, stamps: stamps ?? account.stamps, target: target ?? account.target,
        ready: ready ?? account.ready, balance: result.balance, pending: result.pending
      } : account));
    }
    redemptionForm.hidden = !redemption && (!result.profile || result.balance < 1);
    rewardPoints.max = result.balance;
    renderCustomerOrders(result.orders || []);
    const receipts = result.redemptions || [];
    byId('redemption-history').hidden = !receipts.length;
    byId('redemption-receipts').replaceChildren(...receipts.map(receipt => {
      const row = make('li', 'list-group-item d-flex justify-content-between align-items-center gap-2 px-0');
      const reference = make('div');
      reference.append(make('strong', 'text-small', redemptionCode(receipt)));
      if (receipt.savedAt) reference.append(make('div', 'text-small text-muted-brand', date.format(new Date(receipt.savedAt))));
      row.append(reference, make('span', 'text-small', `−${number.format(receipt.pointsSpent)} points`));
      return row;
    }));
  }

  function showCustomerStamps(result) {
    const visits = result.profile ? result.visits : null;
    byId('customer-stamps').hidden = !visits?.target;
    if (!visits?.target) return;
    byId('customer-stamp-slots').replaceChildren(barrakCatalog.stampSlots(visits, 'compact'));
    byId('customer-stamp-label').textContent = visits.ready
      ? 'Full card · gift ready'
      : `${number.format(visits.stamps)} of ${number.format(visits.target)} stamps`;
    byId('give-stamp-gift').hidden = !visits.ready;
  }

  // The customer's wheel spin and any prize codes they have not collected yet.
  function showCustomerWheel(result) {
    const wheel = result.profile ? result.wheel : null;
    const prizes = wheel?.prizes || [];
    const section = byId('customer-wheel');
    section.hidden = !wheel || (!wheel.open && !wheel.spin && !prizes.length);
    if (section.hidden) return;
    const spin = wheel.spin;
    byId('customer-wheel-status').textContent = !spin ? (wheel.open ? 'Hasn’t spun yet' : 'Wheel is off')
      : !spin.win ? 'Spun · no prize'
      : spin.status === 'Redeemed' ? `Spun · ${spin.prize} given`
      : spin.status === 'Expired' ? `Spun · ${spin.prize} expired`
      : 'Spun · prize to collect';
    byId('customer-wheel-prizes').replaceChildren(...prizes.map(prize => {
      const row = make('li', 'customer-prize');
      const details = make('div', 'customer-prize-details');
      details.append(
        make('strong', 'copy', prize.prize),
        make('span', 'text-small text-muted-brand', `Code ${prize.code} · valid until ${prizeTime.format(new Date(prize.validUntil))}`)
      );
      const give = make('button', 'btn btn-brand', 'Give prize');
      give.type = 'button';
      give.addEventListener('click', () => giveWheelPrize(prize));
      row.append(details, give);
      return row;
    }));
  }

  function giveWheelPrize(prize) {
    const current = loyaltyCustomer;
    if (!current?.profile) return;
    const name = customerName(current, '');
    openCustomerAction(byId('wheel-prize-modal'), () => barrakWheelAdmin.givePrize({ ...prize, phone: current.phone, name }, {
      done: async redeemed => {
        message('customer-feedback', `${redeemed.prize} given to ${name || current.phone}. The code can’t be used again.`);
        try {
          const refreshed = await data.lookupCustomer(current.phone);
          if (loyaltyCustomer?.phone === current.phone) showLoyaltyCustomer(refreshed);
        } catch {
          // The regular lookup refresh shows the given prize shortly.
        }
      }
    }));
  }

  function giveStampGift() {
    const current = loyaltyCustomer;
    if (!current?.profile || !current.visits?.ready) return;
    const name = customerName(current, '');
    openCustomerAction(byId('stamp-gift-modal'), () => barrakVisits.giveGift({ ...current.visits, phone: current.phone, name }, {
      done: async result => {
        message('customer-feedback', `${result.gift} given to ${name || current.phone}. Their stamp card is back to zero.`);
        try {
          const refreshed = await data.lookupCustomer(current.phone);
          if (loyaltyCustomer?.phone === current.phone) showLoyaltyCustomer(refreshed);
        } catch {
          // The regular lookup refresh shows the reset card shortly.
        }
      }
    }));
  }

  function openCustomerAction(dialog, open) {
    if (customerActionOpen || customerAccountBusy()) return;
    customerActionOpen = true;
    const restore = () => {
      customerActionOpen = false;
      if (!customersView.hidden) customerModal.show();
    };
    customerDialog.addEventListener('hidden.bs.modal', () => {
      if (open()) dialog.addEventListener('hidden.bs.modal', restore, { once: true });
      else restore();
    }, { once: true });
    customerModal.hide();
  }

  function renderCustomerOrders(orders) {
    byId('customer-order-history').hidden = false;
    byId('customer-order-history-empty').hidden = orders.length > 0;
    byId('customer-older-orders').hidden = orders.length <= customerHistoryLimit;
    byId('customer-history-orders').replaceChildren(...orders.slice(0, customerHistoryLimit).map(order => {
      const row = make('li', 'list-group-item d-flex justify-content-between align-items-start gap-2 px-0');
      const details = make('div', 'text-break');
      details.append(
        make('h4', 'subtitle mb-1', `${orderType(order)} ${orderCode(order)}`),
        make('p', 'text-small mb-1', order.lines.map(line => `${line.quantity} × ${line.name}`).join(', ')),
        make('p', 'text-small text-muted-brand mb-0', date.format(new Date(order.savedAt)))
      );
      const tone = order.status === 'Completed' ? 'tone-sage' : order.status === 'Cancelled' ? 'tone-cream' : 'tone-red';
      row.append(details, make('span', `order-status text-small ${tone}`, orderStatus(order)));
      return row;
    }));
  }

  function customerIdentity(element, account) {
    const name = make('strong', 'customer-display-name', account.name);
    name.dir = 'auto';
    const phone = make('span', 'customer-display-phone text-small text-muted-brand', account.phone);
    phone.dir = 'ltr';
    element.append(name, phone);
  }

  function updateCustomerDirectory(accounts) {
    const changed = JSON.stringify(directoryAccounts) !== JSON.stringify(accounts);
    directoryAccounts = accounts;
    const status = `${number.format(accounts.length)} ${accounts.length === 1 ? 'customer' : 'customers'}`;
    if (byId('customer-directory-status').textContent !== status) message('customer-directory-status', status);
    message('customer-directory-empty', accounts.length ? '' : 'No customer accounts yet.');
    byId('customer-directory-table').hidden = accounts.length === 0;
    if (!changed) return;
    const rows = document.createDocumentFragment();
    for (const account of accounts) {
      const row = make('tr');
      const identity = make('th', 'cell-customer');
      identity.scope = 'row';
      customerIdentity(identity, account);
      const points = make('td', 'cell-points');
      points.dataset.label = 'Points';
      points.append(make('strong', '', account.balance === undefined ? '—' : number.format(account.balance)));
      if (account.pending) {
        points.append(make('span', 'customer-stat-detail', `+${number.format(account.pending)} pending`));
      }
      const stamps = make('td', 'cell-stamps');
      stamps.dataset.label = 'Stamp card';
      stamps.append(barrakVisits.stampLabel(account));
      const visits = make('td', 'cell-visits', number.format(account.count));
      visits.dataset.label = 'Visits';
      const action = make('td', 'cell-actions');
      const open = make('button', 'btn btn-soft btn-sm', 'View account');
      open.type = 'button';
      open.dataset.customerPhone = account.phone;
      open.setAttribute('aria-label', `View ${account.name} account`);
      open.setAttribute('aria-haspopup', 'dialog');
      open.addEventListener('click', () => {
        customerTrigger = open;
        customerQuery.value = '';
        setCustomerSearchPane(false);
        customerModal.show();
        lookupLoyaltyCustomer(() => account.phone);
      });
      action.append(open);
      row.append(identity, points, stamps, visits, action);
      rows.append(row);
    }
    const focusedPhone = directoryList.contains(document.activeElement) ? document.activeElement.dataset.customerPhone : '';
    directoryList.replaceChildren(rows);
    if (focusedPhone) customerAccountButton(focusedPhone)?.focus({ preventScroll: true });
    if (!customerSearchPanel.hidden && customerDialog.classList.contains('show')) renderCustomerSearch();
  }

  function customerAccountButton(phone) {
    return directoryList.querySelector(`[data-customer-phone="${CSS.escape(phone)}"]`);
  }

  async function loadCustomerDirectory() {
    if (customersView.hidden) return;
    const request = ++directoryRequest;
    if (!directoryAccounts) message('customer-directory-status', 'Loading customers…');
    try {
      const { customers } = await data.loadVisitDashboard(true);
      if (request !== directoryRequest || customersView.hidden) return;
      const hadError = Boolean(directoryError);
      directoryError = '';
      const previous = new Map(directoryAccounts?.map(account => [account.phone, account]));
      // Shop visits can also contain events without a registered profile.
      const accounts = customers.filter(profile => 'firstName' in profile).map(profile => {
        const prior = previous.get(profile.phone);
        return {
          balance: profile.balance ?? prior?.balance,
          pending: profile.pending ?? prior?.pending,
          phone: profile.phone,
          name: customerName({ profile, phone: profile.phone }, 'Customer'),
          count: profile.count, stamps: profile.stamps, target: profile.target, ready: profile.ready
        };
      }).sort((a, b) => a.name.localeCompare(b.name) || a.phone.localeCompare(b.phone));
      updateCustomerDirectory(accounts);
      if (hadError && !customerSearchPanel.hidden) renderCustomerSearch();
    } catch (error) {
      if (request !== directoryRequest || customersView.hidden) return;
      directoryError = errorText(error);
      message('customer-directory-status', directoryAccounts ? 'Could not refresh the customer list.' : directoryError);
      if (!customerSearchPanel.hidden) renderCustomerSearch();
    }
  }

  function renderCustomerSearch() {
    const query = BARRAK.phoneText(customerQuery.value).toLocaleLowerCase();
    const phoneQuery = /^[+\d\s().-]+$/.test(query) ? query.replace(/\D/g, '').replace(/^00/, '') : '';
    const fullPhone = phoneQuery && BARRAK.normalizePhone(query);
    const matches = query && directoryAccounts ? directoryAccounts.filter(account =>
      query.split(/\s+/).every(word => account.name.toLocaleLowerCase().includes(word)) ||
      (phoneQuery && (account.phone === fullPhone || account.phone.includes(phoneQuery)))) : [];
    const count = matches.length ? `${number.format(matches.length)} ${matches.length === 1 ? 'match' : 'matches'}` : 'No matching customers.';
    message('customer-search-status', !directoryAccounts ? (directoryError || 'Loading customers…') : query ? count : '');
    const focusedPhone = customerSearchResults.contains(document.activeElement) ? document.activeElement.dataset.customerPhone : '';
    const rows = document.createDocumentFragment();
    for (const account of matches) {
      const row = make('li', 'list-group-item p-0');
      const open = make('button', 'customer-search-result');
      open.type = 'button';
      open.dataset.customerPhone = account.phone;
      customerIdentity(open, account);
      open.addEventListener('click', () => {
        setCustomerSearchPane(false);
        lookupLoyaltyCustomer(() => account.phone);
      });
      row.append(open);
      rows.append(row);
    }
    customerSearchResults.replaceChildren(rows);
    if (focusedPhone) {
      const replacement = customerSearchResults.querySelector(`[data-customer-phone="${CSS.escape(focusedPhone)}"]`);
      (replacement || customerQuery).focus({ preventScroll: true });
    }
  }

  function setCustomerSearchPane(searching) {
    customerSearchPanel.hidden = !searching;
    customerBackToSearch.hidden = searching;
    byId('customer-modal-title').textContent = searching ? 'Search customers' : 'Customer account';
    byId('customer-modal-body').scrollTop = 0;
    if (searching) renderCustomerSearch();
  }

  function focusCustomerDialog() {
    if (customerSearchPanel.hidden) {
      (loyaltyCustomer ? byId('customer-name') : customerBackToSearch).focus();
    } else {
      customerQuery.focus();
    }
  }

  function cancelCustomerLookup() {
    customerLookupRequest += 1;
    lookupButton.disabled = false;
    clearLoyaltyLookup();
  }

  function customerAccountBusy() {
    return redeeming || deletingCustomer || byId('issue-customer-setup').disabled;
  }

  async function lookupLoyaltyCustomer(getNumber) {
    if (customerAccountBusy()) return;
    cancelCustomerLookup();
    const request = customerLookupRequest;
    lookupButton.disabled = true;
    message('customer-feedback', 'Looking up…');
    try {
      const result = await data.lookupCustomer(getNumber());
      if (request !== customerLookupRequest) return;
      message('customer-feedback');
      const pending = pendingRedemption(result.phone);
      if (pending) {
        const posted = (result.redemptions || []).find(receipt => receipt.id === pending.id);
        if (posted) {
          rememberRedemption(result.phone, null);
          message('customer-feedback', `Redeemed ${number.format(posted.pointsSpent)} points. Code ${redemptionCode(posted)}.`);
        } else {
          redemption = pending;
          rewardPoints.value = pending.points;
          byId('redemption-summary').textContent = `Retry the ${number.format(pending.points)}-point redemption for ${pending.phone} to confirm its result.`;
          showRedemptionReview();
        }
      }
      setCustomerSearchPane(false);
      showLoyaltyCustomer(result);
      if (customerDialog.classList.contains('show')) byId('customer-name').focus();
    } catch (error) {
      if (request === customerLookupRequest) message('customer-feedback', errorText(error));
    } finally {
      if (request === customerLookupRequest) lookupButton.disabled = false;
    }
  }

  async function refreshLoyaltyCustomer() {
    const current = loyaltyCustomer;
    if (!current || !customerDialog.classList.contains('show') || refreshingLoyalty || redemption || customerAccountBusy()) return;
    refreshingLoyalty = true;
    try {
      const result = await data.lookupCustomer(current.phone);
      if (loyaltyCustomer !== current || redemption || redeeming) return;
      if (JSON.stringify(result) !== JSON.stringify(current)) showLoyaltyCustomer(result);
      message('customer-sync-error');
    } catch {
      if (loyaltyCustomer === current) message('customer-sync-error', 'Points could not refresh. Showing the last loaded balance.');
    } finally {
      refreshingLoyalty = false;
    }
  }

  function refreshDashboard() {
    refreshOrders();
    loadCustomerDirectory();
    refreshLoyaltyCustomer();
    barrakVisits.load();
    if (!byId('wheel-view').hidden) barrakWheelAdmin.load();
  }

  function reviewRedemption(event) {
    event.preventDefault();
    if (!loyaltyCustomer || redemption) return;
    const points = rewardPoints.valueAsNumber;
    if (!Number.isSafeInteger(points) || points < 1 || points > loyaltyCustomer.balance) {
      message('customer-feedback', 'Enter a whole number within the available points balance.');
      return;
    }
    redemption = { id: crypto.randomUUID(), phone: loyaltyCustomer.phone, points };
    message('customer-feedback');
    showRedemptionReview();
    byId('redemption-summary').textContent = `Redeem ${number.format(points)} points from ${loyaltyCustomer.phone}? ${number.format(loyaltyCustomer.balance - points)} points will remain.`;
    byId('redemption-summary').focus();
  }

  async function confirmRedemption() {
    if (!redemption || redeeming) return;
    const request = redemption;
    redeeming = true;
    const controls = [
      byId('confirm-redemption'), byId('edit-redemption'),
      lookupPhone.input, lookupPhone.country, lookupButton, customerBackToSearch
    ];
    for (const control of controls) control.disabled = true;
    rememberRedemption(request.phone, request);
    try {
      const receipt = await data.redeemPoints(request);
      rememberRedemption(request.phone, null);
      redemption = undefined;
      showRedemptionReview();
      redemptionForm.reset();
      const previous = (loyaltyCustomer.redemptions || []).filter(entry => entry.id !== receipt.id);
      showLoyaltyCustomer({
        ...loyaltyCustomer, balance: receipt.pointsRemaining, redemptions: [receipt, ...previous].slice(0, 20)
      });
      message('customer-feedback', `Redeemed ${number.format(receipt.pointsSpent)} points. Code ${redemptionCode(receipt)}.`);
    } catch (error) {
      const declined = ['The customer does not have enough available points.',
        'This request has already been used.', 'This redemption was already refunded.'].includes(error.message);
      if (declined) {
        rememberRedemption(request.phone, null);
        redemption = undefined;
        try {
          showLoyaltyCustomer(await data.lookupCustomer(request.phone));
        } catch {
          // The decline can still be displayed if the balance could not be refreshed.
        }
      }
      const feedback = declined ? errorText(error) : 'The result could not be confirmed. Retry this redemption to check it.';
      message('customer-feedback', feedback);
    } finally {
      redeeming = false;
      for (const control of controls) control.disabled = false;
      showRedemptionReview();
    }
  }

  async function refreshOrders() {
    if (refreshingOrders || state.loading || state.saving || orderChangePending || redeeming) return;
    const version = queueVersion;
    const rateVersion = exchangeRateVersion;
    const pickupVersion = pickupOrderingVersion;
    refreshingOrders = true;
    try {
      const { orders, exchangeRate, pickupOrdering: settings } = await data.loadStaffActivity();
      if (!savingPickupOrdering && pickupVersion === pickupOrderingVersion) setPickupOrdering(settings);
      if (!savingExchangeRate && rateVersion === exchangeRateVersion && setDisplayedExchangeRate(exchangeRate)) {
        renderExchangeRate();
        renderCatalog();
      }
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

  // On phones the current order is a bottom sheet; on larger screens it sits beside the menu.
  const orderSheet = window.matchMedia('(max-width: 767.98px)');

  function focusOrder() {
    if (orderSheet.matches) {
      bootstrap.Offcanvas.getOrCreateInstance(byId('order-panel')).show();
      return;
    }
    byId('order-panel').scrollIntoView({ block: 'nearest' });
    byId('order-heading').focus({ preventScroll: true });
  }

  for (const button of document.querySelectorAll('[data-view]')) {
    button.addEventListener('click', () => {
      const changed = document.body.dataset.page !== button.dataset.view;
      showView(button.dataset.view, true);
      if (changed) window.scrollTo({ top: 0 });
    });
  }

  for (const control of [search, sort, catalogVisibility]) {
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
    catalogVisibility.value = '';
    category.select('');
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
  byId('add-custom-item').addEventListener('click', openCustomItem);
  customItemForm.addEventListener('submit', addCustomItem);
  customItemForm.addEventListener('input', () => message('custom-item-error'));
  customItemPrice.addEventListener('input', showCustomItemRate);
  customItemDialog.addEventListener('hide.bs.modal', event => { if (saveCustomItem.disabled) event.preventDefault(); });
  customItemDialog.addEventListener('shown.bs.modal', () => customItemName.focus());
  customItemDialog.addEventListener('hidden.bs.modal', () => {
    if (customItemAdded) byId('save-order').focus();
    else byId('add-custom-item').focus();
    customItemAdded = false;
  });
  salePointsForm.addEventListener('submit', creditSale);
  salePointsDialog.addEventListener('shown.bs.modal', () => salePhone.input.focus());
  salePointsDialog.addEventListener('hide.bs.modal', event => { if (savingSalePoints) event.preventDefault(); });
  salePointsDialog.addEventListener('hidden.bs.modal', () => {
    if (byId('orders-view').hidden) search.focus();
    else {
      const row = byId('orders-rows').querySelector(`[data-order-id="${CSS.escape(saleForPoints.id)}"]`);
      (row || byId('orders-heading')).focus();
    }
    saleForPoints = undefined;
  });
  addOrderPoints.addEventListener('click', () => {
    const order = state.activeOrder;
    if (!canCreditSale(order)) return;
    orderDialog.addEventListener('hidden.bs.modal', () => openSalePoints(order), { once: true });
    orderModal.hide();
  });
  lookupForm.addEventListener('submit', event => {
    event.preventDefault();
    lookupLoyaltyCustomer(lookupPhone.number);
  });
  customerSearchButton.addEventListener('click', () => {
    customerTrigger = customerSearchButton;
    customerQuery.value = '';
    setCustomerSearchPane(true);
    customerModal.show();
  });
  customerBackToSearch.addEventListener('click', () => {
    if (customerAccountBusy()) return;
    cancelCustomerLookup();
    setCustomerSearchPane(true);
    focusCustomerDialog();
  });
  customerQuery.addEventListener('input', renderCustomerSearch);
  customerQuery.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || customerSearchResults.childElementCount !== 1) return;
    event.preventDefault();
    customerSearchResults.querySelector('button').click();
  });
  customerDialog.addEventListener('shown.bs.modal', focusCustomerDialog);
  customerDialog.addEventListener('hide.bs.modal', event => {
    if (customerAccountBusy()) event.preventDefault();
  });
  customerDialog.addEventListener('hidden.bs.modal', () => {
    if (customerActionOpen) return;
    cancelCustomerLookup();
    lookupForm.reset();
    lookupPhone.refresh();
    byId('customer-phone-lookup').open = false;
    if (!customersView.hidden) {
      const trigger = customerTrigger?.isConnected ? customerTrigger :
        customerTrigger?.dataset.customerPhone ? customerAccountButton(customerTrigger.dataset.customerPhone) : null;
      (trigger || customerSearchButton).focus();
    }
    customerTrigger = undefined;
  });
  byId('give-stamp-gift').addEventListener('click', giveStampGift);
  function clearCustomerSetup() {
    byId('customer-setup-confirm').hidden = true;
    byId('open-customer-setup').setAttribute('aria-expanded', 'false');
    message('customer-setup-feedback');
  }

  byId('open-customer-setup').addEventListener('click', event => {
    if (!loyaltyCustomer) return;
    const confirmation = byId('customer-setup-confirm');
    if (!confirmation.hidden) {
      clearCustomerSetup();
      return;
    }
    message('customer-setup-feedback');
    byId('customer-setup-instruction').textContent = `Confirm in person that ${loyaltyCustomer.phone} is the customer’s number. Give the code only to that customer.`;
    confirmation.hidden = false;
    event.currentTarget.setAttribute('aria-expanded', 'true');
    byId('issue-customer-setup').focus();
  });

  byId('issue-customer-setup').addEventListener('click', async event => {
    const button = event.currentTarget;
    if (!loyaltyCustomer || button.disabled) return;
    const { phone, profile } = loyaltyCustomer;
    const matchesLookup = () => customerDialog.classList.contains('show') && loyaltyCustomer?.phone === phone &&
      Boolean(loyaltyCustomer.profile) === Boolean(profile);
    button.disabled = true;
    try {
      const { code, expiresAt } = await data.issueCustomerSetup(phone, profile ? 'reset' : 'create');
      if (!matchesLookup()) return;
      clearCustomerSetup();
      const expiry = new Intl.DateTimeFormat('en', { timeStyle: 'short', timeZone: 'Asia/Beirut' }).format(new Date(expiresAt));
      const action = !profile ? 'Create account' : data.pinSignIn ? 'Forgot PIN?' : 'Forgot password?';
      message('customer-setup-feedback', `Code ${code} · Expires at ${expiry}. Ask the customer to select ${action} on their phone.`);
      byId('open-customer-setup').focus();
    } catch (error) {
      if (matchesLookup()) message('customer-setup-feedback', errorText(error));
    } finally {
      button.disabled = false;
    }
  });

  let deletingCustomer = false;

  function closeCustomerDelete() {
    byId('customer-delete-confirm').hidden = true;
    byId('open-customer-delete').hidden = false;
    message('customer-delete-error');
  }

  byId('open-customer-delete').addEventListener('click', () => {
    if (!loyaltyCustomer?.profile) return;
    const name = customerName(loyaltyCustomer, loyaltyCustomer.phone);
    message('customer-delete-error');
    byId('customer-delete-message').textContent = `Delete ${name} (${loyaltyCustomer.phone})? Their account, points, stamps and unused prizes are removed for good. Past orders stay in your sales without the name and number.`;
    byId('customer-delete-confirm').hidden = false;
    byId('open-customer-delete').hidden = true;
    byId('cancel-customer-delete').focus();
  });
  byId('cancel-customer-delete').addEventListener('click', () => {
    closeCustomerDelete();
    byId('open-customer-delete').focus();
  });
  byId('confirm-customer-delete').addEventListener('click', async event => {
    if (!loyaltyCustomer?.profile || deletingCustomer || redeeming) return;
    const button = event.currentTarget;
    const { phone } = loyaltyCustomer;
    const name = customerName(loyaltyCustomer, phone);
    const controls = [button, byId('cancel-customer-delete'), lookupPhone.input, lookupPhone.country, lookupButton, customerBackToSearch];
    deletingCustomer = true;
    controls.forEach(control => { control.disabled = true; });
    button.textContent = 'Deleting…';
    message('customer-delete-error');
    try {
      await data.deleteCustomer(phone);
      rememberRedemption(phone, null);
      lookupForm.reset();
      lookupPhone.refresh();
      cancelCustomerLookup();
      if (directoryAccounts) updateCustomerDirectory(directoryAccounts.filter(account => account.phone !== phone));
      setCustomerSearchPane(true);
      message('customer-feedback', `${name} was deleted.`);
      loadCustomerDirectory();
      refreshOrders();
      barrakVisits.load(true);
      barrakWheelAdmin.load();
    } catch (error) {
      message('customer-delete-error', errorText(error));
    } finally {
      deletingCustomer = false;
      controls.forEach(control => { control.disabled = false; });
      button.textContent = 'Delete customer';
    }
    if (!loyaltyCustomer) focusCustomerDialog();
  });

  function clearLoyaltyLookup() {
    byId('customer-delete').hidden = true;
    closeCustomerDelete();
    loyaltyCustomer = undefined;
    customerHistoryLimit = customerHistoryPageSize;
    redemption = undefined;
    showRedemptionReview();
    byId('customer-metadata').hidden = true;
    byId('customer-setup').hidden = true;
    clearCustomerSetup();
    byId('customer-stamps').hidden = true;
    byId('customer-wheel').hidden = true;
    byId('customer-wheel-prizes').replaceChildren();
    byId('customer-order-history').hidden = true;
    byId('customer-history-orders').replaceChildren();
    byId('redemption-history').hidden = true;
    byId('redemption-receipts').replaceChildren();
    redemptionForm.hidden = true;
    message('customer-feedback');
    message('customer-sync-error');
  }
  lookupPhone.input.addEventListener('input', cancelCustomerLookup);
  lookupPhone.country.addEventListener('change', cancelCustomerLookup);
  byId('customer-older-orders').addEventListener('click', () => {
    if (!loyaltyCustomer) return;
    const firstNew = customerHistoryLimit;
    customerHistoryLimit += customerHistoryPageSize;
    renderCustomerOrders(loyaltyCustomer.orders || []);
    const row = byId('customer-history-orders').children[firstNew];
    if (row) {
      row.tabIndex = -1;
      row.focus();
    }
  });
  redemptionForm.addEventListener('submit', reviewRedemption);
  byId('edit-redemption').addEventListener('click', () => {
    redemption = undefined;
    showRedemptionReview();
    rewardPoints.focus();
    refreshLoyaltyCustomer();
  });
  byId('confirm-redemption').addEventListener('click', confirmRedemption);
  // Refresh reloads every section at once: menu, orders, exchange rate, the customer being looked up,
  // shop visits and the wheel. Work in progress (the current order, unsaved edits) stays as it is.
  // The icon turns until everything has loaded, for at least a moment so the refresh is seen.
  byId('refresh').addEventListener('click', async () => {
    const button = byId('refresh');
    if (button.classList.contains('is-refreshing')) return;
    button.classList.add('is-refreshing');
    announce('Refreshing…');
    try {
      await Promise.all([
        Promise.allSettled([load(), loadCustomerDirectory(), refreshLoyaltyCustomer(), barrakVisits.load(), barrakWheelAdmin.load()]),
        new Promise(resolve => window.setTimeout(resolve, 600))
      ]);
      announce('Everything is up to date.');
    } finally {
      button.classList.remove('is-refreshing');
    }
  });
  exchangeRateForm.addEventListener('input', () => {
    exchangeRateDraft ??= { expected: state.exchangeRate };
    message('exchange-rate-feedback');
  });
  exchangeRateForm.addEventListener('submit', saveExchangeRate);
  byId('pickup-ordering-hours').textContent = `Daily pickup hours are ${BARRAK.pickupHours}.`;
  managePickupOrdering.addEventListener('click', () => {
    message('pickup-ordering-feedback');
    renderPickupOrdering();
    pickupOrderingModal.show(catalogSettings);
  });
  pickupOrderingButton.addEventListener('click', togglePickupOrdering);
  pickupOrderingDialog.addEventListener('hide.bs.modal', event => { if (savingPickupOrdering) event.preventDefault(); });
  pickupOrderingDialog.addEventListener('hidden.bs.modal', () => catalogSettings.focus());
  addItemButton.addEventListener('click', () => openAddItem());
  createCustomItemButton.addEventListener('click', () => {
    openAddItem(customCategory() || { id: '' });
  });
  addItemForm.addEventListener('submit', addItem);
  manageCategories.addEventListener('click', () => {
    showCategoryEditor(category.value);
    categoryModal.show(catalogSettings);
  });
  categoryModalElement.addEventListener('hide.bs.modal', event => {
    if (savingCategory) event.preventDefault();
  });
  categoryModalElement.addEventListener('hidden.bs.modal', () => catalogSettings.focus());
  categoryChoice.addEventListener('change', () => showCategoryEditor(categoryChoice.value));
  byId('copy-category-link').addEventListener('click', async () => {
    const link = categoryLinkUrl.value;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      if (categoryLinkUrl.value === link) message('category-link-copy-status', 'Customer link copied.');
    } catch {
      if (categoryLinkUrl.value !== link) return;
      categoryLinkUrl.select();
      message('category-link-copy-status', 'Link selected. Copy it from the field.');
    }
  });
  categoryForm.addEventListener('input', () => { categoryRequestId = undefined; });
  categoryForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!byId('category-delete-confirmation').hidden) return;
    const current = editingCategory;
    const name = categoryNameInput.value.trim();
    const staffOnly = categoryStaffOnly.checked;
    categoryRequestId ||= crypto.randomUUID();
    changeCategory(async () => {
      const catalog = await data.saveCatalogCategory({
        id: current?.id, name, staffOnly, requestId: categoryRequestId,
        expectedName: current?.name, expectedStaffOnly: Boolean(current?.staffOnly)
      });
      const selected = current?.id || catalog.categories.find(entry => entry.name === name)?.id;
      return { catalog, selected, feedback: `${name} saved.` };
    });
  });
  byId('delete-category').addEventListener('click', () => {
    if (!editingCategory || savingCategory) return;
    const assigned = state.catalog.filter(item => item.categoryId === editingCategory.id).length;
    categoryMove.replaceChildren(new Option('Choose a destination', ''),
      ...categoryOptions(state.categories.filter(entry => entry.id !== editingCategory.id)));
    byId('category-move-fields').hidden = !assigned;
    byId('category-delete-message').textContent = assigned
      ? `Move ${itemCount(assigned)} before removing ${editingCategory.name}. Staff-only items moved to a public category will stay hidden.`
      : `Remove ${editingCategory.name} from the catalog?`;
    byId('category-delete-confirmation').hidden = false;
    (assigned ? categoryMove : byId('cancel-category-delete')).focus();
  });
  byId('cancel-category-delete').addEventListener('click', () => {
    byId('category-delete-confirmation').hidden = true;
    byId('delete-category').focus();
  });
  byId('confirm-category-delete').addEventListener('click', () => {
    if (!editingCategory) return;
    const { id, name } = editingCategory;
    changeCategory(async () => ({
      catalog: await data.deleteCatalogCategory(id, categoryMove.value),
      selected: '', feedback: `${name} was deleted.`
    }));
  });
  itemEditDialog.addEventListener('shown.bs.modal', () => {
    itemNameInput.focus();
    itemNameInput.select();
  });
  addItemForm.addEventListener('input', () => { itemRequestId = undefined; });
  addItemDialog.addEventListener('shown.bs.modal', () => newItemName.focus());
  addItemDialog.addEventListener('hide.bs.modal', event => {
    if (saveItemButton.disabled) event.preventDefault();
  });
  addItemDialog.addEventListener('hidden.bs.modal', () => catalogSettings.focus());

  itemEditDialog.addEventListener('hide.bs.modal', event => {
    if (saveItemEditButton.disabled) event.preventDefault();
  });
  itemEditDialog.addEventListener('hidden.bs.modal', () => {
    itemEditForm.reset();
    showChosenPhoto();
    if (itemEdit) (grid.querySelector(`.item-edit[data-item-id="${CSS.escape(itemEdit.id)}"]`) || search).focus();
    itemEdit = undefined;
  });
  orderDialog.addEventListener('hidden.bs.modal', () => {
    const trigger = byId('orders-rows').querySelector(`[data-order-id="${CSS.escape(state.activeOrder.id)}"]`);
    (trigger || byId('orders-heading')).focus();
  });
  orderDialog.addEventListener('shown.bs.modal', () => disableOrderActions(false));
  orderDialog.addEventListener('hide.bs.modal', event => { if (orderChangePending) event.preventDefault(); });
  let photoPreviewUrl = '';
  const photoDrop = byId('photo-drop');
  const photoSizeText = bytes => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

  // Shows the chosen file as a preview with its name and size, or the empty drop area.
  function showChosenPhoto() {
    const file = photoUpload.files[0];
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    photoPreviewUrl = file ? URL.createObjectURL(file) : '';
    const preview = byId('photo-preview');
    preview.hidden = !file;
    if (file) preview.src = photoPreviewUrl;
    else preview.removeAttribute('src');
    byId('photo-drop-empty').hidden = Boolean(file);
    photoDrop.classList.toggle('has-file', Boolean(file));
    photoDrop.classList.toggle('is-removing', photoRemove.checked);
    byId('photo-file').hidden = !file;
    byId('photo-file-name').textContent = file?.name || '';
    byId('photo-file-size').textContent = file ? photoSizeText(file.size) : '';
  }

  function photoProblem(file) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size) return 'Choose a JPEG, PNG, or WebP image.';
    if (file.size > 15 * 1024 * 1024) return 'Choose an image up to 15 MB.';
    return '';
  }

  photoUpload.addEventListener('change', () => {
    const file = photoUpload.files[0];
    const problem = file ? photoProblem(file) : '';
    message('edit-item-error', problem);
    if (problem) photoUpload.value = '';
    if (photoUpload.files.length) photoRemove.checked = false;
    photoRequestId = undefined;
    showChosenPhoto();
  });
  photoRemove.addEventListener('change', () => {
    if (photoRemove.checked) photoUpload.value = '';
    photoRequestId = undefined;
    message('edit-item-error');
    showChosenPhoto();
  });
  for (const type of ['dragenter', 'dragover']) {
    photoDrop.addEventListener(type, event => {
      if (!event.dataTransfer?.types.includes('Files') || saveItemEditButton.disabled) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      photoDrop.classList.add('is-dragging');
    });
  }
  photoDrop.addEventListener('dragleave', event => {
    if (!photoDrop.contains(event.relatedTarget)) photoDrop.classList.remove('is-dragging');
  });
  photoDrop.addEventListener('drop', event => {
    event.preventDefault();
    photoDrop.classList.remove('is-dragging');
    const file = event.dataTransfer?.files[0];
    if (!file || saveItemEditButton.disabled) return;
    const files = new DataTransfer();
    files.items.add(file);
    photoUpload.files = files.files;
    photoUpload.dispatchEvent(new Event('change', { bubbles: true }));
  });
  async function changeCatalogItem(action) {
    if (saveItemEditButton.disabled) return;
    const controls = [...itemEditForm.querySelectorAll('input, select, textarea, button')].filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    saveItemEditButton.textContent = 'Saving…';
    message('edit-item-error');
    let feedback;
    try {
      feedback = await action();
    } catch (error) {
      message('edit-item-error', errorText(error));
    } finally {
      controls.forEach(control => { control.disabled = false; });
      saveItemEditButton.textContent = 'Save changes';
    }
    if (!feedback) return;
    fillCategories();
    renderCatalog(itemEdit.id);
    renderDraft();
    message('item-added', feedback);
    itemEditModal.hide();
  }

  itemEditForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!itemEdit || !byId('item-delete-confirmation').hidden) return;
    const { id, name, price, hidden, categoryId, notes } = itemEdit;
    const request = {};
    const newPrice = itemPriceInput.value === '' ? null : itemPriceInput.valueAsNumber;
    const newName = itemNameInput.value.trim();
    const newHidden = itemVisibilityInput.value === 'hidden';
    const newNotes = itemNotesInput.value.trim();
    if (name !== newName) Object.assign(request, { name: newName, expectedName: name });
    if (price !== newPrice) Object.assign(request, { price: newPrice, expectedPrice: price });
    if (hidden !== newHidden) Object.assign(request, { hidden: newHidden, expectedHidden: hidden });
    if (notes !== newNotes) Object.assign(request, { notes: newNotes, expectedNotes: notes });
    if (categoryId !== itemCategoryInput.value) Object.assign(request, { categoryId: itemCategoryInput.value, expectedCategoryId: categoryId });
    const file = photoUpload.files[0];
    if (file || photoRemove.checked) request.photoRequestId = photoRequestId ||= crypto.randomUUID();
    if (!Object.keys(request).length) {
      itemEditModal.hide();
      return;
    }
    changeCatalogItem(async () => {
      const saved = await data.saveCatalogItem(id, request, file);
      const item = state.catalog.find(entry => entry.id === id);
      if (item) Object.assign(item, saved);
      if (saved.name && state.draft.has(id)) state.draft.get(id).name = saved.name;
      return `Changes saved for ${saved.name || name}.`;
    });
  });
  byId('delete-catalog-item').addEventListener('click', () => {
    if (!itemEdit) return;
    message('edit-item-error');
    byId('item-delete-message').textContent = `Delete ${itemEdit.name} from the catalog? Past orders will keep their item details.`;
    byId('item-delete-confirmation').hidden = false;
    byId('cancel-item-delete').focus();
  });
  byId('cancel-item-delete').addEventListener('click', () => {
    byId('item-delete-confirmation').hidden = true;
    byId('delete-catalog-item').focus();
  });
  byId('confirm-item-delete').addEventListener('click', () => {
    if (!itemEdit) return;
    const { id, name } = itemEdit;
    changeCatalogItem(async () => {
      await data.deleteCatalogItem(id);
      state.catalog = state.catalog.filter(item => item.id !== id);
      return `${name} was deleted.`;
    });
  });

  async function applyOrderAction(action, queuedOrder) {
    if (orderChangePending) return;
    orderChangePending = true;
    const errorTarget = queuedOrder ? 'queue-feedback' : 'status-error';
    disableOrderActions(true);
    message(errorTarget);
    const order = queuedOrder || state.activeOrder;
    byId('orders-rows').querySelectorAll('.queue-advance').forEach(button => { button.disabled = true; });
    let feedback;
    try {
      if (action === 'delete') {
        state.orders = await data.deleteOrder(order.id);
        queueVersion += 1;
        renderOrders();
        feedback = `Order ${orderCode(order)} deleted.`;
      } else {
        const status = action === 'cancel' ? 'Cancelled' : nextStatus(order);
        // Show the new step at once. It goes back if the Sheet does not accept it.
        if (queuedOrder) {
          replaceOrder({ ...order, status });
          byId('orders-rows').querySelectorAll('.queue-advance').forEach(button => { button.disabled = true; });
          message('queue-feedback', `Saving ${orderCode(order)}…`);
        }
        const updated = await data.updateOrderStatus(order.id, status, orderRevision(order));
        replaceOrder(updated);
        feedback = `Order ${orderCode(updated)} updated to ${orderStatus(updated).toLowerCase()}.`;
      }
    } catch (error) {
      if (queuedOrder) replaceOrder(order);
      message(errorTarget, errorText(error));
    } finally {
      orderChangePending = false;
      disableOrderActions(false);
      byId('orders-rows').querySelectorAll('.queue-advance').forEach(button => { button.disabled = false; });
    }
    if (feedback) {
      if (queuedOrder) {
        message('queue-feedback', feedback);
        (byId('orders-rows').querySelector(`[data-order-id="${CSS.escape(order.id)}"]`) || byId('orders-heading')).focus();
      } else orderModal.hide();
      announce(feedback);
    } else refreshOrders();
  }

  completeOrderButton.addEventListener('click', () => applyOrderAction('complete'));
  editOrderButton.addEventListener('click', startOrderEdit);
  discardOrderEdit.addEventListener('click', () => { closeOrderEditor(); editOrderButton.focus(); });
  editOrderForm.addEventListener('submit', saveEditedOrder);
  editItemSearch.addEventListener('input', renderEditItemResults);
  editItemFilter.addEventListener('change', renderEditItemResults);
  byId('cancel-replacement').addEventListener('click', () => {
    replaceLineId = undefined;
    renderEditItemResults();
    editItemSearch.focus();
  });
  editItemSearch.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      editItemResults.querySelector('button')?.focus();
    }
  });
  cancelOrderButton.addEventListener('click', () => showOrderConfirmation('cancel'));
  deleteOrderButton.addEventListener('click', () => showOrderConfirmation('delete'));
  confirmOrderButton.addEventListener('click', () => { if (pendingOrderAction) applyOrderAction(pendingOrderAction); });
  backToOrderButton.addEventListener('click', () => {
    const trigger = pendingOrderAction === 'delete' ? deleteOrderButton : cancelOrderButton;
    showOrderConfirmation();
    trigger.focus();
  });

  const catalogResize = new ResizeObserver(() => {
    if (state.loaded && catalogPageSize() !== pageSize) renderCatalog();
  });
  catalogResize.observe(grid);

  async function openStaffDashboard() {
    const layout = document.querySelector('.admin-layout');
    // The browser preview holds only this browser's data, so it opens without a sign-in.
    if (!data.staffLoginRequired) {
      layout.hidden = false;
      byId('admin-skip-link').href = '#main-content';
      return true;
    }
    const screen = byId('staff-sign-in');
    const heading = byId('staff-sign-in-title');
    const intro = byId('staff-sign-in-intro');
    const login = byId('staff-sign-in-form');
    const change = byId('staff-password-form');
    const username = byId('staff-username');
    const password = byId('staff-access-code');
    const current = byId('staff-current-password');
    const next = byId('staff-new-password');
    const confirmPassword = byId('staff-confirm-password');
    const changeButton = byId('staff-change-password');
    const signOut = byId('staff-sign-out');
    const cancel = byId('staff-password-cancel');
    let firstSignIn = false;

    function showDashboard() {
      layout.hidden = false;
      screen.hidden = true;
      signOut.hidden = changeButton.hidden = false;
      byId('admin-skip-link').href = '#main-content';
    }

    function showPasswordChange(required) {
      firstSignIn = required;
      change.reset();
      message('staff-password-error');
      heading.textContent = 'Change password';
      intro.textContent = required ? 'Choose a new admin password to open the dashboard.' : 'Enter your current password and choose a new one.';
      cancel.textContent = required ? 'Sign out' : 'Back to dashboard';
      login.hidden = layout.hidden = true;
      screen.hidden = change.hidden = false;
      byId('admin-skip-link').href = '#staff-sign-in';
      current.focus();
    }

    async function endStaffSession(button, errorId) {
      button.disabled = true;
      try {
        await data.signOutStaff();
        location.reload();
      } catch (error) {
        message(errorId, errorText(error));
        button.disabled = false;
      }
    }

    login.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = login.querySelector('button');
      if (submit.disabled) return;
      submit.disabled = true;
      message('staff-sign-in-error');
      try {
        const session = await data.signInStaff(username.value.trim(), password.value);
        password.value = '';
        if (session.mustChangePassword) showPasswordChange(true);
        else location.reload();
      } catch (error) {
        message('staff-sign-in-error', errorText(error));
      } finally {
        submit.disabled = false;
      }
    });
    change.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = change.querySelector('[type="submit"]');
      if (submit.disabled) return;
      if (next.value !== confirmPassword.value) {
        message('staff-password-error', 'The new passwords don’t match.');
        confirmPassword.focus();
        return;
      }
      submit.disabled = cancel.disabled = true;
      message('staff-password-error');
      try {
        await data.changeStaffPassword(current.value, next.value);
        change.reset();
        if (firstSignIn) location.reload();
        else {
          showDashboard();
          announce('Admin password updated.');
          changeButton.focus();
        }
      } catch (error) {
        message('staff-password-error', errorText(error));
      } finally {
        submit.disabled = cancel.disabled = false;
      }
    });
    cancel.addEventListener('click', () => {
      if (firstSignIn) endStaffSession(cancel, 'staff-password-error');
      else {
        change.reset();
        showDashboard();
        changeButton.focus();
      }
    });
    changeButton.addEventListener('click', () => showPasswordChange(false));
    signOut.addEventListener('click', () => endStaffSession(signOut, 'load-error'));
    window.addEventListener('barrak-staff-expired', () => location.reload(), { once: true });

    intro.textContent = 'Enter your username and password to open the dashboard.';
    try {
      const session = await data.staffSession();
      if (session.signedIn) {
        if (session.mustChangePassword) showPasswordChange(true);
        else {
          showDashboard();
          return true;
        }
        return false;
      }
    } catch (error) {
      message('staff-sign-in-error', errorText(error));
    }
    screen.hidden = login.hidden = false;
    password.focus();
    data.prepare();
    return false;
  }

  async function start() {
    if (!(await openStaffDashboard())) return;
    data.onPreviewChange(refreshDashboard);
    if (data.live) {
      const refreshWhenVisible = () => { if (!document.hidden) refreshDashboard(); };
      window.setInterval(refreshWhenVisible, data.staffRefreshEvery);
      window.addEventListener('focus', refreshWhenVisible);
      document.addEventListener('visibilitychange', refreshWhenVisible);
    }
    await load();
    // Fetch the loyalty tabs too, so they open without a wait.
    barrakVisits.load(true);
    barrakWheelAdmin.load();
  }

  start();
})();
