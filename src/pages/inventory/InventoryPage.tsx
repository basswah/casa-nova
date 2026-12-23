import { useState, useCallback, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import {
  WarningCircle,
  CurrencyDollar,
  Tag,
  MagnifyingGlass,
  GridFour,
  TagSimple,
  Cube,
  TrendUp,
  Archive,
} from '@phosphor-icons/react';
import { useProducts, useCreateProduct, useUpdateProduct, useDeleteProduct, useRestoreProduct } from '@/features/inventory/hooks/useProducts';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';
import { useCategories, useCreateCategory, useUpdateCategory, useDeleteCategory } from '@/features/inventory/hooks/useCategories';
import { ProductList } from '@/features/inventory/components/ProductList';
import { ProductForm } from '@/features/inventory/components/ProductForm';
import { StockAdjustmentForm } from '@/features/inventory/components/StockAdjustmentForm';
import { useAdjustStock } from '@/features/inventory/hooks/useAdjustStock';
import { CategoryManager } from '@/features/inventory/components/CategoryManager';
import { DeleteConfirmDialog } from '@/features/shared/components/DeleteConfirmDialog';
import { Skeleton } from '@/features/shared/components/Skeleton';
import { EmptyState } from '@/features/shared/components/EmptyState';
import type { Product, NewProduct } from '@/types/inventory';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { LOW_STOCK_THRESHOLD } from '@/lib/constants';

const easeOutExpo: [number, number, number, number] = [0.16, 1, 0.3, 1];

const fadeSlideUp = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.5, ease: easeOutExpo } },
};

const staggerContainer = {
  animate: { transition: { staggerChildren: 0.08 } },
};

interface KpiCardProps {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  trend?: number;
  accent?: 'default' | 'gold' | 'danger' | 'success';
  delay?: number;
}

const KpiCard = ({ icon, label, value, trend, accent = 'default' }: KpiCardProps) => {
  const accentStyles = {
    default: {
      container: 'bg-gradient-to-br from-brand-dark/90 to-brand-dark/60 border border-brand-border/30',
      icon: 'text-brand-muted/60',
      iconBg: 'bg-brand-border/10',
      value: 'text-brand-light',
      label: 'text-brand-muted',
    },
    gold: {
      container: 'bg-gradient-to-br from-brand-accent/8 to-brand-accent/3 border border-brand-accent/20',
      icon: 'text-brand-accent/80',
      iconBg: 'bg-brand-accent/10',
      value: 'text-brand-light',
      label: 'text-brand-accent',
    },
    danger: {
      container: 'bg-gradient-to-br from-status-danger/13 to-status-danger/6 border border-red-800/30',
      icon: 'text-status-danger',
      iconBg: 'bg-red-500/10',
      value: 'text-status-danger',
      label: 'text-status-danger',
    },
    success: {
      container: 'bg-gradient-to-br from-status-success/13 to-status-success/6 border border-emerald-800/30',
      icon: 'text-status-success',
      iconBg: 'bg-emerald-500/10',
      value: 'text-status-success',
      label: 'text-status-success',
    },
  };

  const style = accentStyles[accent];

  return (
    <motion.div
      variants={fadeSlideUp}
      className={`relative overflow-hidden rounded-2xl ${style.container} p-5 backdrop-blur-sm transition-all duration-300 hover:border-brand-accent/30 hover:shadow-[0_8px_32px_-12px_rgba(6,61,57,0.15)]`}
    >
      <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl from-brand-accent/5 to-transparent rounded-full -translate-y-1/2 translate-x-1/2" />
      <div className="relative">
        <div className="flex items-center justify-between mb-4">
          <div className={`w-11 h-11 rounded-xl ${style.iconBg} flex items-center justify-center`}>
            <span className={style.icon}>{icon}</span>
          </div>
          {trend !== undefined && (
            <div className={`flex items-center gap-1 text-xs font-medium ${trend >= 0 ? 'text-status-success' : 'text-status-danger'}`}>
              <TrendUp size={12} weight="bold" className={trend < 0 ? 'rotate-180' : ''} />
              <span>{Math.abs(trend)}%</span>
            </div>
          )}
        </div>
        <div>
          <p className={`text-2xl md:text-3xl font-bold ${style.value} tracking-tight mb-1`}>{value}</p>
          <p className={`text-[11px] font-medium uppercase tracking-wider ${style.label}`}>{label}</p>
        </div>
      </div>
    </motion.div>
  );
};

