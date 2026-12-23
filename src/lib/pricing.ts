export interface PriceLineInput {
  product_id: string;
  quantity: number;
  unit_price_usd: number;
  unit_price_syp: number;
}

export interface PriceLine extends PriceLineInput {
  line_total_usd: number;
  line_total_syp: number;
}

export interface DiscountedPrice {
  items: PriceLine[];
  totalUsd: number;
  totalSyp: number;
}

export const roundMoney = (value: number): number =>
  Math.round((value + Number.EPSILON * Math.max(1, Math.abs(value))) * 100) / 100;

/** Purchase prices are stored at two decimals before generated line totals are calculated. */
export const pricePurchaseLine = (quantity: number, usd: number, exchangeRate: number) => {
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isFinite(usd) || usd <= 0
    || !Number.isFinite(exchangeRate) || exchangeRate <= 0) return null;
  const unit_price_usd = roundMoney(usd);
  const unit_price_syp = roundMoney(unit_price_usd * exchangeRate);
  if (!Number.isFinite(unit_price_syp) || unit_price_usd <= 0 || unit_price_syp <= 0) return null;
  return {
    quantity, unit_price_usd, unit_price_syp,
    line_total_usd: roundMoney(quantity * unit_price_usd),
    line_total_syp: roundMoney(quantity * unit_price_syp),
  };
};

const allocateMinorUnits = (amounts: number[], scale: number): number[] => {
  const scaled = amounts.map(amount => amount * scale);
  const allocated = scaled.map(value => Math.floor(value + 1e-9));
  const target = Math.round((amounts.reduce((sum, amount) => sum + amount, 0) + Number.EPSILON) * scale);
  let remainder = target - allocated.reduce((sum, amount) => sum + amount, 0);
  const order = scaled
    .map((value, index) => ({ index, fraction: value - Math.floor(value + 1e-9) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (remainder <= 0) break;
    allocated[index] += 1;
    remainder -= 1;
  }
  return allocated.map(value => value / scale);
};

const storedSalePrice = (total: number, quantity: number) => {
  // Sale unit prices have six decimals. Derive the line from that stored precision.
  const unitMicros = Math.round(total * 1_000_000 / quantity);
  return {
    unit: unitMicros / 1_000_000,
    line: Math.round(unitMicros * quantity / 10_000) / 100,
  };
};

export const priceDiscountedLines = (items: PriceLineInput[], discountPercent: number): DiscountedPrice => {
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new Error('Discount must be between 0 and 100');
  }
  if (items.some(item => !Number.isInteger(item.quantity) || item.quantity <= 0)) {
    throw new Error('Line quantities must be positive integers');
  }
  const factor = 1 - discountPercent / 100;
  const usdTotals = allocateMinorUnits(items.map(item => item.unit_price_usd * item.quantity * factor), 100);
  const sypTotals = allocateMinorUnits(items.map(item => item.unit_price_syp * item.quantity * factor), 100);
  const pricedItems = items.map((item, index) => {
    const usd = storedSalePrice(usdTotals[index], item.quantity);
    const syp = storedSalePrice(sypTotals[index], item.quantity);
    return {
      ...item, unit_price_usd: usd.unit, unit_price_syp: syp.unit,
      line_total_usd: usd.line, line_total_syp: syp.line,
    };
  });
  return {
    items: pricedItems,
    totalUsd: roundMoney(pricedItems.reduce((sum, item) => sum + item.line_total_usd, 0)),
    totalSyp: roundMoney(pricedItems.reduce((sum, item) => sum + item.line_total_syp, 0)),
  };
};
