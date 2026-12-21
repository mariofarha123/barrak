(() => {
  const byId = id => document.getElementById(id);
  const data = window.barrakData;
  const { pointsPerItem, rewards } = data.loyalty;
  const number = new Intl.NumberFormat('en');
  const date = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Beirut'
  });
  const pageSize = 8;
  const maxQuantity = data.maxQuantity;
  const cart = new Map();
  let customer = null;
  let catalog = new Map();
  let balance = 0;
  let page = 1;
  let cartReady = false;
  let submittingOrder = false;
  let claiming = false;
  let rewardRequest;
  let orderRequestId;

  const search = byId('shop-search');
  const category = byId('shop-category');
  const signInForm = byId('sign-in-form');
  const signInButton = byId('submit-sign-in');
  const cartElement = byId('shop-cart');
  const cartDrawer = bootstrap.Offcanvas.getOrCreateInstance(cartElement);
  const redeemElement = byId('redeem-dialog');
  const redeemModal = bootstrap.Modal.getOrCreateInstance(redeemElement);
  const confirmationElement = byId('confirmation-dialog');
  const confirmationModal = bootstrap.Modal.getOrCreateInstance(confirmationElement);

  function make(tag, classes, text) {
    const element = document.createElement(tag);
    element.className = classes;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function icon(classes) {
    const element = make('i', `bi ${classes}`);
    element.setAttribute('aria-hidden', 'true');
    return element;
  }

  function message(id, text = '') {
    const element = byId(id);
    element.textContent = text;
    element.hidden = !text;
  }

  function announce(text) {
    byId('shop-announcement').textContent = text;
  }

  function showCustomerView(profile) {
    customer = profile;
    byId('sign-in-content').hidden = Boolean(profile);
    for (const id of ['shop-content', 'shop-navigation', 'shop-account', 'shop-footer']) {
      byId(id).hidden = !profile;
    }
    byId('shop-skip-link').href = profile ? '#shop-content' : '#sign-in-content';
    if (profile) {
      byId('points-customer').textContent = `Welcome, ${profile.firstName}.`;
      byId('cart-pickup-customer').textContent = `Pickup for ${profile.firstName} ${profile.lastName}`;
      load();
    }
  }

  async function signIn(event) {
    event.preventDefault();
    if (signInButton.disabled) return;
    signInButton.disabled = true;
    signInButton.textContent = 'Signing in…';
    message('sign-in-error');
    try {
      const profile = await data.signInCustomer({
        firstName: byId('first-name').value,
        lastName: byId('last-name').value,
        phone: byId('customer-phone').value
      });
      signInForm.reset();
      showCustomerView(profile);
      byId('shop-title').focus();
    } catch (error) {
      message('sign-in-error', error.message || 'Sign-in could not be completed.');
    } finally {
      signInButton.disabled = false;
      signInButton.textContent = 'Continue';
    }
  }

  function signOut() {
    data.signOutCustomer();
    cart.clear();
    catalog.clear();
    balance = 0;
    page = 1;
    search.value = '';
    category.value = '';
    search.disabled = true;
    category.disabled = true;
    rewardRequest = undefined;
    orderRequestId = undefined;
    renderCart();
    for (const id of ['shop-menu', 'rewards-grid', 'shop-activity']) byId(id).replaceChildren();
    for (const id of ['shop-menu-empty', 'shop-pagination', 'shop-activity-empty']) byId(id).hidden = true;
    for (const id of ['shop-error', 'cart-error', 'redeem-error', 'points-pending']) message(id);
    for (const id of ['points-customer', 'cart-pickup-customer', 'confirmation-code', 'confirmation-copy', 'shop-announcement']) {
      byId(id).textContent = '';
    }
    byId('points-balance').textContent = '—';
    byId('shop-results').textContent = 'Loading menu…';
    showCustomerView(null);
    history.replaceState(null, '', location.pathname + location.search);
    byId('first-name').focus();
  }

  function itemStyle(item) {
    if (item.categoryName.toLowerCase().includes('coffee')) return ['tone-sage', 'bi-cup-hot'];
    if (item.categoryName.toLowerCase().includes('barrad')) return ['tone-red', 'bi-cup-straw'];
    return ['tone-cream', 'bi-cake2'];
  }

  function makeMenuCard(item) {
    const card = byId('shop-item-template').content.firstElementChild.cloneNode(true);
    const symbol = card.querySelector('.menu-item-icon');
    const [tone, glyph] = itemStyle(item);
    symbol.classList.add(tone);
    symbol.querySelector('.bi').classList.add(glyph);
    card.querySelector('.menu-card-category').textContent = item.categoryName;
    card.querySelector('.menu-card-name').textContent = item.name;
    const button = card.querySelector('.menu-add');
    button.setAttribute('aria-label', `Add ${item.name} to your order`);
    button.addEventListener('click', () => changeQuantity(item.id, 1));
    return card;
  }

  function renderMenu() {
    const term = search.value.trim().toLocaleLowerCase();
    const items = Array.from(catalog.values()).filter(item =>
      (!category.value || item.categoryId === category.value) &&
      (!term || [item.name, item.secondName].some(name => name.toLocaleLowerCase().includes(term)))
    );
    const lastPage = Math.ceil(items.length / pageSize);
    page = Math.max(1, Math.min(page, lastPage));
    const start = (page - 1) * pageSize;
    const visible = items.slice(start, start + pageSize);
    byId('shop-menu').replaceChildren(...visible.map(makeMenuCard));
    byId('shop-menu-empty').hidden = items.length > 0;
    byId('shop-pagination').hidden = lastPage <= 1;
    byId('shop-page').textContent = `Page ${page} of ${lastPage}`;
    byId('shop-previous').disabled = page === 1;
    byId('shop-next').disabled = page >= lastPage;
    byId('shop-results').textContent = visible.length
      ? `Showing ${start + 1}–${start + visible.length} of ${number.format(items.length)} items`
      : '0 items';
  }

  function renderRewards(pending) {
    byId('points-balance').textContent = number.format(balance);
    message('points-pending', pending ? `+${number.format(pending)} pending points` : '');
    const cards = [];
    for (const reward of rewards) {
      const item = catalog.get(reward.itemId);
      if (!item) continue;
      const [tone, glyph] = itemStyle(item);
      const card = make('article', 'card reward-card');
      const heading = make('div', 'reward-heading');
      const symbol = make('span', `reward-icon ${tone}`);
      symbol.append(icon(glyph));
      heading.append(symbol, make('h3', 'subtitle reward-name mb-0', item.name));
      const remaining = reward.points - balance;
      const button = make('button', 'btn btn-soft reward-button', remaining > 0 ? `${number.format(remaining)} pts to go` : 'Redeem');
      button.type = 'button';
      button.disabled = remaining > 0;
      button.setAttribute('aria-label', remaining > 0
        ? `${item.name}, ${number.format(remaining)} points to go`
        : `Redeem ${item.name}`);
      button.addEventListener('click', () => {
        rewardRequest = { id: crypto.randomUUID(), itemId: item.id };
        byId('redeem-summary').textContent = `Claim ${item.name} for ${number.format(reward.points)} points.`;
        message('redeem-error');
        byId('confirm-reward').disabled = true;
        redeemModal.show(button);
      });
      card.append(heading, make('p', 'text-small reward-price', `${number.format(reward.points)} points`), button);
      cards.push(card);
    }
    byId('rewards-grid').replaceChildren(...cards);
  }

  function renderActivity(orders) {
    byId('shop-activity-empty').hidden = orders.length > 0;
    const rows = orders.map(order => {
      const reward = order.kind === 'reward';
      const complete = order.status === 'Completed';
      const cancelled = order.status === 'Cancelled';
      const row = make('li', 'list-group-item activity-row');
      const description = make('div', '');
      const reference = `${reward ? 'Reward' : 'Pickup order'} ${data.orderCode(order)}`;
      description.append(
        make('h3', 'subtitle', reference),
        make('p', 'text-small mb-1', order.lines.map(line => `${line.quantity} × ${line.name}`).join(', ')),
        make('p', 'text-small text-muted-brand mb-0', date.format(new Date(order.savedAt)))
      );
      const status = make('div', 'activity-state');
      const label = cancelled ? 'Cancelled' : reward ? (complete ? 'Collected' : 'Show code in store') : (complete ? 'Completed' : 'Awaiting pickup');
      let points;
      if (cancelled) {
        points = reward ? `${number.format(order.pointsSpent)} points returned` : 'Pending points removed';
      } else {
        points = reward ? `−${number.format(order.pointsSpent)} points` : `+${number.format(order.pointsEarned)} ${complete ? 'points' : 'pending points'}`;
      }
      status.append(
        make('span', `activity-tag text-small ${complete ? 'tone-sage' : 'tone-cream'}`, label),
        make('p', 'activity-points text-small', points)
      );
      row.append(description, status);
      return row;
    });
    byId('shop-activity').replaceChildren(...rows);
  }

  function changeQuantity(id, delta, moveFocus = false) {
    if (submittingOrder) return;
    const quantity = (cart.get(id) || 0) + delta;
    if (quantity > maxQuantity) {
      announce(`The maximum quantity per item is ${maxQuantity}.`);
      return;
    }
    if (quantity) cart.set(id, quantity);
    else cart.delete(id);
    orderRequestId = undefined;
    message('cart-error');
    renderCart();
    const name = catalog.get(id).name;
    announce(quantity ? `${name}, quantity ${quantity} in your order.` : `${name} removed.`);
    if (moveFocus) {
      const replacement = byId('shop-cart-lines').querySelector(`[data-item-id="${CSS.escape(id)}"][data-delta="${delta}"]:enabled`);
      (replacement || cartElement.querySelector('.btn-close')).focus();
    }
  }

  function renderCart() {
    let quantityTotal = 0;
    const list = byId('shop-cart-lines');
    const lines = Array.from(cart, ([id, quantity]) => {
      quantityTotal += quantity;
      const item = catalog.get(id);
      const row = make('li', 'list-group-item shop-cart-line');
      const quantityControls = make('div', 'shop-quantity');
      for (const delta of [-1, 1]) {
        const button = make('button', 'btn btn-icon');
        button.type = 'button';
        button.dataset.itemId = id;
        button.dataset.delta = delta;
        button.setAttribute('aria-label', `${delta < 0 ? 'Remove one' : 'Add one'} ${item.name}`);
        button.disabled = submittingOrder || (delta > 0 && quantity >= maxQuantity);
        button.append(icon(delta < 0 ? 'bi-dash' : 'bi-plus'));
        button.addEventListener('click', () => changeQuantity(id, delta, true));
        quantityControls.append(button);
        if (delta < 0) quantityControls.append(make('strong', 'text-small', quantity));
      }
      row.append(make('span', 'subtitle mb-0', item.name), quantityControls);
      return row;
    });
    list.replaceChildren(...lines);
    list.hidden = !cart.size;
    byId('shop-cart-empty').hidden = Boolean(cart.size);
    byId('cart-count').textContent = number.format(quantityTotal);
    byId('cart-points').textContent = number.format(quantityTotal * pointsPerItem);
    const submit = byId('submit-shop-order');
    submit.disabled = !cartReady || submittingOrder || !cart.size;
    submit.textContent = submittingOrder ? 'Sending…' : 'Place pickup order';
  }

  async function load() {
    const profile = customer;
    if (!profile) return;
    try {
      const snapshot = await data.loadShop();
      if (customer !== profile) return;
      const wasFiltered = category.value;
      catalog = new Map(snapshot.items.map(item => [item.id, item]));
      balance = snapshot.balance;
      category.replaceChildren(new Option('All categories', ''),
        ...snapshot.categories.map(entry => new Option(entry.name, entry.id)));
      if (snapshot.categories.some(entry => entry.id === wasFiltered)) category.value = wasFiltered;
      for (const id of cart.keys()) {
        if (!catalog.has(id)) {
          cart.delete(id);
          orderRequestId = undefined;
        }
      }
      search.disabled = false;
      category.disabled = false;
      message('shop-error');
      renderMenu();
      renderRewards(snapshot.pending);
      renderActivity(snapshot.orders);
      renderCart();
    } catch (error) {
      if (customer !== profile) return;
      message('shop-error', error.message || 'The menu could not be loaded. Reload the page to try again.');
      if (search.disabled) byId('shop-results').textContent = 'Menu unavailable';
    }
  }

  function showConfirmation(order) {
    const reward = order.kind === 'reward';
    byId('confirmation-title').textContent = reward ? 'Your reward is ready to claim' : 'Pickup order placed';
    byId('confirmation-code').textContent = data.orderCode(order);
    byId('confirmation-copy').textContent = reward
      ? `Show this code at Barrak to collect your ${order.lines[0].name}. ${number.format(order.pointsSpent)} points were used.`
      : `Give this reference at pickup. Your ${number.format(order.pointsEarned)} points become available after staff complete the order.`;
    confirmationModal.show();
  }

  async function submitOrder() {
    if (!cartReady || submittingOrder || !cart.size) return;
    submittingOrder = true;
    orderRequestId ??= crypto.randomUUID();
    message('cart-error');
    renderCart();
    let order;
    try {
      const lines = Array.from(cart, ([itemId, quantity]) => ({ itemId, quantity }));
      order = await data.placeCustomerOrder({ id: orderRequestId, lines });
      cart.clear();
      orderRequestId = undefined;
      await load();
    } catch (error) {
      message('cart-error', error.message || 'The order could not be placed.');
    } finally {
      submittingOrder = false;
      renderCart();
    }
    if (order) {
      cartElement.addEventListener('hidden.bs.offcanvas', () => showConfirmation(order), { once: true });
      cartDrawer.hide();
    }
  }

  async function redeem() {
    if (claiming || !rewardRequest) return;
    claiming = true;
    const button = byId('confirm-reward');
    button.disabled = true;
    message('redeem-error');
    let order;
    try {
      order = await data.redeemReward(rewardRequest);
      await load();
    } catch (error) {
      message('redeem-error', error.message || 'The reward could not be claimed.');
    } finally {
      button.disabled = false;
      claiming = false;
    }
    if (order) {
      redeemElement.addEventListener('hidden.bs.modal', () => showConfirmation(order), { once: true });
      redeemModal.hide();
    }
  }

  for (const [control, event] of [[search, 'input'], [category, 'change']]) {
    control.addEventListener(event, () => { page = 1; renderMenu(); });
  }
  signInForm.addEventListener('submit', signIn);
  byId('sign-out').addEventListener('click', signOut);
  for (const [id, delta] of [['shop-previous', -1], ['shop-next', 1]]) {
    byId(id).addEventListener('click', () => {
      page += delta;
      renderMenu();
      byId('menu').scrollIntoView({ block: 'start' });
    });
  }
  byId('submit-shop-order').addEventListener('click', submitOrder);
  byId('confirm-reward').addEventListener('click', redeem);
  cartElement.addEventListener('shown.bs.offcanvas', () => { cartReady = true; renderCart(); });
  cartElement.addEventListener('hidden.bs.offcanvas', () => { cartReady = false; renderCart(); });
  cartElement.addEventListener('hide.bs.offcanvas', event => { if (submittingOrder) event.preventDefault(); });
  redeemElement.addEventListener('shown.bs.modal', () => { byId('confirm-reward').disabled = false; });
  redeemElement.addEventListener('hide.bs.modal', event => { if (claiming) event.preventDefault(); });
  byId('confirmation-activity').addEventListener('click', event => {
    event.preventDefault();
    confirmationElement.addEventListener('hidden.bs.modal', () => {
      location.hash = 'activity';
      byId('activity-title').focus();
    }, { once: true });
    confirmationModal.hide();
  });
  byId('activity-title').tabIndex = -1;
  byId('points-rule').textContent = `Earn ${pointsPerItem} points per item on completed orders.`;
  data.onPreviewChange(load);
  signInButton.disabled = false;
  try {
    showCustomerView(data.currentCustomer());
  } catch {
    message('sign-in-error', 'Customer sign-in needs browser storage. Check your browser settings and reload.');
  }
})();
