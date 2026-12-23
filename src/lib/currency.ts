/** Product conversion uses the same whole-lira rounding as the database. */
export const usdToSyp = (usd: number, exchangeRate: number): number =>
  Math.round(usd * exchangeRate);

/** Zero represents an unavailable or invalid exchange rate. */
export const parseExchangeRate = (value: string | number | null | undefined): number => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value.trim()))) return 0;
  const rate = Number(value);
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
};
