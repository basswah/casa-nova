import { useTranslation } from 'react-i18next';
import { useProducts } from '@/features/inventory/hooks/useProducts';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';
import type { PurchaseOrderItem } from '@/types/purchases';

interface POItemsTableProps {
  items: PurchaseOrderItem[];
}

export const POItemsTable = ({ items }: POItemsTableProps) => {
  const { t } = useTranslation();
  const { data: products = [], error, retry } = useProducts();
  if (!items.length) return <p className="text-sm text-brand-muted">{t('common.noData')}</p>;
  const legacy = items.some(item => !item.product_name_snapshot);
  const name = (item: PurchaseOrderItem) => {
    if (item.product_name_snapshot) return item.product_name_snapshot;
    const current = products.find(product => product.id === item.product_id);
    return current ? t('purchases.currentProductName', { name: current.name }) :
      item.product_id ? t('purchases.legacyProductId', { id: item.product_id }) : t('purchases.unknownProductName');
  };
  const fields = (item: PurchaseOrderItem) => [
    { label: t('common.quantity'), value: String(item.quantity) },
    { label: t('purchases.unitUsd'), value: `$${item.unit_price_usd.toFixed(2)}` },
    { label: t('purchases.unitSyp'), value: item.unit_price_syp.toLocaleString() },
    { label: t('purchases.lineUsd'), value: `$${item.line_total_usd.toFixed(2)}` },
    { label: t('purchases.lineSyp'), value: item.line_total_syp.toLocaleString() },
  ];
  return (
    <div className="space-y-3">
      {legacy && error && <QueryErrorState onRetry={() => void retry()} />}
      <div className="space-y-3 md:hidden">
        {items.map(item => <article key={item.id} className="rounded-xl border border-brand-border p-4">
          <h4 className="mb-3 break-words font-semibold text-brand-light">{name(item)}</h4>
          <dl className="grid grid-cols-2 gap-3">
            {fields(item).map(field => <div key={field.label}>
              <dt className="text-xs text-brand-muted">{field.label}</dt>
              <dd className="font-mono text-sm text-brand-light">{field.value}</dd>
            </div>)}
          </dl>
        </article>)}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-brand-border md:block">
        <table className="min-w-full divide-y divide-brand-border">
          <thead><tr>
            {[t('purchases.product'), ...fields(items[0]).map(field => field.label)].map(label =>
              <th key={label} scope="col" className="px-3 py-3 text-start text-xs text-brand-muted">{label}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-brand-border">
            {items.map(item => <tr key={item.id}>
              <th scope="row" className="px-3 py-3 text-start text-sm font-medium text-brand-light break-words">{name(item)}</th>
              {fields(item).map(field => <td key={field.label} className="px-3 py-3 text-sm font-mono text-brand-light">{field.value}</td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
};
