import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { invalidateBusinessQueries, invalidateCatalogQueries } from '../invalidate-business-queries';

describe('business query invalidation', () => {
  it('refreshes return, consignment, report and inventory data after a sales return', async () => {
    const client = new QueryClient();
    const keys = ['returns', 'consignment-sales', 'reports', 'dashboard', 'products', 'sales-orders'];
    for (const key of keys) client.setQueryData([key, 'detail'], 1);
    await invalidateBusinessQueries(client, 'sales_return');
    for (const key of keys) expect(client.getQueryState([key, 'detail'])?.isInvalidated).toBe(true);
  });

  it('refreshes product names and dashboard counts when archiving a product', async () => {
    const client = new QueryClient();
    client.setQueryData(['product-names'], []);
    client.setQueryData(['dashboard'], {});
    await invalidateCatalogQueries(client);
    expect(client.getQueryState(['product-names'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['dashboard'])?.isInvalidated).toBe(true);
  });
});
