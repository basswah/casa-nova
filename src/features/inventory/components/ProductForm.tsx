import { Dialog } from '@/features/shared/components/Dialog';
import { useRef, useState, useCallback, useEffect } from 'react';
import { useForm, Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion, type Easing } from 'framer-motion';
import { X, WarningCircle, Tag, Package, CurrencyCircleDollar, Image,Spinner } from '@phosphor-icons/react';
import { productSchema, type ProductFormData } from '@/features/inventory/validations/productSchema';
import type { Product, NewProduct, UpdateProduct } from '@/types/inventory';
import { useCategories } from '@/features/inventory/hooks/useCategories';
import { useSuppliers } from '@/features/purchases/hooks/useSuppliers';
import { useSettings } from '@/features/settings/hooks/useSettingsQuery';
import { uploadProductImage } from '@/features/inventory/services/storage';
import { usdToSyp } from '@/lib/currency';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';
import { useAppStore } from '@/store/rootStore';
import { clearProductDraft, readProductDraft, writeProductDraft } from '@/features/inventory/services/productDraft';

function generateSku(): string {
  const random = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `GEN-${random}`;
}

interface ProductFormProps {
  open: boolean;
  onClose: () => void;
  product?: Product | null;
  onSubmit: (data: NewProduct | UpdateProduct) => Promise<void> | void;
  loading?: boolean;
  error?: string | null;
}

const easeOutExpo: Easing = [0.16, 1, 0.3, 1];
const easeOutBack: Easing = [0.34, 1.56, 0.64, 1];

const fadeSlideUp = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.4, ease: easeOutExpo } },
};

const stagger = {
  animate: { transition: { staggerChildren: 0.05 } },
};

