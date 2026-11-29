const COURT_SERVICE_FEE_PAISE = 100000;
const E_CHALLAN_SERVICE_FEE_PAISE = 10000;
const GST_RATE_PERCENT = 18;

export function calculateChallanPayment(challans) {
  if (!Array.isArray(challans) || challans.length === 0) {
    throw new TypeError('At least one challan is required');
  }

  let subtotalPaise = 0;
  let serviceFeePaise = 0;
  let courtChallanCount = 0;

  for (const challan of challans) {
    const amount = challan?.amount;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      throw new TypeError('Each challan must have a valid amount');
    }

    subtotalPaise += Math.round(amount * 100);
    const sentToRegCourt =
      challan.sentToRegCourt === true ||
      (typeof challan.sentToRegCourt === 'string' && challan.sentToRegCourt.trim().toLowerCase() === 'yes');
    const isCourtChallan = Boolean(
        challan.isCourtChallan === true ||
        challan.courtChallan === true ||
      sentToRegCourt ||
      (typeof challan.courtName === 'string' && challan.courtName.trim())
    );
    if (isCourtChallan) {
      serviceFeePaise += COURT_SERVICE_FEE_PAISE;
      courtChallanCount += 1;
    } else {
      serviceFeePaise += E_CHALLAN_SERVICE_FEE_PAISE;
    }
  }

  if (!Number.isSafeInteger(subtotalPaise) || !Number.isSafeInteger(serviceFeePaise)) {
    throw new RangeError('Challan payment amount is too large');
  }

  const gstPaise = Math.round((serviceFeePaise * GST_RATE_PERCENT) / 100);
  const totalPaise = subtotalPaise + serviceFeePaise + gstPaise;
  if (!Number.isSafeInteger(totalPaise)) {
    throw new RangeError('Challan payment amount is too large');
  }

  return {
    subtotal: subtotalPaise / 100,
    serviceFee: serviceFeePaise / 100,
    gstAmount: gstPaise / 100,
    convenienceFee: (serviceFeePaise + gstPaise) / 100,
    total: totalPaise / 100,
    totalPaise,
    challanCount: challans.length,
    courtChallanCount,
    eChallanCount: challans.length - courtChallanCount
  };
}
