(() => {
  const byId = id => document.getElementById(id);
  const data = window.barrakData;
  const { pointsPerDollar, maxQuantity, orderActive } = BARRAK;
  const pickupLabels = { Open: 'Order received', Preparing: 'Preparing', Ready: 'Ready for pickup', Completed: 'Collected' };
  const pickupSteps = [['Open', 'Received'], ['Preparing', 'Preparing'], ['Ready', 'Ready'], ['Completed', 'Collected']];
  const number = new Intl.NumberFormat('en');
  const money = currency => new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'code' });
  const date = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Beirut'
  });
  const pageSize = 8;
  const activityPageSize = 12;
  const cart = new Map();
  let customer = null;
  let catalog = new Map();
  let visibleLimit = pageSize;
  let cartReady = false;
  let submittingOrder = false;
  let pickupPaused = false;
  let pickupClockOffset = null;
  let pickupUnavailable = '';
  let signInMode = 'sign-in';
  let orderRequestId;
  let activityRequest = 0;
  let catalogRequest = 0;
  let catalogKey = '';
  let refreshingActivityFor;
  let loadingVisitsFor;
  // Stamp snapshots arrive from check-ins and from the regular refresh; only the newest request is shown.
  let stampRequest = 0;
  let stampShown = 0;
  let stampKey = '';
  let activityLimit = activityPageSize;
  let activitySnapshot;
  // Spin the wheel: the latest wheel snapshot, the drawing, and a pending spin request.
  let wheelState = null;
  let wheelDrawing = null;
  let wheelDrawn = '';
  let spinning = false;
  let spinRequestId;
  let wheelFromLink = new URLSearchParams(location.search).has('spin');
  const storefront = new URL('../../', document.currentScript.src);
  let categoryPaths = new Map();

  const search = byId('shop-search');
  const categoryTabs = byId('shop-category');
  const category = barrakCatalog.filters(categoryTabs, id => {
    setCategoryAddress(categoryPaths.get(id));
    message('shop-category-link-status');
    resetMenu();
  });
  const photos = barrakCatalog.photos(reference => data.photoSource(reference, true));
  const signInForm = byId('sign-in-form');
  const phone = barrakPhone.field(byId('sign-in-phone'));
  const signInButton = byId('submit-sign-in');
  // Every sign-in field is required; each check returns the message shown under its field.
  const signInChecks = {
    'first-name': input => input.value.trim() ? '' : 'Enter your first name.',
    'last-name': input => input.value.trim() ? '' : 'Enter your last name.',
    'customer-phone': input => {
      if (!input.value.trim()) return 'Enter your phone number.';
      try {
        phone.number();
        return '';
      } catch (error) {
        return error.message;
      }
    },
    'setup-code': input => /^[a-f\d]{10}$/i.test(input.value.trim()) ? '' : 'Enter the 10-character code from the cashier.',
    'customer-password': input => {
      if (data.pinSignIn) {
        return BARRAK.customerPin(input.value) ? '' : `Enter a PIN with ${BARRAK.customerPinMinLength} to ${BARRAK.customerPinMaxLength} digits.`;
      }
      if (!input.value.trim()) return 'Enter your password.';
      const length = Array.from(input.value.normalize('NFC')).length;
      return length > 128 || (signInMode !== 'sign-in' && length < 15) ? 'Use 15 to 128 characters.' : '';
    }
  };
  const cartElement = byId('shop-cart');
  const cartDrawer = bootstrap.Offcanvas.getOrCreateInstance(cartElement);
  const wheelElement = byId('wheel-dialog');
  const wheelModal = bootstrap.Modal.getOrCreateInstance(wheelElement);
  const spinButton = byId('spin-wheel');
  const rewardsElement = byId('shop-rewards');
  const rewardsDrawer = bootstrap.Offcanvas.getOrCreateInstance(rewardsElement);
  const ordersElement = byId('shop-orders');
  const ordersDrawer = bootstrap.Offcanvas.getOrCreateInstance(ordersElement);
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

  function fieldError(input, text = '') {
    const error = byId(`${input.id}-error`);
    error.lastElementChild.textContent = text;
    error.hidden = !text;
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    return !text;
  }

  function checkField(input) {
    return fieldError(input, signInChecks[input.id](input));
  }

  // Shows every missing or invalid field of the current step and focuses the first one.
  function signInReady() {
    const invalid = Object.keys(signInChecks).map(byId).filter(input => !input.matches(':disabled') && !checkField(input));
    invalid[0]?.focus();
    return !invalid.length;
  }

  function clearFieldErrors() {
    for (const id of Object.keys(signInChecks)) fieldError(byId(id));
  }

  function announce(text) {
    byId('shop-announcement').textContent = text;
  }

  function stampCount(count) {
    return `${number.format(count)} ${count === 1 ? 'stamp' : 'stamps'}`;
  }

  function showStamps(visits, request, newest = false) {
    if (!visits || request < stampShown) return;
    stampShown = request;
    const active = Boolean(visits.target);
    byId('view-stamps').hidden = byId('shop-visits').hidden = !active;
    if (!active) return;
    const { stamps, target, ready, count, giftsGiven } = visits;
    const key = [stamps, target, ready, visits.gift, count, giftsGiven].join('|');
    if (key === stampKey && !newest) return;
    stampKey = key;

    const trigger = byId('view-stamps');
    const toGo = target - stamps;
    // Name the gift staff set on the stamp card; without one, it is just a free gift.
    const giftName = String(visits.gift || '').trim().replace(/[.!]+$/, '');
    const gift = giftName ? `your gift: ${giftName}` : 'your free gift';
    const visitsText = count
      ? `${number.format(count)} ${count === 1 ? 'visit' : 'visits'} recorded from QR scans${giftsGiven ? ` · ${number.format(giftsGiven)} ${giftsGiven === 1 ? 'gift' : 'gifts'} received` : ''}`
      : 'Scan the QR at the counter to collect your first stamp.';
    trigger.classList.toggle('ready', ready);
    trigger.setAttribute('aria-label', ready
      ? `Stamp card full. Your free gift is ready. ${visitsText}. Open rewards.`
      : `Stamp card: ${stamps} of ${target} stamps. ${visitsText}. Open rewards.`);
    byId('stamp-trigger-slots').replaceChildren(barrakCatalog.stampSlots(visits, target > 10 ? 'compact' : '', newest));
    byId('stamp-trigger-label').textContent = ready ? 'Gift ready' : `${number.format(stamps)}/${number.format(target)}`;
    byId('stamp-strip-progress').textContent = ready
      ? `Your card is full. Show it to the cashier for ${gift}.`
      : `${number.format(toGo)} more ${toGo === 1 ? 'visit' : 'visits'} until ${gift}.`;
    byId('stamp-strip-visits').textContent = visitsText;

    byId('shop-visits').classList.toggle('ready', ready);
    byId('shop-stamp-slots').replaceChildren(barrakCatalog.stampSlots(visits, 'large', newest));
    byId('shop-stamp-count').textContent = `${number.format(stamps)} of ${number.format(target)}`;
    byId('shop-visit-progress').textContent = ready
      ? `Your card is full! Show this screen to the cashier to get ${gift}.`
      : `${stampCount(toGo)} to go until ${gift}.`;
    byId('shop-visit-gift').hidden = Boolean(giftName);
    byId('shop-visit-gift').textContent = 'The cashier chooses your gift, such as a coffee.';
    byId('shop-visit-count').textContent = count
      ? `${number.format(count)} ${count === 1 ? 'visit' : 'visits'} so far · ${number.format(giftsGiven)} ${giftsGiven === 1 ? 'gift' : 'gifts'} received`
      : '';
  }

  function checkInMessage(visits) {
    const { stamps, target, ready, available, recorded } = visits;
    if (recorded && available <= target) {
      return ready
        ? 'Stamp added! Your card is full. Show it to the cashier to get your free gift.'
        : `Stamp added! ${number.format(stamps)} of ${number.format(target)}, ${stampCount(target - stamps)} to go until your free gift.`;
    }
    if (ready) return 'Your card is already full. Show it to the cashier to get your free gift.';
    return 'You already got today’s stamp. Come back tomorrow for the next one.';
  }

  async function refreshShopVisits(checkIn = false) {
    const profile = customer;
    if (!profile || loadingVisitsFor === profile) return;
    const url = new URL(location.href);
    const code = checkIn ? url.searchParams.get('visit') : null;
    loadingVisitsFor = profile;
    if (code) message('visit-checkin-feedback', 'Adding your stamp…');
    const request = ++stampRequest;
    try {
      const visits = code ? await data.recordCustomerVisit(code) : await data.loadCustomerVisits();
      if (customer !== profile) return;
      showStamps(visits, request, Boolean(code && visits.recorded && visits.available <= visits.target));
      if (code) {
        message('visit-checkin-feedback', checkInMessage(visits));
        url.searchParams.delete('visit');
        history.replaceState(history.state, '', url.pathname + url.search + url.hash);
        byId('sign-in-visit').hidden = true;
      }
    } catch (error) {
      if (customer === profile && code) message('visit-checkin-feedback', error.message || 'The stamp could not be added. Scan the shop QR again.');
    } finally {
      if (loadingVisitsFor === profile) loadingVisitsFor = undefined;
    }
  }

  const prizeDate = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Beirut'
  });

  function prizeTeaser(slices) {
    const names = [...new Set(slices.filter(slice => slice.win).map(slice => slice.label))];
    if (names.length > 3) return `Prizes include ${names.slice(0, 3).join(', ')} and more.`;
    return `Win ${new Intl.ListFormat('en', { type: 'disjunction' }).format(names)}.`;
  }

  function prizeItem(prize) {
    const item = document.createElement('li');
    item.className = 'prize-item';
    const name = document.createElement('strong');
    name.textContent = prize.prize;
    const code = document.createElement('span');
    code.className = 'prize-item-code';
    code.textContent = prize.code;
    code.setAttribute('aria-label', `Prize code ${prize.code.split('').join(' ')}`);
    const valid = document.createElement('span');
    valid.className = 'prize-item-valid';
    valid.textContent = `Valid until ${prizeDate.format(new Date(prize.validUntil))}`;
    item.append(name, code, valid);
    return item;
  }

  function drawWheel(slices) {
    const key = JSON.stringify(slices);
    if (key === wheelDrawn && wheelDrawing) return;
    wheelDrawn = key;
    wheelDrawing = slices.length ? barrakWheel.create(byId('wheel-canvas'), slices) : null;
    if (!slices.length) byId('wheel-canvas').replaceChildren();
  }

  function showWheel(wheel) {
    if (!wheel || spinning) return;
    wheelState = wheel;
    const strip = byId('open-wheel');
    const prize = wheel.prizes[0];
    // Spun since staff last reset spins, with nothing left to collect: say so rather than hide the wheel.
    const spun = wheel.open && !wheel.canSpin && !prize && Boolean(wheel.spin);
    strip.hidden = !wheel.canSpin && !prize && !spun;
    strip.classList.toggle('has-prize', !wheel.canSpin && Boolean(prize));
    strip.classList.toggle('spun', spun);
    if (wheel.canSpin) {
      byId('wheel-strip-title').textContent = 'Spin the wheel';
      byId('wheel-strip-text').textContent = prizeTeaser(wheel.slices);
      byId('wheel-strip-action').textContent = 'Spin';
    } else if (prize) {
      byId('wheel-strip-title').textContent = `You won ${prize.prize}`;
      byId('wheel-strip-text').textContent = `Code ${prize.code} · collect at the counter by ${prizeDate.format(new Date(prize.validUntil))}`;
      byId('wheel-strip-action').textContent = 'View';
    } else if (spun) {
      const last = wheel.spin;
      byId('wheel-strip-title').textContent = 'You’ve had your spin';
      byId('wheel-strip-text').textContent = !last.win ? 'No prize this time. Thanks for playing!'
        : last.status === 'Redeemed' ? `You collected ${last.prize}. Thanks for playing!` : `${last.prize} expired. Thanks for playing!`;
      byId('wheel-strip-action').textContent = 'View';
    }
    byId('shop-wheel-prizes').hidden = !wheel.prizes.length;
    byId('shop-prize-list').replaceChildren(...wheel.prizes.map(prizeItem));
    if (wheelElement.classList.contains('show')) renderWheelDialog();
    if (wheelFromLink) {
      wheelFromLink = false;
      const url = new URL(location.href);
      url.searchParams.delete('spin');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
      byId('sign-in-visit').hidden = true;
      if (wheel.canSpin || wheel.spin || prize) openWheel();
      else message('visit-checkin-feedback', 'The wheel is closed right now. Check back soon.');
    }
  }

  function showSpinResult(spin) {
    const won = spin.win;
    const unused = won && spin.status === 'Unused';
    byId('wheel-result-title').textContent = !won ? 'No prize this time'
      : spin.status === 'Redeemed' ? `You collected ${spin.prize}` : spin.status === 'Expired' ? `${spin.prize} expired` : `You won ${spin.prize}!`;
    byId('wheel-result-text').textContent = unused ? 'Show this code at the counter to collect your prize.'
      : spin.status === 'Expired' ? 'This prize code is no longer valid.'
      : 'Thanks for playing. Each phone number gets one spin.';
    byId('wheel-ticket').hidden = !unused;
    byId('wheel-result-code').textContent = unused ? spin.code : '';
    byId('wheel-result-valid').textContent = unused ? `Valid until ${prizeDate.format(new Date(spin.validUntil))}` : '';
    byId('wheel-result').hidden = false;
    byId('wheel-intro').hidden = true;
  }

  function renderWheelDialog() {
    const wheel = wheelState;
    if (!wheel || spinning) return;
    const current = wheel.spin;
    const shown = current || (!wheel.canSpin ? wheel.prizes[0] : null);
    byId('wheel-dialog').classList.toggle('has-wheel', wheel.slices.length > 0);
    drawWheel(wheel.slices);
    spinButton.hidden = !wheel.canSpin;
    spinButton.disabled = !wheel.canSpin;
    spinButton.textContent = 'Spin';
    if (current && wheelDrawing) wheelDrawing.show(current.sliceId);
    if (shown) showSpinResult(shown);
    else {
      byId('wheel-result').hidden = true;
      byId('wheel-intro').hidden = false;
    }
  }

  function openWheel() {
    if (!wheelState) return;
    message('wheel-error');
    renderWheelDialog();
    wheelModal.show();
  }

  async function spin() {
    const profile = customer;
    if (spinning || !wheelState?.canSpin || !profile) return;
    spinning = true;
    spinButton.disabled = true;
    spinButton.textContent = '…';
    message('wheel-error');
    byId('wheel-live').textContent = 'The wheel is spinning.';
    spinRequestId ||= crypto.randomUUID();
    wheelDrawing?.start();
    try {
      const result = await data.spinWheel(spinRequestId);
      if (customer !== profile) return;
      spinRequestId = undefined;
      drawWheel(result.wheel.slices);
      spinButton.hidden = true;
      if (result.alreadySpun) {
        wheelDrawing?.stop();
        wheelDrawing?.show(result.spin.sliceId);
      }
      else await wheelDrawing?.spinTo(result.spin.sliceId);
      if (customer !== profile) return;
      spinning = false;
      showWheel(result.wheel);
      showSpinResult(result.spin);
      byId('wheel-live').textContent = '';
      if (wheelElement.classList.contains('show')) byId('wheel-result-title').focus();
    } catch (error) {
      wheelDrawing?.stop();
      if (customer !== profile) return;
      spinning = false;
      byId('wheel-live').textContent = '';
      if (error.message === 'Your session expired. Sign in again.') {
        wheelModal.hide();
        showLoadError(error);
        return;
      }
      spinButton.textContent = 'Spin';
      spinButton.disabled = false;
      message('wheel-error', error.message || 'The wheel could not spin. Try again.');
      if (/closed|has been won/.test(error.message || '')) {
        spinRequestId = undefined;
        refreshActivity();
      }
    } finally {
      spinning = false;
    }
  }

  function displayPhone(phone) {
    try {
      return window.libphonenumber?.parsePhoneNumber(phone).formatInternational() || phone;
    } catch {
      return phone;
    }
  }

  // Good morning (5:00 to 12:00), afternoon (to 17:00) or evening, by the clock on the customer's device.
  // It is checked every minute and whenever the page comes back into view, so an open page follows the time.
  function showGreeting() {
    if (!customer) return;
    const hour = new Date().getHours();
    const text = hour >= 5 && hour < 12 ? 'Good morning,' : hour >= 12 && hour < 17 ? 'Good afternoon,' : 'Good evening,';
    const element = byId('greeting-time');
    if (element.textContent !== text) element.textContent = text;
  }

  // Reveal on scroll: each part of the home page rises into place the first time it scrolls into view,
  // in reading order when several arrive together. It plays once per part. When a search or filter
  // redraws the menu, cards already on screen just appear, so typing never replays it.
  // Skipped when the device asks for less motion.
  const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const revealer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    let order = 0;
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      revealer.unobserve(target);
      target.style.setProperty('--reveal-delay', `${Math.min(order++, 8) * 70}ms`);
      target.classList.replace('will-reveal', 'reveal-in');
    }
  }, { rootMargin: '0px 0px -24px 0px', threshold: 0.12 }) : null;
  let introPending = false;

  function reveal(nodes) {
    if (!revealer || calmMotion.matches) return;
    for (const node of nodes) {
      node.classList.add('will-reveal');
      revealer.observe(node);
    }
  }

  function resetReveal() {
    revealer?.disconnect();
    for (const node of document.querySelectorAll('.will-reveal, .reveal-in')) node.classList.remove('will-reveal', 'reveal-in');
  }

  document.addEventListener('animationend', ({ target, animationName }) => {
    if (!['shop-rise', 'shop-fade'].includes(animationName) || !target.classList.contains('reveal-in')) return;
    target.classList.remove('reveal-in');
    target.style.removeProperty('--reveal-delay');
  });

  function showCustomerView(profile) {
    customer = profile;
    byId('sign-in-category-link').hidden = !categoryLinkTarget();
    resetReveal();
    introPending = Boolean(profile);
    if (profile) {
      reveal(['shop-header', '.shop-heading-copy', '.shop-rewards-bar', 'view-stamps', 'open-wheel', 'active-pickup', '.shop-filters', 'shop-category', 'shop-footer']
        .map(key => key.startsWith('.') ? document.querySelector(`#shop-content ${key}`) : byId(key)));
    }
    byId('sign-in-content').hidden = Boolean(profile);
    for (const id of ['shop-header', 'shop-content', 'shop-account', 'shop-footer']) {
      byId(id).hidden = !profile;
    }
    byId('shop-skip-link').href = profile ? '#shop-content' : '#sign-in-content';
    const name = profile ? [profile.firstName, profile.lastName].filter(Boolean).join(' ') : '';
    if (profile) {
      showGreeting();
      byId('greeting-name').textContent = profile.firstName || name;
      byId('points-customer').textContent = name;
      byId('points-phone').textContent = displayPhone(profile.phone);
      byId('cart-pickup-customer').textContent = `Pickup for ${name}`;
      refreshPickupAvailability();
      load();
      refreshShopVisits(true);
    }
  }

  async function signIn(event) {
    event.preventDefault();
    if (signInButton.disabled) return;
    message('sign-in-error');
    if (!signInReady()) return;
    signInButton.disabled = true;
    signInButton.textContent = 'Signing in…';
    try {
      const password = byId('customer-password').value;
      const details = { phone: phone.number(), password: data.pinSignIn ? BARRAK.customerPin(password) : password };
      const profile = signInMode === 'sign-in' ? await data.signInCustomer(details) : await data.activateCustomerAccount({
        ...details, mode: signInMode, code: byId('setup-code').value,
        firstName: byId('first-name').value, lastName: byId('last-name').value
      });
      if (profile.registration) {
        setSignInMode('create');
        byId('first-name').focus();
        return;
      }
      signInForm.reset();
      phone.refresh();
      setSignInMode('sign-in');
      showCustomerView(profile);
      byId('shop-title').focus();
    } catch (error) {
      message('sign-in-error', error.message || 'Sign-in could not be completed.');
    } finally {
      signInButton.disabled = false;
      signInButton.textContent = signInLabel();
    }
  }

  function signInLabel() {
    if (signInMode === 'create') return 'Create account';
    if (signInMode === 'reset') return data.pinSignIn ? 'Save new PIN' : 'Save new password';
    return data.live ? 'Sign in' : 'Continue';
  }

  function setSignInMode(mode) {
    signInMode = mode;
    const creating = mode === 'create';
    const resetting = mode === 'reset';
    const choosing = data.live && mode !== 'sign-in';
    const usingCode = choosing && (resetting || !data.pinSignIn);
    const secret = data.pinSignIn ? 'PIN' : 'password';
    byId('sign-in-profile').hidden = byId('sign-in-profile').disabled = !creating;
    byId('sign-in-setup').hidden = byId('setup-code').disabled = !usingCode;
    byId('sign-in-password-field').hidden = byId('customer-password').disabled = !data.live;
    byId('customer-password-help').hidden = !choosing;
    byId('customer-password').autocomplete = choosing ? 'new-password' : 'current-password';
    byId('customer-password').value = byId('setup-code').value = '';
    byId('first-name').value = byId('last-name').value = '';
    byId('sign-in-title').textContent = creating ? 'Create your account' : resetting ? `Reset your ${secret}` : 'Sign in';
    byId('sign-in-intro').textContent = usingCode ? 'Enter the one-time code the cashier gave you for this phone number.'
      : creating ? (data.live ? 'Enter your name and choose a PIN to collect stamps and points.' : 'Save your name for this phone number.')
      : data.live ? `Use your phone number and ${secret} to find your orders and rewards.`
        : 'Enter your phone number to continue in this browser preview.';
    byId('create-account').hidden = byId('reset-password').hidden = !data.live || mode !== 'sign-in';
    byId('back-to-sign-in').hidden = mode === 'sign-in';
    clearFieldErrors();
    message('sign-in-error');
    signInButton.textContent = signInLabel();
  }

  function signOut() {
    const openPanel = [rewardsElement, ordersElement, cartElement].find(panel => panel.classList.contains('show'));
    openPanel?.addEventListener('hidden.bs.offcanvas', () => phone.input.focus(), { once: true });
    rewardsDrawer.hide();
    ordersDrawer.hide();
    cartDrawer.hide();
    data.signOutCustomer();
    cart.clear();
    catalog.clear();
    catalogKey = '';
    pickupPaused = false;
    pickupClockOffset = null;
    visibleLimit = pageSize;
    activityLimit = activityPageSize;
    activitySnapshot = undefined;
    search.value = '';
    category.select('');
    categoryPaths.clear();
    categoryTabs.replaceChildren();
    message('shop-category-link-status');
    search.disabled = true;
    orderRequestId = undefined;
    renderCart();
    for (const id of ['shop-menu', 'shop-activity', 'shop-active-orders']) byId(id).replaceChildren();
    for (const id of ['shop-menu-empty', 'shop-more', 'shop-activity-empty', 'shop-older-activity', 'shop-active-section', 'shop-history-section', 'orders-badge']) {
      byId(id).hidden = true;
    }
    for (const id of ['shop-error', 'cart-error', 'points-pending']) message(id);
    message('visit-checkin-feedback');
    byId('shop-visits').hidden = byId('view-stamps').hidden = true;
    spinning = false;
    wheelModal.hide();
    wheelState = null;
    spinRequestId = undefined;
    byId('open-wheel').hidden = byId('shop-wheel-prizes').hidden = true;
    stampKey = '';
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
    if (!openPanel) phone.input.focus();
  }

  function makeMenuCard(item) {
    const card = byId('shop-item-template').content.firstElementChild.cloneNode(true);
    card.dataset.itemId = item.id;
    card.querySelector('.menu-card-category').textContent = item.madeToOrder ? 'Made to order' : item.categoryName;
    card.querySelector('.menu-card-name').textContent = item.name;
    barrakCatalog.showPrice(card, item);
    if (data.hasPhoto(item.imageUrl)) {
      const frame = card.querySelector('.product-media');
      frame.dataset.photoReference = item.imageUrl;
      photos.observe(frame);
    }
    const add = card.querySelector('.menu-add');
    const minus = card.querySelector('.menu-minus');
    const plus = card.querySelector('.menu-plus');
    const ask = card.querySelector('.menu-ask');
    ask.hidden = !item.madeToOrder;
    ask.setAttribute('aria-label', `Ask Barrak on Instagram for something like ${item.name} (opens in a new tab)`);
    card.querySelector('.menu-quantity').setAttribute('aria-label', `${item.name} quantity`);
    for (const [button, label, delta] of [
      [add, `Add ${item.name} to your order`, 1],
      [minus, `Decrease ${item.name} quantity`, -1],
      [plus, `Increase ${item.name} quantity`, 1]
    ]) {
      button.setAttribute('aria-label', label);
      // The order panel stays closed while the customer adds items; they open it from the Order button.
      button.addEventListener('click', () => {
        changeQuantity(item.id, delta);
        const control = !add.hidden ? add : delta < 0 || plus.disabled ? minus : plus;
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
    if (!append) {
      photos.disconnect();
      for (const card of grid.children) revealer?.unobserve(card);
    }
    const cards = items.slice(append ? grid.childElementCount : 0, visibleLimit).map(makeMenuCard);
    if (append) grid.append(...cards);
    else grid.replaceChildren(...cards);
    // The first menu after sign-in and "Show more" cards all reveal; a redraw from search or a filter
    // reveals only the cards below the screen.
    if (introPending || append) reveal(cards);
    else {
      const below = cards.filter(card => card.getBoundingClientRect().top >= window.innerHeight);
      reveal(below);
    }
    if (!append) introPending = false;
    updateMenuButtons();
    byId('shop-menu-empty').hidden = items.length > 0;
    byId('shop-more').hidden = visibleLimit >= items.length;
    byId('shop-results').textContent = `${number.format(items.length)} ${items.length === 1 ? 'item' : 'items'}`;
    if (append) cards[0]?.querySelector('.menu-add:not([hidden]), .menu-quantity:not([hidden]) button')?.focus();
  }

  function pointsNote(order, reward, complete, cancelled) {
    if (cancelled) return reward ? `${number.format(order.pointsSpent)} points returned` : 'Pending points removed';
    if (reward) return `−${number.format(order.pointsSpent)} points`;
    return complete ? `+${number.format(order.pointsEarned)} points` : `+${number.format(order.pointsEarned)} points at collection`;
  }

  function orderItems(order) {
    return order.lines.map(line => `${line.quantity} × ${line.name}`).join(', ');
  }

  // Received → Preparing → Ready → Collected, with the current step marked.
  function pickupTracker(status) {
    const steps = make('ol', 'order-steps');
    const current = pickupSteps.findIndex(([value]) => value === status);
    steps.setAttribute('aria-label', 'Pickup progress');
    pickupSteps.forEach(([, label], index) => {
      const step = make('li', index < current ? 'done' : index === current ? 'current' : '', label);
      if (index === current) step.setAttribute('aria-current', 'step');
      steps.append(step);
    });
    return steps;
  }

  function activePickup(order) {
    const card = make('li', `order-card${order.status === 'Ready' ? ' ready' : ''}`);
    const top = make('div', 'order-card-top');
    const title = make('p', 'order-title');
    title.append(make('span', '', 'Pickup '), make('strong', 'order-code', data.orderCode(order)));
    top.append(title, make('span', `activity-tag pickup-status-tag text-small ${order.status === 'Ready' ? 'tone-red' : 'tone-cream'}`, pickupLabels[order.status]));
    card.append(top);
    if (order.lines.length) card.append(make('p', 'order-items', orderItems(order)));
    card.append(pickupTracker(order.status));
    if (order.status === 'Ready') card.append(make('p', 'order-ready', `Your order is ready. Give reference ${data.orderCode(order)} at the counter.`));
    const meta = [order.savedAt ? date.format(new Date(order.savedAt)) : '', pointsNote(order, false, false, false)].filter(Boolean).join(' · ');
    card.append(make('p', 'order-meta', meta));
    return card;
  }

  function historyRow(order) {
    const pointRedemption = order.kind === 'redemption';
    const reward = pointRedemption || order.kind === 'reward';
    const complete = order.status === 'Completed';
    const cancelled = order.status === 'Cancelled';
    const row = make('li', 'order-row');
    const main = make('div', 'order-row-main');
    const type = pointRedemption ? 'Points redemption' : reward ? 'Reward' : order.kind === 'counter' ? 'In-store purchase' : 'Pickup';
    const title = make('p', 'order-title');
    title.append(make('span', '', `${type} `), make('strong', 'order-code', pointRedemption ? data.redemptionCode(order) : data.orderCode(order)));
    main.append(title);
    if (order.lines.length) main.append(make('p', 'order-items', orderItems(order)));
    if (order.savedAt) main.append(make('p', 'order-meta', date.format(new Date(order.savedAt))));
    const side = make('div', 'order-row-side');
    const label = cancelled ? 'Cancelled' : reward ? (complete ? 'Redeemed' : 'Show code in store') : order.kind === 'counter' ? 'Completed' : pickupLabels[order.status];
    const tone = cancelled ? 'tone-muted' : complete ? 'tone-sage' : 'tone-cream';
    const points = make('p', `order-points${cancelled ? ' muted' : reward ? ' spent' : ''}`, pointsNote(order, reward, complete, cancelled));
    side.append(make('span', `activity-tag text-small ${tone}`, label), points);
    row.append(main, side);
    return row;
  }

  function renderActivity(orders, redemptions = []) {
    const entries = [
      ...orders,
      ...redemptions.map(receipt => ({ ...receipt, kind: 'redemption', status: 'Completed', lines: [] }))
    ].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    const active = entries.filter(order => order.kind === 'customer' && orderActive(order));
    const history = entries.filter(order => !active.includes(order));
    byId('shop-activity-empty').hidden = entries.length > 0;
    byId('shop-active-section').hidden = !active.length;
    byId('shop-history-section').hidden = !history.length;
    byId('shop-active-orders').replaceChildren(...active.map(activePickup));
    byId('shop-older-activity').hidden = history.length <= activityLimit;
    byId('shop-activity').replaceChildren(...history.slice(0, activityLimit).map(historyRow));
    const badge = byId('orders-badge');
    badge.textContent = number.format(active.length);
    badge.hidden = !active.length;
    badge.classList.toggle('ready', active.some(order => order.status === 'Ready'));
    byId('open-orders').setAttribute('aria-label', active.length ? `My orders, ${active.length} in progress` : 'My orders');
  }

  function showActivity(snapshot) {
    activitySnapshot = snapshot;
    const balance = number.format(snapshot.balance);
    if (byId('points-balance').textContent !== balance) {
      byId('points-balance').textContent = balance;
      byId('points-detail-balance').textContent = balance;
    }
    message('points-pending', snapshot.pending ? `+${number.format(snapshot.pending)} pending points, added when your pickup is collected.` : '');
    const active = snapshot.orders.filter(order => order.kind === 'customer' && orderActive(order));
    const pickup = active.find(order => order.status === 'Ready') || active[0];
    const summary = !pickup ? '' : pickup.status === 'Ready'
      ? `Pickup ${data.orderCode(pickup)} is ready. Give the reference at the counter.`
      : `Pickup ${data.orderCode(pickup)} · ${pickupLabels[pickup.status]}`;
    if (byId('active-pickup-status').textContent !== summary) {
      byId('active-pickup-status').textContent = summary;
    }
    byId('active-pickup').hidden = !pickup;
    byId('active-pickup').classList.toggle('ready', pickup?.status === 'Ready');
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
    const stamps = ++stampRequest;
    try {
      const snapshot = await data.loadActivity();
      if (customer === profile && !submittingOrder && request === activityRequest) {
        showPickupOrdering(snapshot.pickupOrdering);
        showActivity(snapshot);
        showStamps(snapshot.visits, stamps);
        showWheel(snapshot.wheel);
        message('shop-error');
      }
    } catch (error) {
      if (customer === profile && !submittingOrder && request === activityRequest) showLoadError(error);
    } finally {
      if (refreshingActivityFor === profile) refreshingActivityFor = undefined;
    }
  }

  function showPickupOrdering(settings, fromCache = false) {
    if (typeof settings?.paused === 'boolean') {
      pickupPaused = settings.paused;
      if (!fromCache && Number.isFinite(settings.checkedAt)) pickupClockOffset = settings.checkedAt - performance.now();
    }
    refreshPickupAvailability();
  }

  function refreshPickupAvailability() {
    if (!customer) return;
    const time = pickupClockOffset === null ? Date.now() : pickupClockOffset + performance.now();
    const closed = data.pickupClosure(pickupPaused, time);
    if (closed === pickupUnavailable) return;
    pickupUnavailable = closed;
    message('shop-pickup-closed', closed === BARRAK.pickupClosedMessage ? 'Pickup orders are closed right now.' : closed);
    message('cart-pickup-closed', closed);
    renderCart();
  }

  function updateMenuButtons() {
    for (const card of byId('shop-menu').children) {
      const quantity = cart.get(card.dataset.itemId) || 0;
      const item = catalog.get(card.dataset.itemId);
      const priced = BARRAK.hasPrice(item) && !item?.madeToOrder;
      const add = card.querySelector('.menu-add');
      add.disabled = submittingOrder || Boolean(pickupUnavailable) || !priced;
      add.hidden = quantity > 0 || Boolean(item?.madeToOrder);
      card.querySelector('.menu-quantity').hidden = quantity === 0;
      card.querySelector('.menu-count').textContent = number.format(quantity);
      card.querySelector('.menu-minus').disabled = submittingOrder;
      card.querySelector('.menu-plus').disabled = submittingOrder || Boolean(pickupUnavailable) || !priced || quantity >= maxQuantity;
    }
  }

  function changeQuantity(id, delta, moveFocus = false) {
    if (submittingOrder || (delta > 0 && pickupUnavailable)) return;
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

  // Totals per currency in cents.
  function cartTotals() {
    const totals = new Map();
    for (const [id, quantity] of cart) {
      const { price, currency } = catalog.get(id);
      if (!Number.isFinite(price) || price < 0 || !/^[A-Z]{3}$/.test(currency)) return null;
      totals.set(currency, (totals.get(currency) || 0) + Math.round(price * 100) * quantity);
    }
    if (!totals.size) return null;
    return { text: Array.from(totals, ([currency, cents]) => money(currency).format(cents / 100)).join(' + ') };
  }

  function linePrice(item, quantity) {
    if (!Number.isFinite(item.price) || !/^[A-Z]{3}$/.test(item.currency)) return '';
    return money(item.currency).format(Math.round(item.price * 100) * quantity / 100);
  }

  function renderCart() {
    updateMenuButtons();
    let quantityTotal = 0;
    const list = byId('shop-cart-lines');
    const lines = Array.from(cart, ([id, quantity]) => {
      quantityTotal += quantity;
      const item = catalog.get(id);
      const row = make('li', 'cart-line');
      const details = make('div', 'cart-line-details');
      details.append(make('p', 'cart-line-name', item.name));
      const price = linePrice(item, quantity);
      if (price) details.append(make('p', 'cart-line-price', price));
      const quantityControls = make('div', 'shop-quantity');
      quantityControls.setAttribute('role', 'group');
      quantityControls.setAttribute('aria-label', `${item.name} quantity`);
      for (const delta of [-1, 1]) {
        const button = make('button', 'btn btn-icon');
        button.type = 'button';
        button.dataset.itemId = id;
        button.dataset.delta = delta;
        button.setAttribute('aria-label', `${delta < 0 ? 'Remove one' : 'Add one'} ${item.name}`);
        button.disabled = submittingOrder || (delta > 0 && (Boolean(pickupUnavailable) || quantity >= maxQuantity));
        button.append(icon(delta < 0 ? (quantity === 1 ? 'bi-trash3' : 'bi-dash') : 'bi-plus'));
        button.addEventListener('click', () => changeQuantity(id, delta, true));
        quantityControls.append(button);
        if (delta < 0) quantityControls.append(make('strong', 'text-small', quantity));
      }
      row.append(details, quantityControls);
      return row;
    });
    list.replaceChildren(...lines);
    list.hidden = !cart.size;
    byId('shop-cart-empty').hidden = Boolean(cart.size);
    byId('shop-cart-empty-help').hidden = Boolean(pickupUnavailable);
    const totals = cart.size ? cartTotals() : null;
    byId('cart-total-row').hidden = !totals;
    byId('cart-total').textContent = totals?.text || '';
    byId('cart-count').textContent = number.format(quantityTotal);
    byId('cart-count').hidden = !quantityTotal;
    byId('cart-points').textContent = number.format(BARRAK.earnedPoints(Array.from(cart, ([id, quantity]) => ({ ...catalog.get(id), quantity }))));
    const items = `${number.format(quantityTotal)} ${quantityTotal === 1 ? 'item' : 'items'}`;
    byId('order-bar-summary').textContent = totals ? `${items} · ${totals.text}` : items;
    byId('shop-order-bar').hidden = !cart.size;
    byId('sign-out').disabled = submittingOrder;
    const submit = byId('submit-shop-order');
    submit.disabled = !cartReady || submittingOrder || !totals || Boolean(pickupUnavailable);
    submit.textContent = submittingOrder ? 'Sending…' : pickupUnavailable ? 'Pickup orders closed' : 'Place pickup order';
  }

  async function load() {
    const profile = customer;
    if (!profile) return;
    const menuRequest = ++catalogRequest;
    const request = ++activityRequest;
    const stamps = ++stampRequest;
    // The last menu and points seen on this device show straight away; the latest ones replace them.
    if (!catalog.size) {
      const saved = data.savedShop();
      if (saved) {
        showMenu(saved, true);
        showPickupOrdering(saved.pickupOrdering, true);
        showActivity(saved);
        showStamps(saved.visits, stamps);
        renderCart();
      }
    }
    byId('shop-menu-loading')?.toggleAttribute('hidden', catalog.size > 0);
    try {
      const snapshot = await data.loadShop();
      if (customer !== profile) return;
      if (menuRequest === catalogRequest) showMenu(snapshot);
      message('shop-error');
      if (request === activityRequest) {
        showPickupOrdering(snapshot.pickupOrdering);
        showActivity(snapshot);
      }
      showStamps(snapshot.visits, stamps);
      showWheel(snapshot.wheel);
      renderCart();
    } catch (error) {
      if (customer !== profile) return;
      showLoadError(error);
      if (search.disabled) byId('shop-results').textContent = 'Menu unavailable';
    } finally {
      byId('shop-menu-loading')?.setAttribute('hidden', '');
    }
  }

  function categoryLinkTarget() {
    const url = new URL(location.href);
    const path = url.pathname.slice(storefront.pathname.length).replace(/\/$/, '');
    if (path && path !== 'index.html') {
      try {
        return { path: decodeURIComponent(path) };
      } catch {
        return { path };
      }
    }
    const name = url.searchParams.get('category-path');
    if (name) return { path: name };
    const id = url.searchParams.get('category');
    return id ? { id } : null;
  }

  function setCategoryAddress(path) {
    const current = new URL(location.href);
    const url = new URL(path ? encodeURIComponent(path) : '.', storefront);
    url.search = current.search;
    url.hash = current.hash;
    url.searchParams.delete('category');
    url.searchParams.delete('category-path');
    if (url.href !== current.href) history.replaceState(history.state, '', url.href);
  }

  function applyLinkedCategory(fromCache = false) {
    const target = categoryLinkTarget();
    const id = target?.id || Array.from(categoryPaths).find(([, path]) => path === target?.path)?.[0] || '';
    const chip = Array.from(categoryTabs.children).find(button => button.dataset.filter === id);
    if (!fromCache && id && chip) setCategoryAddress(categoryPaths.get(id));
    const selected = chip ? id : '';
    const changed = category.value !== selected;
    if (changed) {
      category.select(selected);
      if (chip) {
        const row = categoryTabs.getBoundingClientRect();
        const tab = chip.getBoundingClientRect();
        if (tab.left < row.left || tab.right > row.right) {
          categoryTabs.scrollLeft += tab.left - row.left - (row.width - tab.width) / 2;
        }
      }
    }
    if (!fromCache) {
      const text = target && (!id || !chip) ? 'This menu category is currently unavailable.' : '';
      if (byId('shop-category-link-status').textContent !== text) message('shop-category-link-status', text);
    }
    return changed;
  }

  function showMenu(snapshot, fromCache = false) {
    const key = JSON.stringify([snapshot.categories, snapshot.items]);
    if (key === catalogKey) {
      if (applyLinkedCategory(fromCache)) resetMenu();
      return;
    }
    catalogKey = key;
    catalog = new Map(snapshot.items.map(item => [item.id, item]));
    const categories = snapshot.categories.filter(entry => barrakCatalog.customerCategory(entry, snapshot.items));
    categoryPaths = BARRAK.categoryPaths(categories);
    category.fill(categories);
    applyLinkedCategory(fromCache);
    let removed = false;
    for (const id of cart.keys()) {
      if (!catalog.has(id)) {
        cart.delete(id);
        orderRequestId = undefined;
        removed = true;
      }
    }
    search.disabled = false;
    renderMenu();
    if (removed) message('cart-error', 'The menu changed. Unavailable items were removed from your order.');
  }

  function showConfirmation(order) {
    byId('confirmation-title').textContent = 'Pickup order placed';
    byId('confirmation-code').textContent = data.orderCode(order);
    byId('confirmation-copy').textContent = `We’ll prepare it for pickup. Give this reference at the counter${
      order.pointsEarned ? `, and you’ll earn ${number.format(order.pointsEarned)} ${order.pointsEarned === 1 ? 'point' : 'points'} when you collect it` : ''}.`;
    confirmationModal.show();
  }

  async function submitOrder() {
    refreshPickupAvailability();
    if (!cartReady || submittingOrder || !cart.size || pickupUnavailable) return;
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
      // The order is saved. Show it now and let the full refresh follow in the background.
      if (activitySnapshot && !activitySnapshot.orders.some(entry => entry.id === order.id)) {
        showActivity({ ...activitySnapshot, pending: activitySnapshot.pending + order.pointsEarned,
          orders: [BARRAK.customerOrder(order), ...activitySnapshot.orders] });
      }
      load();
    } catch (error) {
      message('cart-error', error.message || 'The order could not be placed.');
      const ordersClosed = [BARRAK.pickupPausedMessage, BARRAK.pickupClosedMessage].includes(error.message);
      if (ordersClosed || /unavailable/i.test(error.message || '')) {
        await load();
        if (ordersClosed && pickupUnavailable === error.message) message('cart-error');
      }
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
  window.addEventListener('popstate', () => {
    byId('sign-in-category-link').hidden = !categoryLinkTarget();
    if (customer && !search.disabled && applyLinkedCategory()) resetMenu();
  });
  signInForm.addEventListener('submit', signIn);
  // A field's error shows when it is left with a wrong value (or on submit) and clears as soon as it is fixed.
  signInForm.addEventListener('input', event => {
    const input = event.target;
    if (signInChecks[input.id] && input.hasAttribute('aria-invalid')) checkField(input);
  });
  signInForm.addEventListener('focusout', event => {
    const input = event.target;
    if (signInChecks[input.id] && !input.disabled && input.value.trim()) checkField(input);
  });
  phone.country.addEventListener('change', () => {
    if (phone.input.value.trim() || phone.input.hasAttribute('aria-invalid')) checkField(phone.input);
  });
  for (const [id, mode] of [['create-account', 'create'], ['reset-password', 'reset'], ['back-to-sign-in', 'sign-in']]) {
    byId(id).addEventListener('click', () => {
      if (signInButton.disabled) return;
      setSignInMode(mode);
      phone.input.focus();
    });
  }
  byId('sign-out').addEventListener('click', signOut);
  byId('shop-more-items').addEventListener('click', () => {
    visibleLimit += pageSize;
    renderMenu(true);
  });
  byId('submit-shop-order').addEventListener('click', submitOrder);
  cartElement.addEventListener('shown.bs.offcanvas', () => { cartReady = true; renderCart(); });
  cartElement.addEventListener('hidden.bs.offcanvas', () => { cartReady = false; renderCart(); });
  cartElement.addEventListener('hide.bs.offcanvas', event => { if (submittingOrder) event.preventDefault(); });
  rewardsElement.addEventListener('show.bs.offcanvas', refreshActivity);
  ordersElement.addEventListener('show.bs.offcanvas', refreshActivity);
  byId('confirmation-activity').addEventListener('click', () => {
    confirmationElement.addEventListener('hidden.bs.modal', () => ordersDrawer.show(), { once: true });
    confirmationModal.hide();
  });
  byId('points-activity').addEventListener('click', () => {
    rewardsElement.addEventListener('hidden.bs.offcanvas', () => ordersDrawer.show(), { once: true });
    rewardsDrawer.hide();
  });
  byId('points-rule').textContent = `Earn ${pointsPerDollar} ${pointsPerDollar === 1 ? 'point' : 'points'} for every $1 you spend, added when your order is completed.`;
  const pickupHoursCopy = `Pickup orders are available daily from ${BARRAK.pickupHours}.`;
  byId('sign-in-pickup-hours').textContent = pickupHoursCopy;
  byId('shop-pickup-hours').textContent = pickupHoursCopy;
  data.onPreviewChange(load);
  window.setInterval(refreshPickupAvailability, 10000);
  document.addEventListener('visibilitychange', refreshPickupAvailability);
  window.setInterval(showGreeting, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) showGreeting(); });
  byId('open-wheel').addEventListener('click', openWheel);
  spinButton.addEventListener('click', spin);
  // Keep the dialog open until the wheel stops, so the result is never missed.
  wheelElement.addEventListener('hide.bs.modal', event => { if (spinning) event.preventDefault(); });
  wheelElement.addEventListener('hidden.bs.modal', () => {
    if (!byId('open-wheel').hidden) byId('open-wheel').focus();
  });
  const linkParams = new URLSearchParams(location.search);
  const categoryPath = linkParams.get('category-path');
  if (categoryPath && /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(categoryPath)) setCategoryAddress(categoryPath);
  byId('sign-in-visit').hidden = !linkParams.has('visit') && !linkParams.has('spin');
  if (linkParams.has('spin') && !linkParams.has('visit')) {
    byId('sign-in-visit-text').textContent = 'Sign in to spin the wheel.';
    byId('sign-in-visit').querySelector('.bi').className = 'bi bi-gift';
  }
  if (data.live) {
    window.setInterval(refreshActivity, data.refreshEvery);
    window.setInterval(() => { if (!document.hidden && !submittingOrder) load(); }, 30000);
    window.addEventListener('focus', refreshActivity);
    document.addEventListener('visibilitychange', refreshActivity);
  }
  if (data.pinSignIn) {
    byId('customer-password-label').textContent = 'PIN';
    byId('customer-password-help').textContent = `Choose ${BARRAK.customerPinMinLength} to ${BARRAK.customerPinMaxLength} digits you will remember.`;
    byId('reset-password').textContent = 'Forgot PIN?';
    byId('customer-password').inputMode = 'numeric';
    byId('customer-password').maxLength = BARRAK.customerPinMaxLength;
  }
  setSignInMode('sign-in');
  if (!data.currentCustomer()) data.prepare();
  // The sign-in screen stays invisible until it is final, so its reveal plays once and nothing moves
  // afterwards: the saved session has been checked and the fonts are in (or two seconds have passed).
  const fontsLoaded = Promise.race([
    Promise.all(['400 1em Montserrat', '700 1em Montserrat'].map(font => document.fonts?.load(font))),
    new Promise(resolve => window.setTimeout(resolve, 2000))
  ]).catch(() => {});
  // A saved session opens the home page once the fonts are in too, so its reveal never jumps mid-way.
  data.resumeCustomer().then(profile => fontsLoaded.then(() => showCustomerView(profile))).catch(error => {
    message('sign-in-error', error.message || 'Your account could not be opened. Sign in to continue.');
  }).finally(() => {
    signInButton.disabled = false;
    fontsLoaded.then(() => byId('sign-in-content').classList.remove('is-loading'));
  });
})();
