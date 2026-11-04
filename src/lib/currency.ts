/** Product conversion uses the same whole-lira rounding as the database. */
export const usdToSyp = (usd: number, exchangeRate: number): number =>
  Math.round(usd * exchangeRate);
