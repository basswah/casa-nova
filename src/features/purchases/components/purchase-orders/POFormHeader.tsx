import { useTranslation } from 'react-i18next';
import { Building } from '@phosphor-icons/react';
import type { Supplier } from '@/types/purchases';

interface POFormHeaderProps {
  supplierId: string;
  suppliers: Supplier[];
  onChange: (id: string) => void;
}

export const POFormHeader = ({ supplierId, suppliers, onChange }: POFormHeaderProps) => {
  const { t } = useTranslation();
  return (
    <div>
      <label htmlFor="po-supplier" className="block text-xs font-medium text-brand-muted mb-1.5 tracking-wide">
        {t('purchases.supplier')}
      </label>
      <div className="relative">
        <div aria-hidden="true" className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-brand-muted">
          <Building size={16} />
        </div>
        <select
          id="po-supplier"
          data-dialog-autofocus
          value={supplierId}
          onChange={(e) => onChange(e.target.value)}
          className="w-full ps-10 pe-4 py-2.5 bg-brand-dark border border-brand-border rounded-xl text-sm text-brand-light focus:outline-none focus:ring-2 focus:ring-brand-accent/25 focus:border-brand-accent/60 hover:border-brand-accent/20 transition-all duration-300 ease-out-expo appearance-none"
        >
          <option value="">{t('purchases.selectSupplier')}</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </div>
    </div>
  );
};
