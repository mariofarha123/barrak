const BARRAK = (() => {
  const pointsPerItem = 10;
  const maxQuantity = 99;

  function phoneText(value) {
    return String(value ?? '').trim().normalize('NFKC')
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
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

  function orderLines(items, selections) {
    if (!Array.isArray(selections) || !selections.length || selections.length > items.length) {
      throw new Error('Add valid items before submitting the order.');
    }
    const byId = new Map(items.map(item => [item.id, item]));
    const usedIds = new Set();
    return selections.map(line => {
      const item = byId.get(line?.itemId);
      if (!item) throw new Error('An item is currently unavailable.');
      const quantity = line.quantity;
      if (usedIds.has(item.id) || !Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) {
        throw new Error(`Each item needs a quantity between 1 and ${maxQuantity}.`);
      }
      usedIds.add(item.id);
      return { itemId: item.id, quantity, name: item.name };
    });
  }

  function earnedPoints(lines) {
    return lines.reduce((total, line) => total + line.quantity, 0) * pointsPerItem;
  }

  function revisePickupOrder(order, items, request) {
    if (!pickupEditable(order)) throw new Error('Only active pickup orders can be edited.');
    const lines = orderLines(items, request?.lines);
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

  function visitProgram(request) {
    const gift = String(request?.gift ?? '').trim();
    const target = request?.target;
    if (!Number.isSafeInteger(target) || target < 1) throw new Error('Enter a whole number of visits greater than zero.');
    if (!gift || gift.length > 120) throw new Error('Enter a gift or promotion of up to 120 characters.');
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
    return { count, used, giftsGiven, available, gift: program?.gift || '', target: program?.target || 0,
      ready: Boolean(program && available >= program.target) };
  }

  function visitGift(events, program, request) {
    const id = requireRecordId(request?.id);
    const phone = requirePhone(request?.phone);
    const existing = events.find(event => event.id === id);
    if (existing) {
      if (existing.type !== 'gift' || existing.phone !== phone) throw new Error('This gift request has already been used.');
      return existing;
    }
    const progress = visitProgress(events.filter(event => event.phone === phone), program);
    if (!progress.ready) throw new Error('This customer has not earned a visit gift yet.');
    if (request.used !== progress.used || request.target !== progress.target || request.gift !== progress.gift) {
      throw new Error('The gift or visit count changed. Refresh the customer list and try again.');
    }
    return { id, phone, type: 'gift', day: '', recordedAt: new Date().toISOString(), gift: progress.gift, visitsUsed: progress.target };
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

  function requireRecordId(value) {
    const id = String(value ?? '').trim();
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error('Invalid record ID.');
    return id;
  }

  function linkCounterSale(order, phone) {
    if (!order || (order.kind && order.kind !== 'counter') || order.status !== 'Completed') {
      throw new Error('Only completed counter sales can earn points this way.');
    }
    if (order.customerPhone) {
      if (order.customerPhone !== phone) throw new Error('This sale already has points credited to a phone number.');
      return order;
    }
    return { ...order, kind: 'counter', customerPhone: phone, pointsEarned: earnedPoints(order.lines), updatedAt: new Date().toISOString() };
  }

  return { pointsPerItem, maxQuantity, phoneText, requirePhone, orderActive, nextStatus, pickupEditable,
    orderRevision, checkOrderRevision, nextOrderUpdate, staffQueue, orderLines, earnedPoints, revisePickupOrder,
    requirePointsAmount, requireRecordId, linkCounterSale, validateExchangeRateChange,
    visitProgram, visitProgress, visitGift, visitCustomers };
})();
