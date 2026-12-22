(() => {
  const byId = id => document.getElementById(id);
  const data = window.barrakData;
  const { pointsPerItem, maxQuantity, orderActive } = BARRAK;
  const pickupLabels = { Open: 'Order received', Preparing: 'Preparing', Ready: 'Ready for pickup', Completed: 'Collected' };
  const number = new Intl.NumberFormat('en');
  const date = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Beirut'
  });
  const pageSize = 8;
  const activityPageSize = 12;
  const cart = new Map();
  let customer = null;
  let catalog = new Map();
  let exchangeRate = null;
  let visibleLimit = pageSize;
  let cartReady = false;
  let submittingOrder = false;
  let verification;
  let orderRequestId;
  let activityRequest = 0;
  let refreshingActivityFor;
  let loadingVisitsFor;
  let activityLimit = activityPageSize;
  let activitySnapshot;

  const search = byId('shop-search');
  const category = barrakCatalog.filters(byId('shop-category'), resetMenu);
  const photos = barrakCatalog.photos(reference => data.photoSource(reference, true));
  const signInForm = byId('sign-in-form');
  const phone = barrakPhone.field(byId('sign-in-phone'));
  const signInButton = byId('submit-sign-in');
  const cartElement = byId('shop-cart');
  const cartDrawer = bootstrap.Offcanvas.getOrCreateInstance(cartElement);
  const rewardsElement = byId('shop-rewards');
  const rewardsDrawer = bootstrap.Offcanvas.getOrCreateInstance(rewardsElement);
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

  async function refreshShopVisits(checkIn = false) {
    const profile = customer;
    if (!profile || loadingVisitsFor === profile) return;
    const url = new URL(location.href);
    const code = checkIn ? url.searchParams.get('visit') : null;
    loadingVisitsFor = profile;
    try {
      const visits = code ? await data.recordCustomerVisit(code) : await data.loadCustomerVisits();
      if (customer !== profile) return;
      byId('shop-visits').hidden = !visits.target;
      byId('shop-visit-count').textContent = `${number.format(visits.count)} ${visits.count === 1 ? 'shop visit' : 'shop visits'}`;
      byId('shop-visit-progress').textContent = visits.ready ? `Gift ready · ${visits.gift}. Show this to the cashier.` :
        `${number.format(visits.available)} of ${number.format(visits.target)} visits toward ${visits.gift}.`;
      if (code) {
        message('visit-checkin-feedback', visits.recorded ?
          `Visit recorded. ${visits.ready ? `Your gift is ready · ${visits.gift}.` : `${number.format(visits.available)} of ${number.format(visits.target)} visits toward ${visits.gift}.`}` :
          'Today’s shop visit is already recorded.');
        url.searchParams.delete('visit');
        history.replaceState(history.state, '', url.pathname + url.search + url.hash);
        byId('sign-in-visit').hidden = true;
      }
    } catch (error) {
      if (customer === profile && code) message('visit-checkin-feedback', error.message || 'The visit could not be recorded. Scan the shop QR again.');
    } finally {
      if (loadingVisitsFor === profile) loadingVisitsFor = undefined;
    }
  }

  function showCustomerView(profile) {
    customer = profile;
    byId('sign-in-content').hidden = Boolean(profile);
    for (const id of ['shop-header', 'shop-content', 'shop-navigation', 'shop-account', 'shop-footer']) {
      byId(id).hidden = !profile;
    }
    byId('shop-skip-link').href = profile ? '#shop-content' : '#sign-in-content';
    const name = profile ? [profile.firstName, profile.lastName].filter(Boolean).join(' ') : '';
    message('shop-customer-name', name);
    if (profile) {
      byId('points-customer').textContent = name;
      byId('points-phone').textContent = profile.phone;
      byId('cart-pickup-customer').textContent = `Pickup for ${name}`;
      load();
      refreshShopVisits(true);
    }
  }

  async function signIn(event) {
    event.preventDefault();
    if (signInButton.disabled) return;
    signInButton.disabled = true;
    signInButton.textContent = 'Signing in…';
    message('sign-in-error');
    try {
      const profile = verification ? await data.verifyCustomer(verification.challenge, byId('verification-code').value) : await data.signInCustomer({
        firstName: byId('first-name').value,
        lastName: byId('last-name').value,
        phone: phone.number()
      });
      if (profile.challenge) {
        verification = profile;
        toggleVerification();
        byId('verification-code').focus();
        return;
      }
      signInForm.reset();
      phone.refresh();
      verification = undefined;
      toggleVerification();
      showCustomerView(profile);
      byId('shop-title').focus();
    } catch (error) {
      message('sign-in-error', error.message || 'Sign-in could not be completed.');
    } finally {
      signInButton.disabled = false;
      signInButton.textContent = verification ? 'Verify and sign in' : data.live ? 'Send SMS code' : 'Sign in';
    }
  }

  function toggleVerification() {
    const active = Boolean(verification);
    byId('sign-in-details').hidden = active;
    byId('sign-in-details').disabled = active;
    byId('sign-in-verification').hidden = !active;
    byId('verification-code').required = active;
    byId('verification-code').disabled = !active;
    byId('verification-code').value = '';
    byId('verification-sent').textContent = active ? `Enter the code sent to ${verification.phone}.` : '';
  }

  function signOut() {
    const rewardsOpen = rewardsElement.classList.contains('show');
    if (rewardsOpen) {
      rewardsElement.addEventListener('hidden.bs.offcanvas', () => byId('first-name').focus(), { once: true });
      rewardsDrawer.hide();
    }
    cartDrawer.hide();
    data.signOutCustomer();
    cart.clear();
    catalog.clear();
    exchangeRate = null;
    visibleLimit = pageSize;
    activityLimit = activityPageSize;
    activitySnapshot = undefined;
    search.value = '';
    category.select('');
    byId('shop-category').replaceChildren();
    search.disabled = true;
    orderRequestId = undefined;
    renderCart();
    for (const id of ['shop-menu', 'shop-activity']) byId(id).replaceChildren();
    for (const id of ['shop-menu-empty', 'shop-more', 'shop-activity-empty', 'shop-older-activity']) byId(id).hidden = true;
    for (const id of ['shop-error', 'cart-error', 'points-pending']) message(id);
    message('visit-checkin-feedback');
    byId('shop-visits').hidden = true;
    for (const id of ['points-customer', 'points-phone', 'cart-pickup-customer', 'confirmation-code', 'confirmation-copy', 'shop-announcement']) {
      byId(id).textContent = '';
    }
    byId('points-balance').textContent = '—';
    byId('points-detail-balance').textContent = '—';
    byId('active-pickup').hidden = true;
    byId('active-pickup-status').textContent = '';
    byId('shop-results').textContent = 'Loading menu…';
    showCustomerView(null);
    history.replaceState(null, '', location.pathname + location.search);
    if (!rewardsOpen) byId('first-name').focus();
  }

  function makeMenuCard(item) {
    const card = byId('shop-item-template').content.firstElementChild.cloneNode(true);
    card.dataset.itemId = item.id;
    card.querySelector('.menu-card-category').textContent = item.categoryName;
    card.querySelector('.menu-card-name').textContent = item.name;
    barrakCatalog.showPrice(card, item, exchangeRate);
    if (data.hasPhoto(item.imageUrl)) {
      const frame = card.querySelector('.product-media');
      frame.dataset.photoReference = item.imageUrl;
      photos.observe(frame);
    }
    const add = card.querySelector('.menu-add');
    const minus = card.querySelector('.menu-minus');
    const plus = card.querySelector('.menu-plus');
    card.querySelector('.menu-quantity').setAttribute('aria-label', `${item.name} quantity`);
    for (const [button, label, delta] of [
      [add, `Add ${item.name} to your order`, 1],
      [minus, `Decrease ${item.name} quantity`, -1],
      [plus, `Increase ${item.name} quantity`, 1]
    ]) {
      button.setAttribute('aria-label', label);
      button.addEventListener('click', () => {
        const startingOrder = cart.size === 0;
        changeQuantity(item.id, delta);
        const control = !add.hidden ? add : delta < 0 || plus.disabled ? minus : plus;
        if (startingOrder && cart.size) {
          cartElement.addEventListener('hidden.bs.offcanvas', () => {
            if (!customer) return;
            const currentCard = byId('shop-menu').querySelector(`[data-item-id="${CSS.escape(item.id)}"]`);
            const returnTo = currentCard?.querySelector('.menu-add:not([hidden]), .menu-quantity:not([hidden]) button:enabled');
            (returnTo || document.querySelector('.shop-cart-button')).focus({ preventScroll: true });
          }, { once: true });
          cartDrawer.show(control);
          return;
        }
        control.focus({ preventScroll: true });
      });
    }
    return card;
  }

  function resetMenu() {
    visibleLimit = pageSize;
    renderMenu();
  }

  function renderMenu(append = false) {
    const term = search.value.trim().toLocaleLowerCase();
    const items = Array.from(catalog.values()).filter(item =>
      (!category.value || item.categoryId === category.value) &&
      (!term || [item.name, item.secondName].some(name => name.toLocaleLowerCase().includes(term)))
    );
    const grid = byId('shop-menu');
    if (!append) photos.disconnect();
    const cards = items.slice(append ? grid.childElementCount : 0, visibleLimit).map(makeMenuCard);
    if (append) grid.append(...cards);
    else grid.replaceChildren(...cards);
    updateMenuButtons();
    byId('shop-menu-empty').hidden = items.length > 0;
    byId('shop-more').hidden = visibleLimit >= items.length;
    byId('shop-results').textContent = `${number.format(items.length)} ${items.length === 1 ? 'item' : 'items'}`;
    if (append) cards[0]?.querySelector('.menu-add:not([hidden]), .menu-quantity:not([hidden]) button')?.focus();
  }

  function renderActivity(orders, redemptions = []) {
    const entries = [
      ...orders,
      ...redemptions.map(receipt => ({ ...receipt, kind: 'redemption', status: 'Completed', lines: [] }))
    ].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    byId('shop-activity-empty').hidden = entries.length > 0;
    byId('shop-older-activity').hidden = entries.length <= activityLimit;
    const rows = entries.slice(0, activityLimit).map(order => {
      const pointRedemption = order.kind === 'redemption';
      const reward = pointRedemption || order.kind === 'reward';
      const complete = order.status === 'Completed';
      const cancelled = order.status === 'Cancelled';
      const row = make('li', 'list-group-item activity-row');
      const description = make('div', '');
      const type = reward ? 'Reward' : order.kind === 'counter' ? 'In-store sale' : 'Pickup order';
      const reference = pointRedemption ? `Points redemption ${data.redemptionCode(order)}` : `${type} ${data.orderCode(order)}`;
      description.append(make('h3', 'subtitle', reference));
      if (order.lines.length) {
        description.append(make('p', 'text-small mb-1', order.lines.map(line => `${line.quantity} × ${line.name}`).join(', ')));
      }
      if (order.savedAt) description.append(make('p', 'text-small text-muted-brand mb-0', date.format(new Date(order.savedAt))));
      const status = make('div', 'activity-state');
      const label = cancelled ? 'Cancelled' : reward ? (complete ? 'Redeemed in store' : 'Show code in store') : order.kind === 'counter' ? order.status : pickupLabels[order.status];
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

  function showActivity(snapshot) {
    activitySnapshot = snapshot;
    const balance = number.format(snapshot.balance);
    if (byId('points-balance').textContent !== balance) {
      byId('points-balance').textContent = balance;
      byId('points-detail-balance').textContent = balance;
    }
    message('points-pending', snapshot.pending ? `+${number.format(snapshot.pending)} pending points` : '');
    const active = snapshot.orders.filter(order => order.kind === 'customer' && orderActive(order));
    const pickup = active.find(order => order.status === 'Ready') || active[0];
    const summary = pickup ? `Pickup ${data.orderCode(pickup)} · ${pickupLabels[pickup.status]}` : '';
    if (byId('active-pickup-status').textContent !== summary) {
      byId('active-pickup-status').textContent = summary;
    }
    byId('active-pickup').hidden = !pickup;
    renderActivity(snapshot.orders, snapshot.redemptions);
  }

  byId('shop-older-activity').addEventListener('click', () => {
    if (!activitySnapshot) return;
    const firstNew = activityLimit;
    activityLimit += activityPageSize;
    renderActivity(activitySnapshot.orders, activitySnapshot.redemptions);
    const row = byId('shop-activity').children[firstNew];
    if (row) {
      row.tabIndex = -1;
      row.focus();
    }
  });

  function showLoadError(error) {
    if (error.message === 'Your session expired. Sign in again.') {
      signOut();
      message('sign-in-error', error.message);
      return;
    }
    message('shop-error', error.message || 'The menu could not be loaded. Reload the page to try again.');
  }

  async function refreshActivity() {
    const profile = customer;
    if (!profile || refreshingActivityFor === profile || search.disabled || submittingOrder || document.hidden) return;
    refreshingActivityFor = profile;
    const request = ++activityRequest;
    try {
      const snapshot = await data.loadActivity();
      if (customer === profile && !submittingOrder && request === activityRequest) {
        if (snapshot.exchangeRate !== undefined && snapshot.exchangeRate !== exchangeRate) {
          exchangeRate = snapshot.exchangeRate;
          for (const card of byId('shop-menu').children) {
            barrakCatalog.showPrice(card, catalog.get(card.dataset.itemId), exchangeRate);
          }
        }
        showActivity(snapshot);
        if (rewardsElement.classList.contains('show')) refreshShopVisits();
        message('shop-error');
      }
    } catch (error) {
      if (customer === profile && !submittingOrder && request === activityRequest) showLoadError(error);
    } finally {
      if (refreshingActivityFor === profile) refreshingActivityFor = undefined;
    }
  }

  function updateMenuButtons() {
    for (const card of byId('shop-menu').children) {
      const quantity = cart.get(card.dataset.itemId) || 0;
      const add = card.querySelector('.menu-add');
      add.disabled = submittingOrder;
      add.hidden = quantity > 0;
      card.querySelector('.menu-quantity').hidden = quantity === 0;
      card.querySelector('.menu-count').textContent = number.format(quantity);
      card.querySelector('.menu-minus').disabled = submittingOrder;
      card.querySelector('.menu-plus').disabled = submittingOrder || quantity >= maxQuantity;
    }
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
    updateMenuButtons();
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
    byId('sign-out').disabled = submittingOrder;
    const submit = byId('submit-shop-order');
    submit.disabled = !cartReady || submittingOrder || !cart.size;
    submit.textContent = submittingOrder ? 'Sending…' : 'Place pickup order';
  }

  async function load() {
    const profile = customer;
    if (!profile) return;
    const request = ++activityRequest;
    try {
      const snapshot = await data.loadShop();
      if (customer !== profile) return;
      if (request === activityRequest) exchangeRate = snapshot.exchangeRate ?? null;
      catalog = new Map(snapshot.items.map(item => [item.id, item]));
      category.fill(snapshot.categories);
      for (const id of cart.keys()) {
        if (!catalog.has(id)) {
          cart.delete(id);
          orderRequestId = undefined;
        }
      }
      search.disabled = false;
      message('shop-error');
      renderMenu();
      if (request === activityRequest) showActivity(snapshot);
      renderCart();
    } catch (error) {
      if (customer !== profile) return;
      showLoadError(error);
      if (search.disabled) byId('shop-results').textContent = 'Menu unavailable';
    }
  }

  function showConfirmation(order) {
    byId('confirmation-title').textContent = 'Pickup order placed';
    byId('confirmation-code').textContent = data.orderCode(order);
    byId('confirmation-copy').textContent = `Check My orders for pickup updates and give this reference at the counter. You’ll earn ${number.format(order.pointsEarned)} points at collection.`;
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

  search.addEventListener('input', resetMenu);
  signInForm.addEventListener('submit', signIn);
  byId('change-phone').addEventListener('click', () => {
    if (signInButton.disabled) return;
    verification = undefined;
    toggleVerification();
    message('sign-in-error');
    signInButton.textContent = 'Send SMS code';
    byId('customer-phone').focus();
  });
  byId('sign-out').addEventListener('click', signOut);
  byId('shop-more-items').addEventListener('click', () => {
    visibleLimit += pageSize;
    renderMenu(true);
  });
  byId('submit-shop-order').addEventListener('click', submitOrder);
  cartElement.addEventListener('shown.bs.offcanvas', () => { cartReady = true; renderCart(); });
  cartElement.addEventListener('hidden.bs.offcanvas', () => { cartReady = false; renderCart(); });
  cartElement.addEventListener('hide.bs.offcanvas', event => { if (submittingOrder) event.preventDefault(); });
  rewardsElement.addEventListener('show.bs.offcanvas', () => {
    refreshActivity();
    refreshShopVisits();
  });
  byId('confirmation-activity').addEventListener('click', event => {
    event.preventDefault();
    confirmationElement.addEventListener('hidden.bs.modal', () => {
      location.hash = 'activity';
      byId('activity-title').focus();
    }, { once: true });
    confirmationModal.hide();
  });
  byId('points-activity').addEventListener('click', event => {
    event.preventDefault();
    rewardsElement.addEventListener('hidden.bs.offcanvas', () => {
      location.hash = 'activity';
      byId('activity-title').focus();
    }, { once: true });
    rewardsDrawer.hide();
  });
  byId('activity-title').tabIndex = -1;
  byId('points-rule').textContent = `Earn ${pointsPerItem} points per item on a completed sale or pickup.`;
  data.onPreviewChange(() => {
    load();
    refreshShopVisits();
  });
  byId('sign-in-visit').hidden = !new URLSearchParams(location.search).has('visit');
  if (data.live) {
    signInButton.textContent = 'Send SMS code';
    byId('sign-in-note').textContent = 'We’ll send a one-time code to verify your number.';
    byId('shop-preview-note').hidden = true;
    window.setInterval(refreshActivity, 8000);
    window.addEventListener('focus', refreshActivity);
    document.addEventListener('visibilitychange', refreshActivity);
  }
  data.resumeCustomer().then(showCustomerView).catch(error => {
    message('sign-in-error', error.message || 'Your account could not be opened. Sign in to continue.');
  }).finally(() => { signInButton.disabled = false; });
})();
