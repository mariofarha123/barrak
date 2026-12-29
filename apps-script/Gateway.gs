let gatewayStaff_ = false;

function doPost(event) {
  const raw = event?.postData?.contents;
  if (!raw || raw.length > 2300000) return gatewayResponse_({ error: 'Invalid request.' });
  try {
    startRequest_();
    const request = JSON.parse(raw);
    const { key, method, args, staff } = request;
    // The website's own browser code has no gateway key; it signs people in through Direct.gs.
    if (key === undefined) return gatewayResponse_({ result: directRequest_(request) ?? null });
    const expected = PropertiesService.getScriptProperties().getProperty('BARRAK_GATEWAY_KEY');
    if (!gatewayKeyMatches_(key, expected)) {
      return gatewayResponse_({ error: 'Website connection unavailable.' });
    }
    if (typeof method !== 'string' || !Array.isArray(args) || args.length > 8) {
      return gatewayResponse_({ error: 'Invalid request.' });
    }
    const { customerActions, staffActions } = gatewayActions_();
    const methodIsStaff = Object.prototype.hasOwnProperty.call(staffActions, method);
    if ((!methodIsStaff && !Object.prototype.hasOwnProperty.call(customerActions, method)) ||
        (methodIsStaff && staff !== true)) {
      return gatewayResponse_({ error: 'This action is unavailable.' });
    }
    gatewayStaff_ = methodIsStaff;
    const result = (methodIsStaff ? staffActions : customerActions)[method](...args);
    return gatewayResponse_({ result: result ?? null });
  } catch (error) {
    const message = error.name === 'Error' && typeof error.message === 'string' && error.message.length <= 300
      ? error.message : 'The request could not be completed. Try again shortly.';
    return gatewayResponse_({ error: message });
  } finally {
    gatewayStaff_ = false;
  }
}

function gatewayActions_() {
  return {
    customerActions: {
      getCustomerVerifier: getCustomerVerifier_, openCustomerSession: openCustomerSession_,
      activateCustomerAccount: activateCustomerAccount_, endCustomerSession, getCustomerSession, getCustomerDashboard,
      getCustomerActivity, placeCustomerOrder, getCustomerItemPhoto, getCustomerVisits, recordCustomerVisit,
      getCustomerWheel, spinWheel
    },
    staffActions: {
      getDashboard, getStaffOrders, saveExchangeRate, createItem, saveItemPrice, saveItemPhoto, saveCatalogItem, deleteCatalogItem, getItemPhoto, lookupCustomer,
      saveCatalogCategory, deleteCatalogCategory,
      savePickupOrdering,
      completeCounterSale, creditCounterSale, redeemPoints, editPickupOrder, updateOrderStatus, deleteOrder,
      getVisitDashboard, saveVisitProgram, saveVisitQr, redeemVisitGift,
      getWheelDashboard, saveWheel, startWheelRound, redeemWheelPrize, deleteCustomer, issueCustomerSetup: issueCustomerSetup_
    }
  };
}

function gatewayKeyMatches_(key, expected) {
  if (!expected || expected.length < 32 || expected.length > 256 || typeof key !== 'string' || key.length > 256) {
    return false;
  }
  const algorithm = Utilities.DigestAlgorithm.SHA_256;
  const actual = Utilities.computeDigest(algorithm, key, Utilities.Charset.UTF_8);
  const target = Utilities.computeDigest(algorithm, expected, Utilities.Charset.UTF_8);
  let different = 0;
  for (let index = 0; index < target.length; index++) different |= actual[index] ^ target[index];
  return different === 0;
}

function gatewayResponse_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
