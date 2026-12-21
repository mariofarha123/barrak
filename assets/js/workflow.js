const BARRAK = (() => {
  const pointsPerItem = 10;
  const maxQuantity = 99;

  function normalizePhone(value) {
    const digits = String(value ?? '').trim().normalize('NFKC')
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

  return { pointsPerItem, maxQuantity, requirePhone, orderActive, nextStatus, staffQueue, orderLines, earnedPoints };
})();
