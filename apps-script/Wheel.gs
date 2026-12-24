// Spin the wheel. Three sheets keep the data readable for staff:
//   Wheel Setup  – one row: the current round, whether the wheel is on, and how long prizes last.
//   Wheel Slices – one row per slice, in wheel order (Type is "Prize" or "No prize"; an empty Stock means no limit).
//   Wheel Spins  – one row per spin with the customer, the prize, its code, and whether it was collected.
const WHEEL_SETUP_HEADERS = ['Round', 'RoundStartedAt', 'Status', 'ValidDays', 'UpdatedAt'];
const WHEEL_SLICE_HEADERS = ['SliceID', 'Prize', 'Type', 'Chance', 'Stock'];
const WHEEL_SPIN_HEADERS = ['SpinID', 'SpunAt', 'Round', 'Phone', 'CustomerName', 'SliceID', 'Prize', 'PrizeCode', 'ValidUntil', 'Status', 'RedeemedAt'];

function readWheel_(book) {
  const setup = commerceRows_(commerceTable_(book, 'Wheel Setup', WHEEL_SETUP_HEADERS, false), WHEEL_SETUP_HEADERS)[0];
  if (!setup?.[0]) return null;
  const slices = commerceRows_(commerceTable_(book, 'Wheel Slices', WHEEL_SLICE_HEADERS, false), WHEEL_SLICE_HEADERS)
    .filter(row => row[0])
    .map(row => ({
      id: text_(row[0]), label: text_(row[1]), win: text_(row[2]) !== 'No prize', chance: Number(row[3]) || 0,
      stock: text_(row[2]) === 'No prize' || text_(row[4]) === '' ? null : Number(row[4])
    }));
  return {
    round: text_(setup[0]), roundStartedAt: text_(setup[1]), active: text_(setup[2]) === 'On' && slices.length >= 2,
    validDays: Number(setup[3]) || 7, updatedAt: text_(setup[4]), slices
  };
}

function readWheelSpins_(book) {
  const sheet = commerceTable_(book, 'Wheel Spins', WHEEL_SPIN_HEADERS, false);
  return commerceRows_(sheet, WHEEL_SPIN_HEADERS).map((row, index) => row[0] ? {
    id: text_(row[0]), spunAt: text_(row[1]), round: text_(row[2]), phone: text_(row[3]), name: text_(row[4]),
    sliceId: text_(row[5]), prize: text_(row[6]), code: text_(row[7]), validUntil: text_(row[8]),
    win: text_(row[9]) !== 'No prize', redeemedAt: text_(row[10]), row: index + 2
  } : null).filter(Boolean);
}

function publicSpin_({ row, ...spin }) {
  return spin;
}

function customerWheel_(book, phone) {
  return BARRAK.customerWheel(readWheel_(book), readWheelSpins_(book), phone);
}

function getCustomerWheel(token) {
  const phone = sessionPhone_(token);
  return withWriteLock_(() => customerWheel_(openBook_(), phone));
}

function spinWheel(token, requestId) {
  const phone = sessionPhone_(token);
  return withWriteLock_(() => {
    const book = openBook_();
    const account = customerAccount_(book, phone);
    if (!account) throw new Error('Sign in again to spin the wheel.');
    const wheel = readWheel_(book);
    const spins = readWheelSpins_(book);
    const result = BARRAK.spinWheel(wheel, spins, { id: requestId, phone, name: accountName_(account) }, {
      newHex: () => Utilities.getUuid()
    });
    const spin = result.spin;
    if (!spins.some(entry => entry.id === spin.id)) {
      const sheet = commerceTable_(book, 'Wheel Spins', WHEEL_SPIN_HEADERS, true);
      applyCommerceWrites_(book, [appendCells_(sheet, [
        spin.id, new Date(spin.spunAt), spin.round, spin.phone, spin.name, spin.sliceId, spin.prize,
        spin.code, spin.validUntil ? new Date(spin.validUntil) : '', spin.win ? 'Unused' : 'No prize', ''
      ])]);
      spins.push(spin);
    }
    return { alreadySpun: result.alreadySpun, spin: BARRAK.customerSpin(spin), wheel: BARRAK.customerWheel(wheel, spins, phone) };
  });
}

function getWheelDashboard() {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const dashboard = BARRAK.wheelDashboard(readWheel_(book), readWheelSpins_(book));
    return { ...dashboard, spins: dashboard.spins.map(publicSpin_) };
  });
}

function saveWheel(request) {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const previous = readWheel_(book);
    const wheel = BARRAK.saveWheel(previous, request, () => Utilities.getUuid());
    writeWheel_(book, wheel, previous?.slices.length || 0);
    return BARRAK.wheelDashboard(wheel, readWheelSpins_(book)).wheel;
  });
}

function startWheelRound(expectedRound) {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const current = readWheel_(book);
    const wheel = BARRAK.newWheelRound(current, text_(expectedRound), () => Utilities.getUuid());
    if (wheel !== current) {
      const setup = commerceTable_(book, 'Wheel Setup', WHEEL_SETUP_HEADERS, true);
      applyCommerceWrites_(book, [setCells_(setup, 2, 0, [wheel.round, new Date(wheel.roundStartedAt)])]);
    }
    return BARRAK.wheelDashboard(wheel, readWheelSpins_(book)).wheel;
  });
}

function redeemWheelPrize(request) {
  requireStaff_();
  return withWriteLock_(() => {
    const book = openBook_();
    const spins = readWheelSpins_(book);
    const redeemed = BARRAK.redeemWheelPrize(spins, request);
    const sheet = commerceTable_(book, 'Wheel Spins', WHEEL_SPIN_HEADERS, true);
    applyCommerceWrites_(book, [setCells_(sheet, redeemed.row, 9, ['Redeemed', new Date(redeemed.redeemedAt)])]);
    return { ...publicSpin_(redeemed), status: 'Redeemed' };
  });
}

function writeWheel_(book, wheel, previousSlices) {
  const setup = commerceTable_(book, 'Wheel Setup', WHEEL_SETUP_HEADERS, true);
  const slices = commerceTable_(book, 'Wheel Slices', WHEEL_SLICE_HEADERS, true);
  const writes = [setCells_(setup, 2, 0, [
    wheel.round, new Date(wheel.roundStartedAt), wheel.active ? 'On' : 'Off', wheel.validDays, new Date(wheel.updatedAt)
  ])];
  wheel.slices.forEach((slice, index) => {
    writes.push(setCells_(slices, index + 2, 0, [
      slice.id, slice.label, slice.win ? 'Prize' : 'No prize', slice.chance, slice.stock === null ? '' : slice.stock
    ]));
  });
  // Clear rows left over from a wheel that had more slices.
  for (let row = wheel.slices.length + 2; row < previousSlices + 2; row += 1) {
    writes.push(setCells_(slices, row, 0, ['', '', '', '', '']));
  }
  applyCommerceWrites_(book, writes);
}