export const InventoryPage = () => {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [lowStockOnly, setLowStockOnly] = useState(params.get('stock') === 'low');
  const { data: products = [], isLoading, error, retry } = useProducts();
  const { data: categories = [], error: categoriesError, refetch: retryCategories } = useCategories();
  const createProductMutation = useCreateProduct();
  const updateProductMutation = useUpdateProduct();
  const deleteProductMutation = useDeleteProduct();
  const restoreProductMutation = useRestoreProduct();
  const adjustStock = useAdjustStock();
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const addToast = useToastStore((state) => state.addToast);
  const createCategoryMutation = useCreateCategory();
  const updateCategoryMutation = useUpdateCategory();
  const deleteCategoryMutation = useDeleteCategory();

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [consignmentFilter, setConsignmentFilter] = useState<'all' | 'consignment' | 'regular'>('all');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const hasSearch = Boolean(search.trim());

  useEffect(() => { document.title = `${t('nav.title')} — ${t('inventory.title')}`; }, [t]);

  const activeProducts = useMemo(() => products.filter((p) => !p.archived_at), [products]);
  const scopeProducts = useMemo(() => products.filter(p => Boolean(p.archived_at) === showArchived), [products, showArchived]);
  const stats = useMemo(() => ({
    totalProducts: activeProducts.length,
    outOfStockCount: activeProducts.filter((p) => p.quantity === 0).length,
    totalValueUsd: activeProducts.filter((p) => !p.is_consignment).reduce((sum, p) => sum + p.price_usd * p.quantity, 0),
    totalCostUsd: activeProducts.filter((p) => !p.is_consignment).reduce((sum, p) => sum + p.cost_usd * p.quantity, 0),
    categoryCount: new Set(activeProducts.filter((p) => p.category?.name).map((p) => p.category!.name)).size,
    consignmentCount: activeProducts.filter((p) => p.is_consignment).length,
    regularCount: activeProducts.filter((p) => !p.is_consignment).length,
  }), [activeProducts]);
  const filterCounts = useMemo(() => ({
    all: scopeProducts.length,
    consignment: scopeProducts.filter(p => p.is_consignment).length,
    regular: scopeProducts.filter(p => !p.is_consignment).length,
  }), [scopeProducts]);

  const filtered = useMemo(() => {
    let result = products.filter((p) => showArchived ? Boolean(p.archived_at) : !p.archived_at);
    if (lowStockOnly) result = result.filter(p => p.quantity <= LOW_STOCK_THRESHOLD);

    if (consignmentFilter === 'consignment') {
      result = result.filter((p) => p.is_consignment);
    } else if (consignmentFilter === 'regular') {
      result = result.filter((p) => !p.is_consignment);
    }

    const q = search.trim().toLowerCase();
    if (!q) return result;
    return result.filter((p) =>
      p.name.toLowerCase().includes(q) ||
      (p.sku && p.sku.toLowerCase().includes(q)) ||
      (p.category?.name && p.category.name.toLowerCase().includes(q))
    );
  }, [products, search, consignmentFilter, showArchived, lowStockOnly]);

  const handleAdd = useCallback(() => {
    createProductMutation.reset();
    updateProductMutation.reset();
    setEditingProduct(null);
    setFormOpen(true);
  }, [createProductMutation, updateProductMutation]);

  const handleEdit = useCallback((product: Product) => {
    createProductMutation.reset();
    updateProductMutation.reset();
    setEditingProduct(product);
    setFormOpen(true);
  }, [createProductMutation, updateProductMutation]);

  const handleCloseForm = useCallback(() => {
    setFormOpen(false);
    setEditingProduct(null);
  }, []);

  const handleDeleteRequest = useCallback((product: Product) => {
    deleteProductMutation.reset();
    setDeleteTarget(product);
  }, [deleteProductMutation]);

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await deleteProductMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch {
      // Keep the confirmation open so the mutation error can be retried.
    }
  }, [deleteTarget, deleteProductMutation]);

  const handleRestore = useCallback(async (product: Product) => {
    try {
      await restoreProductMutation.mutateAsync(product.id);
      addToast(t('inventory.restoreSuccess', { defaultValue: 'Product restored' }), 'success');
    } catch {
      addToast(t('common.saveFailed'), 'error');
    }
  }, [restoreProductMutation, addToast, t]);

  return (
    <div className="min-h-[100dvh]">
      <div className="px-5 md:px-8 lg:px-12 pt-8 md:pt-12 pb-16 md:pb-24 max-w-[1600px] mx-auto">
        {/* Header Section */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: easeOutExpo }}
          className="mb-8 md:mb-12"
        >
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
            <div>
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-xl bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center">
                  <Archive size={18} weight="duotone" className="text-brand-accent" />
                </div>
                <h1 className="text-2xl md:text-3xl font-bold text-brand-light tracking-tight">
                  {t('inventory.title')}
                </h1>
              </div>
              <p className="text-sm text-brand-muted ml-[46px]">
                {filtered.length > 0 && (
                  <span>
                    {filtered.length} {t('common.products', { defaultValue: 'Products' })}
                    {hasSearch && ` ${t('inventory.matching', { search: search.trim() })}`}
                  </span>
                )}
              {filtered.length === 0 && stats.totalProducts > 0 && t('inventory.noProductsMatch')}
              {stats.totalProducts === 0 && t('inventory.startAdding')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => { setShowArchived(value => !value); setLowStockOnly(false); }}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-dark/80 border border-brand-border/40 text-brand-muted font-medium rounded-xl hover:text-brand-light transition-all text-sm"
            >
              <Archive size={16} weight="bold" />
              {showArchived ? t('inventory.showActive') : t('inventory.showArchived')}
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setCatManagerOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-dark/80 backdrop-blur-sm border border-brand-border/40 text-brand-muted font-medium rounded-xl hover:text-brand-light hover:border-brand-accent/30 transition-all duration-300 text-sm"
            >
              <GridFour size={16} weight="bold" />
              {t('categories.manageButton')}
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.02, y: -1 }}
              whileTap={{ scale: 0.97 }}
              onClick={handleAdd}
              className="relative inline-flex items-center gap-2 px-5 py-2.5 rounded-xl overflow-hidden"
            >
              <div className="absolute inset-0 bg-brand-accent" />
              <div className="absolute inset-[1px] rounded-xl bg-gradient-to-b from-white/20 via-white/5 to-transparent" />
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-gradient-to-r from-white/10 to-transparent" />
              <span className="relative text-sm font-bold text-brand-on-accent tracking-wide">
                {t('inventory.addProduct')}
              </span>
            </motion.button>
          </div>
        </div>
      </motion.div>

      {/* KPI Cards */}
      <motion.div
        variants={staggerContainer}
        initial="initial"
        animate="animate"
        className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4 mb-6"
      >
        <KpiCard
          icon={<Cube size={20} weight="duotone" />}
          label={t('dashboard.totalProducts')}
          value={isLoading || error ? '—' : stats.totalProducts}
          delay={0}
        />
        <KpiCard
          icon={<WarningCircle size={20} weight="duotone" />}
          label={t('inventory.outOfStock', 'Out of Stock')}
          value={isLoading || error ? '—' : stats.outOfStockCount}
          accent={stats.outOfStockCount > 0 ? 'danger' : 'default'}
          delay={0.1}
        />
        <KpiCard
          icon={<CurrencyDollar size={20} weight="duotone" />}
          label={t('inventory.retailValueUsd')}
          value={isLoading || error ? '—' : `$${stats.totalValueUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          accent="gold"
          delay={0.2}
        />
        <KpiCard
          icon={<CurrencyDollar size={20} weight="duotone" />}
          label={t('inventory.costValueUsd')}
          value={isLoading || error ? '—' : `$${stats.totalCostUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          accent="gold"
        />
        <KpiCard
          icon={<TagSimple size={20} weight="duotone" />}
          label={t('inventory.filterConsignment', 'Consignment')}
          value={isLoading || error ? '—' : stats.consignmentCount}
          delay={0.3}
        />
      </motion.div>

      {/* Search & Filter Bar */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.2, ease: easeOutExpo }}
        className="relative mb-6"
      >
        <div className="relative flex flex-col sm:flex-row gap-3 p-4 bg-brand-dark/50 backdrop-blur-xl border border-brand-border/30 rounded-2xl">
          {/* Search Input */}
          <div className="relative flex-1">
            <div className="absolute inset-y-0 start-0 ps-4 flex items-center pointer-events-none">
              <MagnifyingGlass size={18} weight="bold" className={`transition-colors duration-300 ${isSearchFocused ? 'text-brand-accent' : 'text-brand-muted'}`} />
            </div>
            <input
              id="inv-search"
              aria-label={t('inventory.searchProducts')}
              type="text"
              placeholder={t('common.search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSearch(''); } }}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
              className="w-full ps-12 pe-10 py-3 bg-brand-black/40 border border-brand-border/40 rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent/40 hover:border-brand-accent/20 transition-all duration-300"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                aria-label={t('pos.clearSearch')}
                className="absolute inset-y-0 end-0 pe-4 flex items-center text-brand-muted hover:text-brand-light transition-colors"
              >
                <span className="text-[10px] font-mono bg-brand-border/30 px-1.5 py-0.5 rounded">ESC</span>
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-2 sm:ps-4 sm:border-s sm:border-brand-border/30">
            {lowStockOnly && <button type="button" onClick={() => setLowStockOnly(false)}
              className="rounded-lg border border-brand-border px-3 py-2 text-sm text-brand-accent">
              {t('inventory.clearLowStockFilter')}
            </button>}
            <div className="flex flex-wrap items-center bg-brand-black/30 rounded-xl p-1 gap-1">
              <FilterButton
                active={consignmentFilter === 'all'}
                onClick={() => setConsignmentFilter('all')}
                count={filterCounts.all}
              >
                {t('inventory.filterAll', 'All')}
              </FilterButton>
              <FilterButton
                active={consignmentFilter === 'consignment'}
                onClick={() => setConsignmentFilter('consignment')}
                count={filterCounts.consignment}
                accent="amber"
                icon={<Tag size={12} weight="bold" />}
              >
                {t('inventory.filterConsignment', 'Consignment')}
              </FilterButton>
              <FilterButton
                active={consignmentFilter === 'regular'}
                onClick={() => setConsignmentFilter('regular')}
                count={filterCounts.regular}
              >
                {t('inventory.filterRegular', 'Regular')}
              </FilterButton>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Error State */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="mb-6 p-4 bg-status-danger/10 border border-red-800/40 rounded-xl flex items-center gap-3"
          >
            <QueryErrorState onRetry={() => void retry()} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Loading Skeleton */}
      {isLoading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bg-brand-dark/60 rounded-2xl border border-brand-border/20 p-5 space-y-4">
              <div className="flex items-start justify-between">
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-40 rounded-lg" />
                  <Skeleton className="h-3 w-24 rounded-md" />
                </div>
                <Skeleton className="h-8 w-16 rounded-lg shrink-0" />
              </div>
              <div className="grid grid-cols-2 gap-4 pt-3 border-t border-brand-border/20">
                <div className="space-y-1.5">
                  <Skeleton className="h-2 w-12 rounded-md" />
                  <Skeleton className="h-4 w-20 rounded-md" />
                </div>
                <div className="space-y-1.5">
                  <Skeleton className="h-2 w-12 rounded-md" />
                  <Skeleton className="h-4 w-24 rounded-md" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-brand-border/20">
                <Skeleton className="h-8 w-20 rounded-lg" />
                <Skeleton className="h-8 w-20 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !error && filtered.length === 0 && hasSearch && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center justify-center py-24 gap-4"
        >
          <div className="w-20 h-20 rounded-full bg-brand-dark/60 border border-brand-border/30 flex items-center justify-center">
            <MagnifyingGlass size={32} weight="thin" className="text-brand-muted" />
          </div>
          <div className="text-center">
            <p className="text-base font-medium text-brand-light/70 mb-1">{t('common.noResults')}</p>
            <p className="text-sm text-brand-muted">{t('common.tryDifferentSearch')}</p>
          </div>
          <button
            onClick={() => setSearch('')}
            className="text-sm text-brand-accent hover:text-brand-accent/80 transition-colors"
          >
            {t('pos.clearSearch')}
          </button>
        </motion.div>
      )}

      {!isLoading && !error && products.length === 0 && !hasSearch && (
        <EmptyState
          title={t('inventory.noProducts')}
          description={t('inventory.emptyDescription', 'Start by adding your first product to track inventory')}
          action={{ label: t('inventory.addProduct'), onClick: handleAdd }}
        />
      )}

      {!isLoading && !error && !hasSearch && products.length > 0 && filtered.length === 0 &&
        (showArchived || lowStockOnly || consignmentFilter !== 'all') && (
        <EmptyState title={t('common.noResults')} description={t('inventory.noProductsMatch')} />
      )}

      {/* Product Grid */}
      {!isLoading && filtered.length > 0 && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3, delay: 0.1 }}
        >
          <ProductList
            products={filtered}
            onEdit={handleEdit}
            onDelete={handleDeleteRequest}
            onRestore={handleRestore}
            onAdjust={setAdjustTarget}
          />
        </motion.div>
      )}

      {/* Product Form Modal */}
      {adjustTarget && <StockAdjustmentForm key={adjustTarget.id} product={adjustTarget}
        onClose={() => setAdjustTarget(null)} loading={adjustStock.isPending}
        onSubmit={async input => { await adjustStock.mutateAsync(input); addToast(t('common.saved'), 'success'); }} />}
      <ProductForm
        open={formOpen}
        onClose={handleCloseForm}
        product={editingProduct}
        onSubmit={async (data) => {
          if (editingProduct) {
            await updateProductMutation.mutateAsync({ id: editingProduct.id, payload: data });
          } else {
            await createProductMutation.mutateAsync(data as NewProduct);
          }
          handleCloseForm();
        }}
        loading={createProductMutation.isPending || updateProductMutation.isPending}
        error={createProductMutation.error?.message || updateProductMutation.error?.message}
      />

      {/* Category Manager */}
      <CategoryManager
        open={catManagerOpen}
        onClose={() => setCatManagerOpen(false)}
        categories={categories}
        readError={categoriesError ? () => void retryCategories() : undefined}
        onAdd={(name) => createCategoryMutation.mutateAsync(name)}
        onUpdate={(id, name) => updateCategoryMutation.mutateAsync({ id, name })}
        onDelete={async (id) => { await deleteCategoryMutation.mutateAsync(id); }}
        loading={createCategoryMutation.isPending || updateCategoryMutation.isPending || deleteCategoryMutation.isPending}
      />

      {/* Delete Confirmation */}
      <DeleteConfirmDialog
        open={!!deleteTarget}
        title={t('inventory.archiveProduct')}
        message={t('inventory.archiveConfirm', { name: deleteTarget?.name })}
        confirmLabel={t('inventory.archiveProduct')}
        onConfirm={handleDeleteConfirm}
        onClose={() => setDeleteTarget(null)}
        loading={deleteProductMutation.isPending}
        error={deleteProductMutation.error ? t('common.saveFailed') : null}
      />
      </div>
    </div>
  );
};

interface FilterButtonProps {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
  count?: number;
  accent?: 'default' | 'amber';
  icon?: React.ReactNode;
}

const FilterButton = ({ children, active, onClick, count, accent = 'default', icon }: FilterButtonProps) => {
  const activeStyles = {
    default: 'bg-brand-accent/15 text-brand-accent border-brand-accent/30',
    amber: 'bg-status-warning/10 text-status-warning border-amber-700/40',
  };

  const inactiveStyles = {
    default: 'text-brand-muted/60 hover:text-brand-light hover:bg-brand-border/10 border-transparent',
    amber: 'text-brand-muted/60 hover:text-status-warning hover:bg-status-warning/5 border-transparent',
  };

  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-all duration-200 ${
        active ? activeStyles[accent] : inactiveStyles[accent]
      }`}
    >
      {icon}
      {children}
      {count !== undefined && (
        <span className={`ml-0.5 px-1.5 py-0.5 text-[10px] font-mono rounded-md ${
          active ? 'bg-brand-accent/20 text-brand-accent' : 'bg-brand-border/20 text-brand-muted'
        }`}>
          {count}
        </span>
      )}
    </button>
  );
};
