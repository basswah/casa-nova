export const purchaseStatusKey = (status: string) =>
  ['pending', 'received', 'cancelled'].includes(status) ? `purchases.status.${status}` : 'common.unknown';
