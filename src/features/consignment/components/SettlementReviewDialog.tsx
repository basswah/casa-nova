import { useTranslation } from 'react-i18next';
import { Dialog } from '@/features/shared/components/Dialog';

interface SettlementReviewDialogProps {
  open: boolean;
  supplier: string;
  usd: number;
  syp: number;
  items: string[];
  onClose: () => void;
  onConfirm: () => void;
  pending?: boolean;
}

export function SettlementReviewDialog({ open, supplier, usd, syp, items, onClose, onConfirm, pending }: SettlementReviewDialogProps) {
  const { t, i18n } = useTranslation();
  const amount = new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(usd);
  const lira = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(syp);
  return (
    <Dialog open={open} label={t('consignment.reviewSettlement')} onClose={onClose} dismissible={!pending}>
      <div className="w-full max-w-md rounded-xl border border-brand-border bg-brand-dark p-6 space-y-4">
        <h2 className="text-lg font-semibold text-brand-light">{t('consignment.reviewSettlement')}</h2>
        <p className="text-brand-muted break-words">{supplier}</p>
        <ul className="max-h-48 overflow-y-auto list-disc ps-5 text-sm text-brand-light">
          {items.map((item, index) => <li key={index} className="break-words">{item}</li>)}
        </ul>
        <p className="font-semibold text-brand-light" dir="auto">{amount} USD · {lira} SYP</p>
        <div className="flex gap-3 justify-end">
          <button type="button" disabled={pending} onClick={onClose} className="rounded-lg border border-brand-border px-4 py-2">{t('common.cancel')}</button>
          <button type="button" disabled={pending} onClick={onConfirm} className="rounded-lg bg-brand-accent text-brand-on-accent px-4 py-2 disabled:opacity-50">{t('common.confirm')}</button>
        </div>
      </div>
    </Dialog>
  );
}
