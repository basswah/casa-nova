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

const unitPriceForLineTotal = (total: number, quantity: number, scale: number): number => {
  const unitScale = 1_000_000;
  let unitPrice = Math.round((total / quantity) * unitScale) / unitScale;
  const target = Math.round(total * scale);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = Math.round(unitPrice * quantity * scale);
    if (actual === target) return unitPrice;
    unitPrice += (actual < target ? 1 : -1) / unitScale;
  }
  return unitPrice;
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
  const sypTotals = allocateMinorUnits(items.map(item => item.unit_price_syp * item.quantity * factor), 1);
  const pricedItems = items.map((item, index) => ({
    ...item,
    unit_price_usd: unitPriceForLineTotal(usdTotals[index], item.quantity, 100),
    unit_price_syp: unitPriceForLineTotal(sypTotals[index], item.quantity, 1),
    line_total_usd: usdTotals[index],
    line_total_syp: sypTotals[index],
  }));
  return {
    items: pricedItems,
    totalUsd: usdTotals.reduce((sum, amount) => sum + amount, 0),
    totalSyp: sypTotals.reduce((sum, amount) => sum + amount, 0),
  };
};