const ProductFormContent = ({ open, onClose, product, onSubmit, loading, error, userId }: ProductFormProps & { userId: string | null }) => {
  const { t } = useTranslation();
  const isEdit = !!product;
  const { data: categories = [], isLoading: categoriesLoading, error: categoriesError, refetch: retryCategories } = useCategories();
  const { data: suppliers = [], isLoading: suppliersLoading } = useSuppliers();
  const { data: settings } = useSettings();
  const exchangeRate = settings?.exchangeRate ?? 0;
  const [draft] = useState(() => isEdit ? null : readProductDraft(userId));
  const [draftRestored, setDraftRestored] = useState(Boolean(draft));
  const [newSku, setNewSku] = useState(() => draft?.sku ?? generateSku());
  const [imageNeedsReselection, setImageNeedsReselection] = useState(Boolean(draft?.imageNeedsReselection));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const readerRef = useRef<FileReader | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(product?.image_url ?? null);
  const [isUploading, setIsUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    control,
    reset,
  } = useForm({
    resolver: zodResolver(productSchema),
    defaultValues: {
      name: product?.name ?? '', category_id: product?.category_id ?? '',
      price_usd: product?.price_usd, cost_usd: product?.cost_usd ?? 0,
      quantity: product?.quantity ?? 0, is_consignment: product?.is_consignment ?? false,
      supplier_id: product?.supplier_id ?? null,
      ...draft?.values,
    },
  });

  const currentSku = isEdit ? (product.sku ?? '') : newSku;
  const [watchPriceUsd, watchCostUsd, watchIsConsignment] = useWatch({
    control,
    name: ['price_usd', 'cost_usd', 'is_consignment'],
  });
  const computedPriceSyp = exchangeRate > 0 ? usdToSyp(watchPriceUsd ?? 0, exchangeRate) : 0;
  const computedCostSyp = exchangeRate > 0 ? usdToSyp(watchCostUsd, exchangeRate) : 0;
  const values = useWatch({ control });

  useEffect(() => {
    if (isEdit) return;
    if (!isDirty && !draftRestored && !selectedFile && !imageNeedsReselection) {
      clearProductDraft(userId);
      return;
    }
    const finite = (value: number | undefined) => Number.isFinite(value) ? value : undefined;
    writeProductDraft(userId, {
      sku: newSku,
      values: {
        name: values.name ?? '', category_id: values.category_id,
        price_usd: finite(values.price_usd), cost_usd: finite(values.cost_usd),
        quantity: finite(values.quantity), is_consignment: values.is_consignment, supplier_id: values.supplier_id,
      },
      imageNeedsReselection: Boolean(selectedFile || imageNeedsReselection),
    });
  }, [values, isEdit, isDirty, draftRestored, selectedFile, imageNeedsReselection, newSku, userId]);

  const discardNewDraft = () => {
    setDraftRestored(false);
    clearProductDraft(userId);
    reset({ name: '', category_id: '', price_usd: undefined, cost_usd: 0, quantity: 0, is_consignment: false, supplier_id: null });
    setNewSku(generateSku());
    setSelectedFile(null);
    setImagePreview(null);
    setImageNeedsReselection(false);
    setLocalError(null);
  };

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (readerRef.current?.readyState === FileReader.LOADING) readerRef.current.abort();
    setSelectedFile(file);
    setImageNeedsReselection(false);
    const reader = new FileReader();
    readerRef.current = reader;
    reader.onload = (ev) => setImagePreview(ev.target?.result as string);
    reader.readAsDataURL(file);
  }, []);

  const handleRemoveFile = useCallback(() => {
    if (readerRef.current?.readyState === FileReader.LOADING) readerRef.current.abort();
    setSelectedFile(null);
    setImageNeedsReselection(false);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const handleFormSubmit = async (data: ProductFormData) => {
    if (imageNeedsReselection) {
      setLocalError(t('productForm.draftImageReselect'));
      return;
    }
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      setLocalError(t('settings.rateUnavailable'));
      return;
    }
    setIsUploading(true);
    setLocalError(null);
    try {
      let imageUrl = imagePreview ? (product?.image_url ?? null) : null;

      if (selectedFile) {
        imageUrl = await uploadProductImage(selectedFile);
      }

      const { quantity, ...catalogFields } = data;
      const sharedFields = {
        ...catalogFields,
        sku: isEdit ? product.sku : newSku,
        image_url: imageUrl,
        category_id: data.category_id || null,
        supplier_id: data.is_consignment ? (data.supplier_id || null) : null,
        price_syp: usdToSyp(data.price_usd, exchangeRate),
        cost_syp: usdToSyp(data.cost_usd, exchangeRate),
      };

      const payload: NewProduct | UpdateProduct = isEdit
        ? sharedFields
        : { ...sharedFields, quantity };
      await onSubmit(payload);
      if (!isEdit) {
        discardNewDraft();
      }
    } catch {
      setLocalError(t('common.saveFailed'));
    } finally {
      setIsUploading(false);
    }
  };

  return (
        <Dialog open={open} label={t(isEdit ? 'productForm.editProduct' : 'productForm.newProduct')} onClose={onClose} dismissible={!isUploading && !loading && !isSubmitting}>

          {/* Modal */}
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 32 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 32 }}
            transition={{ duration: 0.4, ease: easeOutBack }}
            className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto bg-gradient-to-b from-brand-dark to-brand-black rounded-2xl border border-brand-border/40 shadow-[0_32px_80px_-12px_rgba(0,0,0,0.5)]"
          >
            {/* Header */}
            <div className="relative px-6 pt-6 pb-5">
              {/* Gradient accent */}
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-accent/60 via-brand-accent to-brand-accent/60" />

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-brand-accent/15 to-brand-accent/5 border border-brand-accent/20 flex items-center justify-center">
                    <Package size={20} weight="duotone" className="text-brand-accent" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-brand-light tracking-tight">
                      {t(isEdit ? 'productForm.editProduct' : 'productForm.newProduct')}
                    </h2>
                    <p className="text-[11px] text-brand-muted">
                      {t(isEdit ? 'productForm.updateDetails' : 'productForm.fillDetails')}
                    </p>
                  </div>
                </div>
                <button
                  onClick={onClose}
                  aria-label={t('common.close')}
                  disabled={loading || isSubmitting || isUploading}
                  className="w-9 h-9 flex items-center justify-center rounded-xl text-brand-muted hover:text-brand-light hover:bg-brand-border/20 transition-all duration-200"
                >
                  <X size={18} weight="bold" />
                </button>
              </div>
            </div>

            {/* Form Content */}
            <div className="px-6 pb-6">
              {(error || localError) && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  role="alert" className="mb-4 p-3.5 bg-status-danger/10 border border-red-800/40 rounded-xl flex items-center gap-3"
                >
                  <WarningCircle size={18} weight="duotone" className="text-status-danger shrink-0" />
                  <span className="text-sm text-status-danger">{localError || t('common.saveFailed')}</span>
                </motion.div>
              )}

              <form onSubmit={handleSubmit(handleFormSubmit)}>
                <motion.div className="space-y-5" variants={stagger} initial="initial" animate="animate">
                  {/* Product Name */}
                  <motion.div variants={fadeSlideUp}>
                    <label htmlFor="pf-name" className="block text-[11px] font-semibold text-brand-muted/70 uppercase tracking-wider mb-2">
                      {t('productForm.productName')}
                    </label>
                    <input
                      id="pf-name"
                      {...register('name')}
                      className="w-full px-4 py-3 bg-brand-black/50 border border-brand-border/50 rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent/50 transition-all duration-300"
                      placeholder={t('productForm.namePlaceholder')}
                    />
                    {errors.name && <p role="alert" className="mt-1.5 text-[11px] text-status-danger">{t('productForm.nameRequired')}</p>}
                  </motion.div>

                  {/* SKU (Read-only) */}
                  <motion.div variants={fadeSlideUp}>
                    <label className="block text-[11px] font-semibold text-brand-muted/70 uppercase tracking-wider mb-2">
                      {t('inventory.sku')}
                    </label>
                    <div className="w-full px-4 py-3 bg-brand-border/10 border border-brand-border/30 rounded-xl text-sm text-brand-muted/60 font-mono">
                      {currentSku}
                    </div>
                  </motion.div>

                  {/* Product Image */}
                  <motion.div variants={fadeSlideUp}>
                    <label className="block text-[11px] font-semibold text-brand-muted/70 uppercase tracking-wider mb-2">
                      {t('productForm.image', 'Product Image')}
                    </label>
                    <div className="relative rounded-xl has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-accent">
                      {imagePreview ? (
                        <div className="relative group w-full h-40 rounded-xl overflow-hidden border border-brand-border/40">
                          <img
                            src={imagePreview}
                            alt={t('productForm.imagePreview')}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-all duration-200 flex items-center justify-center">
                            <button
                              type="button"
                              onClick={handleRemoveFile}
                              aria-label={t('common.remove')}
                              className="w-10 h-10 rounded-lg bg-red-500/90 text-white flex items-center justify-center"
                            >
                              <X size={16} weight="bold" />
                            </button>
                          </div>
                          {isUploading && (
                            <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                              <Spinner size={24} weight="bold" className="text-brand-accent animate-spin" />
                            </div>
                          )}
                        </div>
                      ) : (
                        <label
                          htmlFor="pf-image"
                          className="flex flex-col items-center justify-center w-full h-32 rounded-xl border-2 border-dashed border-brand-border/40 bg-brand-black/30 cursor-pointer hover:border-brand-accent/30 hover:bg-brand-black/50 transition-all duration-300 group"
                        >
                          <Image size={24} weight="duotone" className="text-brand-muted group-hover:text-brand-accent/50 transition-colors duration-300 mb-2" />
                          <span className="text-xs text-brand-muted group-hover:text-brand-muted/60 transition-colors duration-300">
                            {t('productForm.uploadHint', 'Click to upload image')}
                          </span>
                          <span className="text-[10px] text-brand-muted mt-1">PNG, JPG, WEBP</span>
                        </label>
                      )}
                      <input
                        id="pf-image"
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        aria-label={t('productForm.image')}
                        onChange={handleFileChange}
                        className="sr-only"
                      />
                    </div>
                    {imageNeedsReselection && <div role="status" className="mt-2 text-sm text-status-warning">
                      <p>{t('productForm.draftImageReselect')}</p>
                      <button type="button" onClick={() => setImageNeedsReselection(false)} className="underline">{t('common.remove')}</button>
                    </div>}
                  </motion.div>

                  {/* Category */}
                  <motion.div variants={fadeSlideUp}>
                    <label htmlFor="pf-category" className="block text-[11px] font-semibold text-brand-muted/70 uppercase tracking-wider mb-2">
                      {t('inventory.category')}
                    </label>
                    <select
                      id="pf-category"
                      {...register('category_id')}
                      className="w-full px-4 py-3 bg-brand-black/50 border border-brand-border/50 rounded-xl text-sm text-brand-light focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent/50 transition-all duration-300 capitalize"
                      disabled={categoriesLoading}
                    >
                      <option value="">{t('productForm.selectCategory')}</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                      ))}
                    </select>
                      {categoriesError && <QueryErrorState onRetry={() => void retryCategories()} />}
                  </motion.div>

                  {/* Pricing Section */}
                  <motion.div variants={fadeSlideUp}>
                    <div className="flex items-center gap-2 mb-3">
                      <CurrencyCircleDollar size={14} weight="duotone" className="text-brand-accent/60" />
                      <span className="text-[11px] font-semibold text-brand-muted/70 uppercase tracking-wider">
                        {t('productForm.pricing')}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 p-4 bg-brand-black/30 rounded-xl border border-brand-border/20">
                      <div>
                        <label htmlFor="pf-price-usd" className="block text-[10px] text-brand-muted mb-1.5">{t('inventory.priceUsd')}</label>
                        <input
                          id="pf-price-usd"
                          type="number"
                          step="0.01"
                          {...register('price_usd', { valueAsNumber: true })}
                          className="w-full px-3 py-2.5 bg-brand-black/60 border border-brand-border/40 rounded-lg text-sm text-brand-light font-mono focus:outline-none focus:ring-2 focus:ring-brand-accent/20 focus:border-brand-accent/50 transition-all"
                          placeholder="0.00"
                        />
                        {errors.price_usd && <p role="alert" className="mt-1 text-[11px] text-status-danger">{t('productForm.positivePrice')}</p>}
                      </div>
                      <div>
                        <label className="block text-[10px] text-brand-muted mb-1.5">{t('inventory.priceSyp')}</label>
                        <div className="w-full px-3 py-2.5 bg-brand-border/10 border border-brand-border/30 rounded-lg text-sm text-brand-muted/60 font-mono">
                          {exchangeRate > 0 ? computedPriceSyp.toLocaleString() : '—'}
                        </div>
                      </div>
                      <div>
                        <label htmlFor="pf-cost-usd" className="block text-[10px] text-brand-muted mb-1.5">{t('inventory.costUsd')}</label>
                        <input
                          id="pf-cost-usd"
                          type="number"
                          step="0.01"
                          {...register('cost_usd', { valueAsNumber: true })}
                          className="w-full px-3 py-2.5 bg-brand-black/60 border border-brand-border/40 rounded-lg text-sm text-brand-light font-mono focus:outline-none focus:ring-2 focus:ring-brand-accent/20 focus:border-brand-accent/50 transition-all"
                          placeholder="0.00"
                        />
                        {errors.cost_usd && <p role="alert" className="mt-1 text-[11px] text-status-danger">{t('productForm.nonnegativeNumber')}</p>}
                      </div>
                      <div>
                        <label className="block text-[10px] text-brand-muted mb-1.5">{t('inventory.costSyp')}</label>
                        <div className="w-full px-3 py-2.5 bg-brand-border/10 border border-brand-border/30 rounded-lg text-sm text-brand-muted/60 font-mono">
                          {exchangeRate > 0 ? computedCostSyp.toLocaleString() : '—'}
                        </div>
                      </div>
                    </div>
                  </motion.div>

                  {/* Quantity */}
                  <motion.div variants={fadeSlideUp}>
                    <label htmlFor="pf-qty" className="block text-[11px] font-semibold text-brand-muted/70 uppercase tracking-wider mb-2">
                      {t('productForm.quantity')}
                    </label>
                    <input
                      id="pf-qty"
                      type="number"
                      {...register('quantity', { valueAsNumber: true })}
                      disabled={isEdit}
                      className="w-full px-4 py-3 bg-brand-black/50 border border-brand-border/50 rounded-xl text-sm text-brand-light font-mono focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent/50 transition-all duration-300"
                      placeholder="0"
                    />
                    {errors.quantity && <p role="alert" className="mt-1.5 text-[11px] text-status-danger">{t('productForm.wholeQuantity')}</p>}
                  </motion.div>

                  {/* Consignment Toggle */}
                  <motion.div variants={fadeSlideUp}>
                    <div className="flex items-center justify-between p-4 bg-brand-black/40 border border-brand-border/30 rounded-xl transition-all duration-300">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors duration-300 ${
                          watchIsConsignment ? 'bg-amber-500/15' : 'bg-brand-border/20'
                        }`}>
                          <Tag size={18} weight="duotone" className={watchIsConsignment ? 'text-status-warning' : 'text-brand-muted'} />
                        </div>
                        <div>
                          <span className="text-sm font-medium text-brand-light">{t('productForm.isConsignment', 'Consignment')}</span>
                          <p className="text-[10px] text-brand-muted">{t('productForm.consignmentHint', 'بضاعة برسم البيع')}</p>
                        </div>
                      </div>
                      <Controller
                        name="is_consignment"
                        control={control}
                        render={({ field }) => (
                          <button
                            type="button"
                            role="switch"
                            aria-label={t('productForm.isConsignment')}
                            aria-checked={field.value}
                            onClick={() => field.onChange(!field.value)}
                            className={`relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:ring-offset-2 focus:ring-offset-brand-dark ${
                              field.value
                                ? 'bg-brand-accent shadow-[0_0_16px_-4px_rgba(245,158,11,0.5)]'
                                : 'bg-brand-border/40 hover:bg-brand-border/60'
                            }`}
                          >
                            <span
                              className={`absolute top-1 left-1 h-6 w-6 rounded-full bg-white shadow-lg transition-all duration-300 ease-out ${
                                field.value ? 'translate-x-6 scale-110' : 'translate-x-0'
                              }`}
                            />
                            <span className={`absolute inset-0 rounded-full overflow-hidden transition-opacity duration-300 ${field.value ? 'opacity-100' : 'opacity-0'}`}>
                              <span className="absolute inset-0 bg-gradient-to-r from-white/20 to-transparent" />
                            </span>
                          </button>
                        )}
                      />
                    </div>
                  </motion.div>

                  {/* Supplier Select (Conditional) */}
                  <AnimatePresence>
                    {watchIsConsignment && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.3, ease: easeOutExpo }}
                      >
                        <label htmlFor="pf-supplier" className="block text-[11px] font-semibold text-brand-muted/70 uppercase tracking-wider mb-2">
                          {t('productForm.supplier', 'Supplier')}
                        </label>
                        <select
                          id="pf-supplier"
                          {...register('supplier_id')}
                          className="w-full px-4 py-3 bg-brand-black/50 border border-brand-border/50 rounded-xl text-sm text-brand-light focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent/50 transition-all duration-300 capitalize"
                          disabled={suppliersLoading}
                        >
                          <option value="">{t('productForm.selectSupplier', 'Select supplier')}</option>
                          {suppliers.map((sup) => (
                            <option key={sup.id} value={sup.id}>{sup.name}</option>
                          ))}
                        </select>
                          {errors.supplier_id && <p role="alert" className="mt-1.5 text-[11px] text-status-danger">{t('productForm.supplierRequired')}</p>}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Submit Button */}
                  <motion.div variants={fadeSlideUp} className="pt-2">
                    {!isEdit && (isDirty || selectedFile || draftRestored) && <button type="button"
                      disabled={loading || isSubmitting || isUploading}
                      onClick={discardNewDraft}
                      className="mb-3 w-full rounded-lg border border-brand-border px-3 py-2 text-sm text-brand-muted">
                      {t('productForm.discardDraft')}
                    </button>}
                    <motion.button
                      type="submit"
                      disabled={loading || isSubmitting || isUploading}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.99 }}
                      className="relative w-full py-3.5 rounded-xl overflow-hidden group disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <div className="absolute inset-0 bg-brand-accent" />
                      <div className="absolute inset-[1px] rounded-xl bg-gradient-to-b from-white/15 to-transparent" />
                      <div className="relative flex items-center justify-center gap-2">
                        {loading || isSubmitting || isUploading ? (
                          <>
                            <svg className="animate-spin h-4 w-4 text-brand-on-accent" viewBox="0 0 24 24" fill="none">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                            </svg>
                            <span className="text-sm font-bold text-brand-on-accent">{t('common.saving')}</span>
                          </>
                        ) : (
                          <span className="text-sm font-bold text-brand-on-accent tracking-wide">
                            {isEdit ? t('productForm.updateProduct') : t('productForm.addProduct')}
                          </span>
                        )}
                      </div>
                    </motion.button>
                  </motion.div>
                </motion.div>
              </form>
            </div>
          </motion.div>
        </Dialog>
  );
};

export const ProductForm = (props: ProductFormProps) => {
  const userId = useAppStore(state => state.user?.id ?? null);
  return (
  <>
    <ProductFormContent key={userId ?? 'anonymous'} {...props} userId={userId} product={null} open={props.open && !props.product} />
    {props.product && <ProductFormContent key={props.product.id} {...props} userId={userId} />}
  </>
  );
};
