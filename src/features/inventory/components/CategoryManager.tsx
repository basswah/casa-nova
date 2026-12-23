import { Dialog } from '@/features/shared/components/Dialog';
import { DeleteConfirmDialog } from '@/features/shared/components/DeleteConfirmDialog';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion, type Easing } from 'framer-motion';
import { X, Plus, Tag, PencilSimple, Trash, Check, XCircle } from '@phosphor-icons/react';
import type { Category } from '@/types/inventory';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';

const categorySchema = z.object({ name: z.string().trim().min(1).max(100) });
type CategoryFormData = z.infer<typeof categorySchema>;

interface CategoryManagerProps {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  readError?: () => void;
  onAdd: (name: string) => void | Promise<unknown>;
  onUpdate: (id: string, name: string) => void | Promise<unknown>;
  onDelete: (id: string) => void | Promise<void>;
  loading?: boolean;
}

const easeOutExpo: Easing = [0.16, 1, 0.3, 1];
const easeOutBack: Easing = [0.34, 1.56, 0.64, 1];

const fadeSlideUp = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.35, ease: easeOutExpo } },
};

export const CategoryManager = ({ open, onClose, categories, readError, onAdd, onUpdate, onDelete, loading }: CategoryManagerProps) => {
  const { t } = useTranslation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<CategoryFormData>({
    resolver: zodResolver(categorySchema),
    defaultValues: { name: '' },
  });

  const startEdit = (cat: Category) => {
    setSaveError(false);
    setEditingId(cat.id);
    reset({ name: cat.name });
  };

  const cancelEdit = () => {
    setSaveError(false);
    setEditingId(null);
    reset({ name: '' });
  };

  const saveCategory = async (data: CategoryFormData) => {
    if (saving || loading) return;
    setSaving(true);
    setSaveError(false);
    try {
      if (editingId) await onUpdate(editingId, data.name);
      else await onAdd(data.name);
      setEditingId(null);
      reset({ name: '' });
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async (id: string) => {
    setDeletePending(true);
    setDeleteError(null);
    try {
      await onDelete(id);
      setDeletingId(null);
    } catch {
      setDeleteError(t('common.error'));
    } finally {
      setDeletePending(false);
    }
  };

  const inputClass = 'w-full px-3 py-2.5 bg-brand-black/60 border border-brand-border/40 rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/20 focus:border-brand-accent/50 hover:border-brand-accent/20 transition-all duration-300 ease-out-expo shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]';

  return (
    <AnimatePresence>
      {open && (
        <Dialog open label={t('categoryManager.manageCategories')} onClose={onClose} dismissible={!saving}>
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 24 }}
            transition={{ duration: 0.35, ease: easeOutBack }}
            className="relative w-full max-w-lg bg-brand-dark/95 backdrop-blur-sm rounded-xl md:rounded-2xl border border-brand-border/30 shadow-[var(--shadow-floating)] max-h-[90vh] overflow-y-auto shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
          >
            <div className="flex items-center justify-between p-5 pb-0">
              <h2 className="text-sm font-bold text-brand-accent tracking-tight">
                {t('categoryManager.manageCategories')}
              </h2>
              <button
                onClick={onClose}
                disabled={saving}
                aria-label={t('common.close')}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-brand-muted hover:text-brand-light hover:bg-brand-black/40 transition-all duration-150 active:scale-[0.9]"
              >
                <X size={16} weight="bold" />
              </button>
            </div>

            <div className="p-5">
              <form onSubmit={handleSubmit(saveCategory)}>
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2.5">
                      <Tag size={16} weight="duotone" className="text-brand-muted shrink-0" />
                      <input
                        {...register('name')}
                        disabled={saving}
                        aria-label={t('inventory.category')}
                        className={inputClass}
                        placeholder={t('categoryManager.newCategoryPlaceholder')}
                      />
                    </div>
                    {errors.name && <p role="alert" className="text-status-danger text-[11px] mt-1.5 ml-7">{t('inventory.categoryNameInvalid')}</p>}
                  </div>
                  <button
                    type="submit"
                    disabled={loading || saving || !!readError}
                    className="shrink-0 h-[42px] px-4 bg-brand-accent text-brand-on-accent font-semibold rounded-xl text-sm hover:bg-[var(--clr-accent-hover)] hover:shadow-[0_0_28px_-6px_rgba(6,61,57,0.3)] transition-all duration-300 ease-out-expo disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.97] flex items-center gap-2"
                  >
                    {editingId ? (
                      <>
                        <Check size={16} weight="bold" />
                        <span>{t('common.save')}</span>
                      </>
                    ) : (
                      <>
                        <Plus size={16} weight="bold" />
                        <span>{t('common.add')}</span>
                      </>
                    )}
                  </button>
                  {editingId && (
                    <button
                      type="button"
                      onClick={cancelEdit}
                      disabled={saving}
                      className="shrink-0 h-[42px] px-3 bg-brand-black/60 border border-brand-border/40 text-brand-muted/60 rounded-xl text-sm hover:text-brand-light hover:border-brand-border/70 transition-all duration-200 ease-out-expo active:scale-[0.97] flex items-center gap-2"
                    >
                      <XCircle size={16} />
                      <span>{t('common.cancel')}</span>
                    </button>
                  )}
                </div>
                {saveError && <p role="alert" className="mt-2 text-sm text-status-danger">{t('common.error')}</p>}
              </form>

              <div className="mt-6 space-y-1.5">
                {readError && <QueryErrorState onRetry={readError} />}
                <AnimatePresence mode="popLayout">
                  {!readError && categories.length === 0 && (
                    <motion.p
                      variants={fadeSlideUp}
                      initial="initial"
                      animate="animate"
                      className="text-sm text-brand-muted text-center py-8"
                    >
                      {t('categoryManager.noCategories')}
                    </motion.p>
                  )}
                  {categories.map((cat) => (
                    <motion.div
                      key={cat.id}
                      layout
                      initial={{ opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.98 }}
                      transition={{ duration: 0.25, ease: easeOutExpo }}
                      className="group flex items-center justify-between px-3.5 py-2.5 bg-brand-black/30 border border-brand-border/20 rounded-xl hover:bg-brand-black/50 hover:border-brand-border/40 transition-all duration-300 ease-out-expo shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]"
                    >
                      <div className="flex items-center gap-3">
                        <Tag size={14} weight="duotone" className="text-brand-muted shrink-0" />
                        <span className="text-sm text-brand-light capitalize">{cat.name}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => startEdit(cat)}
                          disabled={saving}
                          className="w-7 h-7 flex items-center justify-center rounded-lg text-brand-muted hover:text-brand-accent hover:bg-brand-accent/10 transition-all duration-150 active:scale-[0.85]"
                          aria-label={`${t('common.edit')}: ${cat.name}`}
                        >
                          <PencilSimple size={14} weight="duotone" />
                        </button>
                        <button
                          onClick={() => { setDeleteError(null); setDeletingId(cat.id); }}
                          disabled={saving || loading}
                          className="w-7 h-7 flex items-center justify-center rounded-lg text-brand-muted hover:text-status-danger hover:bg-status-danger/6 transition-all duration-150 active:scale-[0.85] disabled:opacity-40"
                          aria-label={`${t('common.delete')}: ${cat.name}`}
                        >
                          <Trash size={14} weight="duotone" />
                        </button>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
          <DeleteConfirmDialog open={deletingId !== null} onClose={() => setDeletingId(null)} loading={deletePending} error={deleteError}
            onConfirm={() => { if (deletingId) confirmDelete(deletingId); }}
            message={categories.find(category => category.id === deletingId)?.name} />
        </Dialog>
      )}
    </AnimatePresence>
  );
};
