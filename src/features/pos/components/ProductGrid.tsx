import { useTranslation } from 'react-i18next';
import { MagnifyingGlass, Plus, Package, Tag, X } from '@phosphor-icons/react';
import { motion, AnimatePresence } from 'framer-motion';
import type { Variants } from 'framer-motion';
import type { PosProduct } from '@/types/pos';
import { LOW_STOCK_THRESHOLD } from '@/lib/constants';

interface ProductGridProps {
  products: PosProduct[];
  onAddToCart: (product: PosProduct) => void;
  search: string;
  onSearchChange: (value: string) => void;
}

const stagger = {
  animate: { transition: { staggerChildren: 0.03 } },
};

const cardVariant = {
  initial: { opacity: 0, y: 20, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] as const } },
} satisfies Variants;

export const ProductGrid = ({ products, onAddToCart, search, onSearchChange }: ProductGridProps) => {
  const { t } = useTranslation();

  const filtered = products.filter((p) => {
    if (!search) return true;
    const q = search.trim().toLowerCase();
    return p.name.toLowerCase().includes(q) || (p.sku && p.sku.toLowerCase().includes(q));
  });

  return (
    <div className="flex flex-col h-full">
      {/* Search Bar */}
      <div className="relative mb-3 md:mb-4">
        <div className="absolute inset-y-0 start-0 ps-5 flex items-center pointer-events-none text-brand-muted">
          <MagnifyingGlass size={18} weight="bold" />
        </div>
        <label htmlFor="pg-search" className="sr-only">{t('pos.searchProducts')}</label>
        <input
          id="pg-search"
          type="text"
          placeholder={t('pos.searchProducts')}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full ps-13 pe-12 py-3 bg-brand-dark backdrop-blur-xl border border-brand-border/25 rounded-2xl text-sm text-brand-light placeholder-brand-muted hover:border-brand-accent/15 focus:outline-none focus:ring-2 focus:ring-brand-accent/10 focus:border-brand-accent/30 transition-all duration-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_2px_12px_-4px_rgba(0,0,0,0.15)]"
        />
        {search && (
          <button
            onClick={() => onSearchChange('')}
            className="absolute inset-y-0 end-0 pe-5 flex items-center text-brand-muted hover:text-brand-light/60 transition-colors duration-200"
            aria-label={t("pos.clearSearch")}
          >
            <X size={14} weight="bold" />
          </button>
        )}
      </div>

      {/* Product count */}
      {filtered.length > 0 && (
        <div className="flex items-center justify-between mb-2 md:mb-3">
          <p className="text-[11px] font-medium text-brand-muted uppercase tracking-widest">
            {t('pos.productCount', { count: filtered.length })}
          </p>
        </div>
      )}

      {/* Products Grid */}
      <AnimatePresence mode="wait">
        {filtered.length === 0 ? (
          <motion.div
            key="empty"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="flex-1 flex items-center justify-center py-20"
          >
            <div className="text-center">
              <div className="w-20 h-20 mx-auto mb-5 rounded-2xl bg-brand-dark/50 border border-brand-border/20 flex items-center justify-center">
                <Package size={32} weight="duotone" className="text-brand-muted" />
              </div>
              <p className="text-sm font-medium text-brand-muted mb-1">
                {t('pos.noProducts')}
              </p>
              <p className="text-[11px] text-brand-muted">
                {search ? t('pos.searchHint') : t('pos.addProductsHint')}
              </p>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="grid"
            variants={stagger}
            initial="initial"
            animate="animate"
            className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 md:gap-4 overflow-y-auto py-1 pb-28 pr-1 scrollbar-thin"
          >
            {filtered.map((product) => {
              const isOutOfStock = product.quantity <= 0;
              const isLowStock = product.quantity > 0 && product.quantity <= LOW_STOCK_THRESHOLD;

              return (
                <motion.button
                  key={product.id}
                  variants={cardVariant}
                  whileHover={{ y: -2, transition: { duration: 0.25, ease: [0.16, 1, 0.3, 1] } }}
                  whileTap={{ scale: 0.97 }}
                  onClick={() => onAddToCart(product)}
                  disabled={isOutOfStock}
                  className="group relative flex flex-col overflow-hidden rounded-xl text-start bg-brand-dark border border-brand-border/60 hover:border-brand-accent hover:shadow-[var(--shadow-hover)] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <div className="relative aspect-[4/3] max-h-40 w-full overflow-hidden bg-brand-surface-hover">
                    {product.image_url ? (
                      <img src={product.image_url} alt={product.name} className="w-full h-full object-contain" loading="lazy" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Package size={36} weight="regular" className="text-brand-muted" />
                      </div>
                    )}
                    <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                      {product.is_consignment && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-brand-petrol text-brand-ivory px-2 py-1 text-[10px] font-medium">
                          <Tag size={12} />{t('pos.consignment', 'برسم البيع')}
                        </span>
                      )}
                      <span className={`ms-auto rounded-md border bg-brand-dark px-2 py-1 text-xs font-semibold tabular-nums ${
                        isOutOfStock || isLowStock
                          ? 'text-status-danger border-red-500/30'
                          : 'text-status-success border-green-500/30'
                      }`}>
                        {isOutOfStock ? '0' : product.quantity}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col p-3 w-full min-w-0 border-t border-brand-border/40">
                    <h3 className="text-sm font-semibold text-brand-light leading-snug line-clamp-2 min-h-9">{product.name}</h3>
                    <p className="text-xs font-mono text-brand-muted truncate mb-3" dir="ltr">{product.sku || t('pos.noSku')}</p>
                    <div className="flex items-end justify-between gap-2 mt-auto">
                      <div className="min-w-0" dir="ltr">
                        <p className="text-brand-accent font-bold text-lg tabular-nums leading-tight">${product.price_usd.toFixed(2)}</p>
                        <p className="text-brand-muted text-xs tabular-nums mt-1">{product.price_syp.toLocaleString()} {t('common.syp')}</p>
                      </div>
                      {!isOutOfStock && (
                        <span className="w-9 h-9 shrink-0 rounded-lg bg-brand-accent text-brand-on-accent flex items-center justify-center" aria-hidden="true">
                          <Plus size={18} weight="bold" />
                        </span>
                      )}
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
