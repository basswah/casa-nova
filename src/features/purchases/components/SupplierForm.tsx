import { Dialog } from '@/features/shared/components/Dialog';
import { useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Building, Phone, Sparkle } from '@phosphor-icons/react';
import { useCreateSupplier, useUpdateSupplier } from '@/features/purchases/hooks/useSuppliers';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import type { Supplier } from '@/types/purchases';

interface SupplierFormProps {
  open: boolean;
  onClose: () => void;
  supplier?: Supplier | null;
}

export const SupplierForm = ({ open, onClose, supplier }: SupplierFormProps) => {
  const { t } = useTranslation();
  const isEdit = !!supplier;
  const createSupplier = useCreateSupplier();
  const updateSupplier = useUpdateSupplier();
  const [name, setName] = useState(supplier?.name ?? '');
  const [contactInfo, setContactInfo] = useState(supplier?.contact_info ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const retryCreate = useRetryableOperation('supplier_create');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLock.current) return;
    setError(null);
    if (!name.trim()) {
      setError(t('supplierForm.nameRequired'));
      return;
    }
    saveLock.current = true;
    setSaving(true);
    try {
      if (isEdit && supplier) {
        await updateSupplier.mutateAsync({ ...supplier, name: name.trim(), contact_info: contactInfo.trim() || null });
      } else {
        const payload = { name: name.trim(), contact_info: contactInfo.trim() || null };
        await retryCreate(payload, id => createSupplier.mutateAsync({ id, ...payload }));
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const loading = saving || createSupplier.isPending || updateSupplier.isPending;
  const close = () => { if (!saveLock.current) onClose(); };

  return (
    <AnimatePresence>
      {open && (
        <Dialog open label={t(isEdit ? 'supplierForm.editSupplier' : 'supplierForm.newSupplier')} onClose={close} dismissible={!loading}>
          <motion.div
            key="sf-content"
            initial={{ opacity: 0, scale: 0.94, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 24 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300, mass: 0.8 }}
            className="bg-brand-dark/95 backdrop-blur-xl rounded-2xl p-6 md:p-8 w-full max-w-md mx-auto relative border border-white/[0.06] shadow-[0_8px_40px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.06)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close button */}
            <button
              onClick={close}
              disabled={loading}
              type="button"
              aria-label={t('common.close')}
              className="absolute top-4 end-4 w-9 h-9 flex items-center justify-center rounded-xl text-brand-muted hover:text-brand-light hover:bg-brand-border/20 transition-all duration-200 active:scale-[0.9]"
            >
              <X size={18} weight="bold" />
            </button>

            {/* Header */}
            <div className="flex items-center gap-3 mb-6 pe-10">
              <div className="w-12 h-12 rounded-xl bg-[var(--clr-accent)]/10 border border-[var(--clr-accent)]/20 flex items-center justify-center">
                <Building size={22} weight="duotone" className="text-brand-accent" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-brand-light tracking-tight">
                  {t(isEdit ? 'supplierForm.editSupplier' : 'supplierForm.newSupplier')}
                </h2>
                <p className="text-[11px] text-brand-muted mt-0.5">
                  {isEdit ? t('common.update', { defaultValue: 'Update supplier details' }) : t('common.create', { defaultValue: 'Add a new supplier' })}
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {error && <p role="alert" className="text-sm text-status-danger">{error}</p>}
              {/* Supplier Name */}
              <div>
                <label htmlFor="sf-name" className="block text-xs font-medium text-brand-muted/70 mb-2 tracking-wide uppercase">
                  {t('supplierForm.supplierName')}
                </label>
                <div className="relative">
                  <div aria-hidden="true" className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-brand-muted">
                    <Building size={15} />
                  </div>
                  <input
                    id="sf-name"
                    type="text"
                    value={name}
                    disabled={loading}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="w-full ps-10 pe-3 py-3 bg-brand-black/40 border border-brand-border/30 rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/15 focus:border-brand-accent/40 hover:border-brand-accent/20 transition-all duration-300"
                  />
                </div>
              </div>

              {/* Contact Info */}
              <div>
                <label htmlFor="sf-contact" className="block text-xs font-medium text-brand-muted/70 mb-2 tracking-wide uppercase">
                  {t('supplierForm.contactInfo')} ({t('common.optional')})
                </label>
                <div className="relative">
                  <div aria-hidden="true" className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-brand-muted">
                    <Phone size={15} />
                  </div>
                  <input
                    id="sf-contact"
                    type="text"
                    value={contactInfo}
                    disabled={loading}
                    onChange={(e) => setContactInfo(e.target.value)}
                    className="w-full ps-10 pe-3 py-3 bg-brand-black/40 border border-brand-border/30 rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/15 focus:border-brand-accent/40 hover:border-brand-accent/20 transition-all duration-300"
                  />
                </div>
              </div>

              {/* Submit Button */}
              <motion.button
                type="submit"
                disabled={loading}
                whileHover={{ scale: loading ? 1 : 1.01 }}
                whileTap={{ scale: loading ? 1 : 0.98 }}
                className="w-full py-3.5 bg-[var(--clr-accent)] text-brand-on-accent font-bold rounded-xl text-sm tracking-wide flex items-center justify-center gap-2.5 hover:shadow-[0_0_28px_-6px_rgba(6,61,57,0.3)] transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-brand-black/30 border-t-brand-on-accent rounded-full animate-spin" />
                    {t('common.saving')}
                  </>
                ) : (
                  <>
                    <Sparkle size={16} weight="fill" />
                    {isEdit ? t('supplierForm.updateSupplier') : t('supplierForm.addSupplier')}
                  </>
                )}
              </motion.button>
            </form>
          </motion.div>
        </Dialog>
      )}
    </AnimatePresence>
  );
};
