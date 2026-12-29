const BARRAK = (() => {
  const pointsPerDollar = 1;
  const maxQuantity = 99;
  const customerPinMinLength = 4;
  const customerPinMaxLength = 6;
  const maxCustomLines = 20;
  const maxCustomPrice = 100000;
  const maxStamps = 20;
  // Until staff save their own stamp card, customers see this many empty stamps.
  const defaultStamps = 7;
  const noAccountMessage = 'No account for this number. Help the customer set up their account, then credit the saved sale.';
  const pickupTimeZone = 'Asia/Beirut';
  const pickupHours = '9:00 AM to 10:00 PM Beirut time';
  const pickupPausedMessage = 'Online pickup orders are temporarily paused.';
  const pickupClosedMessage = `Online pickup orders are closed. Daily hours are ${pickupHours}.`;
  const reservedCategoryPaths = ['admin', 'api', 'apps-script', 'assets', 'data', 'dist', 'index', 'scripts', '404'];

  function pickupClosure(paused, hour) {
    if (paused === true) return pickupPausedMessage;
    return hour >= 9 && hour < 22 ? '' : pickupClosedMessage;
  }

  function categoryPaths(categories) {
    const used = new Set(reservedCategoryPaths);
    const paths = new Map();
    for (const { id, name } of [...categories].sort((a, b) => a.id.localeCompare(b.id))) {
      const base = name.normalize('NFKD').toLowerCase().replace(/\p{M}+/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'menu-category';
      let path = base;
      for (let suffix = 2; used.has(path); suffix += 1) path = `${base}-${suffix}`;
      used.add(path);
      paths.set(id, path);
    }
    return paths;
  }

  function phoneText(value) {
    return String(value ?? '').trim().normalize('NFKC')
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  }

  function customerPin(value) {
    if (typeof value !== 'string') return '';
    const pin = phoneText(value);
    return /^\d+$/.test(pin) && pin.length >= customerPinMinLength && pin.length <= customerPinMaxLength ? pin : '';
  }

  function normalizePhone(value) {
    const digits = phoneText(value);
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

  function requirePhone(value) {
    const phone = normalizePhone(value);
    if (!phone) throw new Error('Enter a Lebanese phone number or include the country code.');
    return phone;
  }

  function orderActive(order) {
    return ['Open', 'Preparing', 'Ready'].includes(order.status);
  }

  function nextStatus(order) {
    if (!orderActive(order)) return '';
    if (order.kind !== 'customer' || order.status === 'Ready') return 'Completed';
    return order.status === 'Open' ? 'Preparing' : 'Ready';
  }

  function pickupEditable(order) {
    return order?.kind === 'customer' && orderActive(order);
  }

  function orderRevision(order) {
    return order.updatedAt || order.savedAt;
  }

  function checkOrderRevision(order, expected) {
    if (orderRevision(order) !== expected) throw new Error('This order changed. Reopen it to see the latest details.');
  }

  function nextOrderUpdate(order) {
    const previous = Date.parse(orderRevision(order));
    return new Date(Math.max(Date.now(), (Number.isFinite(previous) ? previous + 1 : 0))).toISOString();
  }

  function staffQueue(orders) {
    return [
      ...orders.filter(orderActive),
      ...orders.filter(order => !orderActive(order)).slice(0, 100)
    ];
  }

  // Custom items (such as a made-to-order cake) are only accepted on staff counter sales.
  // They carry their own name and USD price, because they are not in the catalog.
  function hasPrice(item) {
    return item?.currency === 'USD' && Number.isFinite(item.price) && item.price >= 0;
  }

  function catalogPrice(value) {
    const cents = Math.round(value * 100);
    if (!Number.isFinite(value) || !Number.isSafeInteger(cents) || value < 0 || Math.abs(value * 100 - cents) > 1e-6) {
      throw new Error('Enter a USD price of zero or more, with up to two decimal places.');
    }
    return cents / 100;
  }

  function editCatalogPrice(value, current, expected) {
    const price = catalogPrice(value);
    if (current !== expected && current !== price) {
      throw new Error('This price changed. Refresh the catalog before trying again.');
    }
    return price;
  }

  function catalogName(value) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || name.length > 120 || name.startsWith('=')) {
      throw new Error('Enter an item name of up to 120 characters that does not start with an equals sign.');
    }
    return name;
  }

  function catalogChanges(request, item) {
    const changes = {};
    if (Object.prototype.hasOwnProperty.call(request, 'name')) {
      const name = catalogName(request.name);
      if (item.name !== request.expectedName && item.name !== name) {
        throw new Error('This item name changed. Reopen the editor before trying again.');
      }
      changes.name = name;
      if (item.secondName === item.name) changes.secondName = name;
    }
    if (Object.prototype.hasOwnProperty.call(request, 'hidden')) {
      const next = catalogHidden(request.hidden);
      const hidden = Boolean(item.hidden);
      if (hidden !== request.expectedHidden && hidden !== next) {
        throw new Error('This item’s availability changed. Reopen the editor before trying again.');
      }
      changes.hidden = next;
    }
    if (Object.prototype.hasOwnProperty.call(request, 'price')) {
      changes.price = editCatalogPrice(request.price, hasPrice(item) ? item.price : null, request.expectedPrice);
      changes.currency = 'USD';
    }
    if (Object.prototype.hasOwnProperty.call(request, 'categoryId')) {
      const categoryId = typeof request.categoryId === 'string' ? request.categoryId.trim() : '';
      if (!categoryId) throw new Error('Choose a category.');
      if (item.categoryId !== request.expectedCategoryId && item.categoryId !== categoryId) {
        throw new Error('This item’s category changed. Reopen the editor before trying again.');
      }
      changes.categoryId = categoryId;
    }
    if (Object.prototype.hasOwnProperty.call(request, 'notes')) {
      const notes = catalogNotes(request.notes);
      if ((item.notes || '') !== request.expectedNotes && (item.notes || '') !== notes) {
        throw new Error('These notes changed. Reopen the editor before trying again.');
      }
      changes.notes = notes;
    }
    return changes;
  }

  function catalogHidden(value = false) {
    if (typeof value !== 'boolean') throw new Error('Choose an item availability.');
    return value;
  }

  function catalogNotes(value) {
    const notes = typeof value === 'string' ? value.trim() : '';
    if (notes.length > 300) throw new Error('Keep item notes to 300 characters.');
    return notes;
  }

  function customerNames(details) {
    const firstName = typeof details?.firstName === 'string' ? details.firstName.trim() : '';
    const lastName = typeof details?.lastName === 'string' ? details.lastName.trim() : '';
    if (!firstName || !lastName || firstName.length > 60 || lastName.length > 60) {
      throw new Error('Enter a first and last name, up to 60 characters each.');
    }
    return { firstName, lastName };
  }

  function catalogRate(items) {
    const rates = new Set(items.filter(hasPrice).map(item => item.lbpPerUsd));
    return rates.size === 1 ? rates.values().next().value : undefined;
  }

  function orderLines(items, selections, { custom = false, exchangeRate, previous = [] } = {}) {
    const byId = new Map(items.filter(item => !item.hidden).map(item => [item.id, item]));
    const snapshots = new Map(previous.filter(hasPrice).map(line => [line.itemId, line]));
    const limit = new Set([...byId.keys(), ...snapshots.keys()]).size + (custom ? maxCustomLines : 0);
    if (!Array.isArray(selections) || !selections.length || selections.length > limit) {
      throw new Error('Add valid items before submitting the order.');
    }
    const customRate = custom ? exchangeRate ?? catalogRate(items) : undefined;
    const usedIds = new Set();
    let customCount = 0;
    return selections.map(line => {
      const item = line?.custom ? null : byId.get(line?.itemId);
      if (line?.custom && (!custom || ++customCount > maxCustomLines)) throw new Error('Custom items can only be added by the cashier.');
      if (item?.madeToOrder && !custom) throw new Error(`${item.name} is made to order. Ask the shop for something similar.`);
      const saved = line?.custom ? null : snapshots.get(line?.itemId);
      if (!line?.custom && !item && (!saved || line.quantity > saved.quantity)) {
        throw new Error(saved ? `${saved.name} is unavailable. Keep or reduce its saved quantity.` : 'An item is currently unavailable.');
      }
      const id = item ? item.id : String(line.itemId ?? '');
      const quantity = line.quantity;
      if (usedIds.has(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) {
        throw new Error(`Each item needs a quantity between 1 and ${maxQuantity}.`);
      }
      usedIds.add(id);
      if (saved) return { ...saved, quantity };
      if (!item) return { ...customItem(line), quantity, lbpPerUsd: customRate };
      if (!hasPrice(item)) throw new Error(`${item.name} needs a selling price before it can be ordered.`);
      return { itemId: id, quantity, name: item.name, price: item.price, currency: item.currency,
        lbpPerUsd: exchangeRate ?? item.lbpPerUsd };
    });
  }

  // Customers see this category as examples of made-to-order work. They can't order from it.
  function customCategory(name) {
    return String(name ?? '').trim().toLowerCase() === 'custom';
  }

  function customItem(line) {
    const itemId = String(line?.itemId ?? '');
    if (!/^custom-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(itemId)) throw new Error('Add the custom item again.');
    const name = String(line.name ?? '').trim().replace(/\s+/g, ' ');
    const details = String(line.details ?? '').trim().replace(/\s+/g, ' ');
    if (!name || name.length > 80) throw new Error('Enter a custom item name of up to 80 characters.');
    if (details.length > 200) throw new Error('Keep custom item details to 200 characters.');
    const price = customPrice(line.price);
    return { itemId, name, ...(details ? { details } : {}), custom: true, price, currency: 'USD' };
  }

  function customPrice(value) {
    const cents = Math.round(value * 100);
    if (!Number.isFinite(value) || value <= 0 || value > maxCustomPrice || Math.abs(cents - value * 100) > 1e-6) {
      throw new Error(`Enter a price between USD 0.01 and USD ${maxCustomPrice.toLocaleString('en')}, with up to 2 decimals.`);
    }
    return cents / 100;
  }

  function earnedPoints(lines) {
    // The whole order counts, and only full dollars earn: USD 5.50 gives 5 points.
    const cents = lines.reduce((total, line) => total + (hasPrice(line) ? Math.round(line.price * 100) * line.quantity : 0), 0);
    return Math.floor(cents * pointsPerDollar / 100);
  }

  // Orders of a deleted customer stay in the sales record under this name, without the phone number.
  const deletedCustomer = 'Deleted customer';

  function checkCustomerDeletion(orders) {
    if (orders.some(orderActive)) throw new Error('This customer has an active order. Complete or cancel it before deleting them.');
  }

  function customerOrder(order) {
    if (!order.lines.some(line => line.photoRef)) return order;
    return { ...order, lines: order.lines.map(({ photoRef, ...line }) => line) };
  }

  function revisePickupOrder(order, items, request, exchangeRate) {
    if (!pickupEditable(order)) throw new Error('Only active pickup orders can be edited.');
    const lines = orderLines(items, request?.lines, { exchangeRate, previous: order.lines });
    const quantities = new Map(order.lines.map(line => [line.itemId, line.quantity]));
    if (lines.length === order.lines.length && lines.every(line => quantities.get(line.itemId) === line.quantity)) return order;
    checkOrderRevision(order, request?.updatedAt);
    return {
      ...order, lines, status: order.status === 'Ready' ? 'Preparing' : order.status,
      pointsEarned: earnedPoints(lines), updatedAt: nextOrderUpdate(order)
    };
  }

  function requirePointsAmount(value) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error('Enter a positive whole number of points.');
    return value;
  }

  function validateExchangeRateChange(rate, current, expected) {
    if (!Number.isFinite(rate) || rate <= 0 || rate > Number.MAX_SAFE_INTEGER) {
      throw new Error('Enter a positive LBP-per-USD exchange rate.');
    }
    if (rate !== current && current !== expected) {
      throw new Error('The exchange rate changed. Review the current rate and try again.');
    }
  }

  // Stamp card: each in-store QR scan adds one stamp per Beirut calendar day. When the card
  // is full the cashier gives a gift of their choice, and the card starts again from zero.
  function visitProgram(request, { saving = false } = {}) {
    const gift = String(request?.gift ?? '').trim();
    const target = request?.target;
    if (!Number.isSafeInteger(target) || target < 1 || (saving && target > maxStamps)) {
      throw new Error(`Enter a number of stamps from 1 to ${maxStamps}.`);
    }
    if (gift.length > 120) throw new Error('Keep the gift description to 120 characters.');
    return { gift, target };
  }

  function visitProgress(events, program) {
    let count = 0;
    let used = 0;
    let giftsGiven = 0;
    for (const event of events) {
      if (event.type === 'visit') count += 1;
      if (event.type === 'gift') {
        used += event.visitsUsed;
        giftsGiven += 1;
      }
    }
    const available = Math.max(0, count - used);
    const target = program?.target || defaultStamps;
    return { count, used, giftsGiven, available, stamps: Math.min(available, target),
      gift: program?.gift || '', target, ready: available >= target };
  }

  function visitGift(events, program, request) {
    const id = requireRecordId(request?.id);
    const phone = requirePhone(request?.phone);
    const existing = events.find(event => event.id === id);
    if (existing) {
      if (existing.type !== 'gift' || existing.phone !== phone) throw new Error('This gift request has already been used.');
      return existing;
    }
    const gift = String(request?.gift ?? '').trim();
    if (!gift || gift.length > 120) throw new Error('Enter the gift you are giving, up to 120 characters.');
    const progress = visitProgress(events.filter(event => event.phone === phone), program);
    if (!progress.ready) throw new Error('This customer’s stamp card is not full yet.');
    if (request.used !== progress.used || request.target !== progress.target) {
      throw new Error('The stamp card changed. Refresh and try again.');
    }
    // Using every collected stamp resets the card to zero.
    return { id, phone, type: 'gift', day: '', recordedAt: new Date().toISOString(), gift, visitsUsed: progress.available };
  }

  function visitCustomers(profiles, events, program) {
    const people = new Map(profiles.map(profile => [profile.phone, profile]));
    const byPhone = new Map();
    for (const event of events) {
      if (!byPhone.has(event.phone)) byPhone.set(event.phone, []);
      byPhone.get(event.phone).push(event);
      if (!people.has(event.phone)) people.set(event.phone, { phone: event.phone });
    }
    return Array.from(people.values(), profile => ({
      ...profile, ...visitProgress(byPhone.get(profile.phone) || [], program)
    }));
  }

  // Spin the wheel: staff choose the slices, their chances and how many of each prize can be
  // won before staff reset the spins. The server picks the result so it cannot be changed in the
  // browser, and each signed-in phone number gets one spin until staff reset the spins (a new round).
  const maxWheelSlices = 12;
  const wheelCodeLetters = 'ACDEFGHJKMNPQRTUVWXY3479';

  function wheelSetup(request) {
    const slices = request?.slices;
    if (!Array.isArray(slices) || slices.length < 2 || slices.length > maxWheelSlices) {
      throw new Error(`The wheel needs 2 to ${maxWheelSlices} slices.`);
    }
    const ids = new Set();
    const clean = slices.map((slice, index) => {
      const id = requireRecordId(slice?.id);
      if (ids.has(id)) throw new Error('Each slice needs its own ID.');
      ids.add(id);
      const label = String(slice?.label ?? '').trim().replace(/\s+/g, ' ');
      if (!label || label.length > 32) throw new Error(`Name slice ${index + 1} in up to 32 characters.`);
      if (typeof slice.win !== 'boolean') throw new Error(`Choose whether "${label}" is a prize.`);
      const chance = slice.chance;
      if (!Number.isSafeInteger(chance) || chance < 0 || chance > 100) {
        throw new Error(`Enter a chance from 0 to 100 for "${label}".`);
      }
      const stock = slice.win ? slice.stock ?? null : null;
      if (stock !== null && (!Number.isSafeInteger(stock) || stock < 0 || stock > 100000)) {
        throw new Error(`Enter a stock of 0 or more for "${label}", or leave it empty for no limit.`);
      }
      return { id, label, win: slice.win, chance, stock };
    });
    const total = clean.reduce((sum, slice) => sum + slice.chance, 0);
    if (total !== 100) throw new Error(`The chances add up to ${total}%. Change them so they add up to 100%.`);
    if (!clean.some(slice => slice.win && slice.chance > 0)) throw new Error('Give at least one prize a chance above 0%.');
    const validDays = request?.validDays;
    if (!Number.isSafeInteger(validDays) || validDays < 1 || validDays > 90) {
      throw new Error('Prizes must be collectable for 1 to 90 days.');
    }
    return { active: request.active === true, validDays, slices: clean };
  }

  function saveWheel(previous, request, newId, now = new Date()) {
    const details = wheelSetup(request);
    return {
      round: previous?.round || newId(),
      roundStartedAt: previous?.roundStartedAt || now.toISOString(),
      ...details,
      updatedAt: now.toISOString()
    };
  }

  function newWheelRound(wheel, expectedRound, newId, now = new Date()) {
    if (!wheel) throw new Error('Save the wheel before starting a round.');
    // A second click (or another cashier) already started the new round.
    if (expectedRound !== wheel.round) return wheel;
    return { ...wheel, round: newId(), roundStartedAt: now.toISOString() };
  }

  function wheelWins(wheel, spins) {
    const won = Object.fromEntries(wheel.slices.map(slice => [slice.id, 0]));
    for (const spin of spins) {
      if (spin.round === wheel.round && spin.win && Object.prototype.hasOwnProperty.call(won, spin.sliceId)) won[spin.sliceId] += 1;
    }
    return won;
  }

  // A slice can come up while it has a chance and, for prizes, stock left in this round.
  // When a prize runs out its chance is shared by the slices that are left.
  function pickWheelSlice(wheel, spins, random = Math.random) {
    const won = wheelWins(wheel, spins);
    const open = wheel.slices.filter(slice => slice.chance > 0 &&
      (!slice.win || slice.stock === null || won[slice.id] < slice.stock));
    const total = open.reduce((sum, slice) => sum + slice.chance, 0);
    if (!total) {
      const noPrize = wheel.slices.find(slice => !slice.win);
      if (noPrize) return noPrize;
      throw new Error('Every prize on the wheel has been won. Check back soon.');
    }
    let point = random() * total;
    for (const slice of open) {
      point -= slice.chance;
      if (point < 0) return slice;
    }
    return open[open.length - 1];
  }

  function wheelCode(hex) {
    const digits = String(hex).replace(/[^0-9a-f]/gi, '');
    let code = '';
    for (let index = 0; code.length < 6; index += 2) {
      code += wheelCodeLetters[parseInt(digits.slice(index, index + 2), 16) % wheelCodeLetters.length];
    }
    return code;
  }

  function wheelCodeText(value) {
    return phoneText(value).toUpperCase().replace(/[\s-]/g, '');
  }

  function spinWheel(wheel, spins, request, { random = Math.random, newHex, now = new Date() } = {}) {
    const id = requireRecordId(request?.id);
    const phone = requirePhone(request?.phone);
    const repeat = spins.find(spin => spin.id === id);
    if (repeat) {
      if (repeat.phone !== phone) throw new Error('This spin request has already been used.');
      return { spin: repeat, alreadySpun: false };
    }
    if (!wheel?.active) throw new Error('The wheel is closed right now.');
    const previous = spins.find(spin => spin.phone === phone && spin.round === wheel.round);
    if (previous) return { spin: previous, alreadySpun: true };
    const slice = pickWheelSlice(wheel, spins, random);
    let code = '';
    if (slice.win) {
      const taken = new Set(spins.map(spin => spin.code).filter(Boolean));
      for (let attempt = 0; !code || taken.has(code); attempt += 1) {
        if (attempt === 20) throw new Error('A prize code could not be created. Spin again.');
        code = wheelCode(newHex());
      }
    }
    return {
      alreadySpun: false,
      spin: {
        id, round: wheel.round, phone, name: String(request.name || '').trim(), sliceId: slice.id, prize: slice.label,
        win: slice.win, code, spunAt: now.toISOString(),
        validUntil: slice.win ? new Date(now.getTime() + wheel.validDays * 86400000).toISOString() : '', redeemedAt: ''
      }
    };
  }

  function wheelStatus(spin, now = Date.now()) {
    if (!spin.win) return 'No prize';
    if (spin.redeemedAt) return 'Redeemed';
    return Date.parse(spin.validUntil) < now ? 'Expired' : 'Unused';
  }

  function customerSpin(spin, now) {
    const { id, sliceId, prize, win, code, spunAt, validUntil, redeemedAt } = spin;
    return { id, sliceId, prize, win, code, spunAt, validUntil, redeemedAt, status: wheelStatus(spin, now) };
  }

  // What a customer sees: the slices (never the chances or stock), their spin since the last reset,
  // and every prize they have not collected yet.
  function customerWheel(wheel, spins, phone, now = Date.now()) {
    const mine = spins.filter(spin => spin.phone === phone).sort((a, b) => b.spunAt.localeCompare(a.spunAt));
    const current = wheel ? mine.find(spin => spin.round === wheel.round) : null;
    const open = Boolean(wheel?.active);
    return {
      open,
      canSpin: open && !current,
      slices: wheel && (open || current) ? wheel.slices.map(({ id, label, win }) => ({ id, label, win })) : [],
      spin: current ? customerSpin(current, now) : null,
      prizes: mine.map(spin => customerSpin(spin, now)).filter(spin => spin.status === 'Unused')
    };
  }

  function wheelDashboard(wheel, spins, now = Date.now()) {
    const won = wheel ? wheelWins(wheel, spins) : {};
    const round = wheel ? spins.filter(spin => spin.round === wheel.round) : [];
    return {
      wheel: wheel ? { ...wheel, slices: wheel.slices.map(slice => ({ ...slice, won: won[slice.id] })) } : null,
      round: {
        spins: round.length,
        won: round.filter(spin => spin.win).length,
        given: round.filter(spin => spin.win && spin.redeemedAt).length
      },
      spins: spins.slice().sort((a, b) => b.spunAt.localeCompare(a.spunAt))
        .map(spin => ({ ...spin, status: wheelStatus(spin, now) }))
    };
  }

  function redeemWheelPrize(spins, request, now = new Date()) {
    const code = wheelCodeText(request?.code);
    if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error('Enter the 6-character prize code.');
    const spin = spins.find(entry => entry.win && entry.code === code);
    if (!spin) throw new Error('No prize has this code. Check the code on the customer’s phone.');
    if (spin.redeemedAt) throw new Error('This prize has already been given.');
    if (Date.parse(spin.validUntil) < now.getTime()) throw new Error('This prize code has expired.');
    return { ...spin, redeemedAt: now.toISOString() };
  }

  function requireRecordId(value) {
    const id = String(value ?? '').trim();
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error('Invalid record ID.');
    return id;
  }

  function linkCounterSale(order, phone) {
    if (!order || (order.kind && order.kind !== 'counter') || order.status !== 'Completed') {
      throw new Error('Only completed counter sales can earn points this way.');
    }
    if (order.customerName === deletedCustomer) throw new Error('This sale belonged to a deleted customer.');
    if (order.customerPhone) {
      if (order.customerPhone !== phone) throw new Error('This sale already has points credited to a phone number.');
      return order;
    }
    return { ...order, kind: 'counter', customerPhone: phone, pointsEarned: earnedPoints(order.lines), updatedAt: new Date().toISOString() };
  }

  return { pointsPerDollar, maxQuantity, maxCustomLines, maxStamps, defaultStamps, noAccountMessage, phoneText, normalizePhone, requirePhone,
    customerPin, customerPinMinLength, customerPinMaxLength, orderActive, nextStatus, pickupEditable,
    orderRevision, checkOrderRevision, nextOrderUpdate, staffQueue, hasPrice, catalogPrice, editCatalogPrice, catalogRate,
    catalogName, catalogChanges, catalogHidden, catalogNotes, customerNames,
    orderLines, customCategory, customItem, customPrice, earnedPoints, deletedCustomer, checkCustomerDeletion, customerOrder, revisePickupOrder,
    requirePointsAmount, requireRecordId, linkCounterSale, validateExchangeRateChange,
    pickupTimeZone, pickupHours, pickupPausedMessage, pickupClosedMessage, pickupClosure, categoryPaths,
    visitProgram, visitProgress, visitGift, visitCustomers,
    maxWheelSlices, wheelSetup, saveWheel, newWheelRound, wheelWins, pickWheelSlice, wheelCode, wheelCodeText, spinWheel,
    wheelStatus, customerSpin, customerWheel, wheelDashboard, redeemWheelPrize };
})();
