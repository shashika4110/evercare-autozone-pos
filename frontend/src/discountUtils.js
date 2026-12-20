export const DISCOUNT_TYPES = {
  PERCENTAGE: 'PERCENTAGE',
  FIXED_AMOUNT: 'FIXED_AMOUNT',
}

export function round2(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return 0
  return Math.round((num + Number.EPSILON) * 100) / 100
}

export function formatRs(value) {
  const amount = round2(value)
  return `Rs. ${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatPct(value) {
  const pct = round2(value)
  if (Number.isInteger(pct)) return `${pct}%`
  return `${pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`
}

export function calculateDiscount({
  originalPrice,
  discountType = DISCOUNT_TYPES.PERCENTAGE,
  discountValue = 0,
  purchasePrice = 0,
}) {
  const price = Math.max(0, round2(originalPrice))
  const cost = Math.max(0, round2(purchasePrice))
  const type = discountType === DISCOUNT_TYPES.FIXED_AMOUNT
    ? DISCOUNT_TYPES.FIXED_AMOUNT
    : DISCOUNT_TYPES.PERCENTAGE
  const rawVal = discountValue === '' || discountValue === null || discountValue === undefined
    ? 0
    : Number(discountValue)
  const value = Number.isFinite(rawVal) ? round2(rawVal) : 0

  if (!Number.isFinite(rawVal) || value < 0) {
    return {
      originalPrice: price,
      discountType: type,
      discountValue: value,
      discountAmount: 0,
      equivalentPercentage: 0,
      finalPrice: price,
      isValid: false,
      warning: 'Discount value cannot be negative.',
    }
  }

  if (type === DISCOUNT_TYPES.PERCENTAGE && value > 100) {
    return {
      originalPrice: price,
      discountType: type,
      discountValue: value,
      discountAmount: price,
      equivalentPercentage: 100,
      finalPrice: 0,
      isValid: false,
      warning: 'Percentage discount cannot exceed 100%.',
    }
  }

  const discountAmount = type === DISCOUNT_TYPES.PERCENTAGE
    ? round2((price * value) / 100)
    : value
  const equivalentPercentage = discountAmount === 0 || price <= 0
    ? 0
    : type === DISCOUNT_TYPES.PERCENTAGE
      ? value
      : round2((discountAmount / price) * 100)
  const finalPrice = round2(price - discountAmount)

  let isValid = true
  let warning = ''
  if (finalPrice <= cost) {
    isValid = false
    warning = discountAmount > 0
      ? `Discount cannot be applied! The final selling price (${formatRs(finalPrice)}) must be higher than the purchase price (${formatRs(cost)}). Please reduce the discount.`
      : `The final selling price (${formatRs(finalPrice)}) must be higher than the purchase price (${formatRs(cost)}).`
  }

  return {
    originalPrice: price,
    discountType: type,
    discountValue: value,
    discountAmount,
    equivalentPercentage,
    finalPrice,
    isValid,
    warning,
  }
}

export function formatLineDiscountDisplay(equivalentPercentage, discountAmount) {
  return `(${formatPct(equivalentPercentage)}) - ${formatRs(discountAmount)}`
}
