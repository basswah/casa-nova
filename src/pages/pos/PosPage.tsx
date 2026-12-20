import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AnimatePresence, motion, type Easing } from 'framer-motion';
import {
  ShoppingCart,
  WarningCircle,
  Sparkle,
  Package,
  Basket,
  CurrencyDollar,
  Hash,
} from '@phosphor-icons/react';
import { usePosProducts } from '@/features/pos/hooks/usePosProducts';
import { usePosCart } from '@/features/pos/hooks/usePosCart';
import { ProductGrid } from '@/features/pos/components/ProductGrid';
import { CartPanel } from '@/features/pos/components/CartPanel';
import { completeSale, OperationUncertainError } from '@/features/sales/services/api';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import { OperationRejected, PendingOperationConflict, PendingStorageError, pendingOperationEvent } from '@/lib/pending-operations';
import { getOperationActor } from '@/lib/operation-actor';
import { salesQueryKeys } from '@/features/sales/hooks/useSalesOrders';
import { reportQueryKeys } from '@/features/reports/hooks/useReports';
import { useSettings } from '@/features/settings/hooks/useSettingsQuery';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { Skeleton } from '@/features/shared/components/Skeleton';
import type { CartItem } from '@/types/pos';
import type { CheckoutPayload, RpcSaleResponse } from '@/types/pos';
import { priceDiscountedLines } from '@/lib/pricing';
import { useNetworkStatus } from '@/lib/use-network-status';

interface PendingCheckout {
  items: CheckoutPayload['items'];
}

const easeOutExpo: Easing = [0.16, 1, 0.3, 1];

const stagger = {
  animate: { transition: { staggerChildren: 0.06 } },
};

const fadeSlideUp = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.5, ease: easeOutExpo } },
};

const scaleIn = {
  initial: { opacity: 0, scale: 0.92 },
  animate: { opacity: 1, scale: 1, transition: { duration: 0.5, ease: easeOutExpo } },
};

export const PosPage = () => {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);
  const [pendingCheckout, setPendingCheckout] = useState<PendingCheckout | null>(null);
  const retryable = useRetryableOperation('sale');
  const checkoutLock = useRef(false);
  const [discount, setDiscount] = useState(0);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const isOnline = useNetworkStatus();
  const { data: products = [], isLoading, error } = usePosProducts();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const addToast = useToastStore((s) => s.addToast);
  const exchangeRate = settings?.exchangeRate ?? 0;
  const cart = usePosCart(products, exchangeRate);
  const totalQty = cart.items.reduce((sum, i) => sum + i.quantity, 0);

  useEffect(() => { document.title = `${t('nav.title')} — ${t('pos.title')}`; }, [t]);
  useEffect(() => {
    const onResolved = (event: Event) => {
      const detail = (event as CustomEvent<{ actorId: string; type: string; outcome?: string }>).detail;
      if (detail.actorId !== getOperationActor() || detail.type !== 'sale' || !detail.outcome) return;
      if (detail.outcome === 'success' && pendingCheckout) cart.clearCart();
      setPendingCheckout(null);
    };
    window.addEventListener(pendingOperationEvent, onResolved);
    return () => window.removeEventListener(pendingOperationEvent, onResolved);
  }, [cart, pendingCheckout]);

  const metrics = useMemo(() => {
    const totalItems = products.length;
    const totalStock = products.reduce((sum, p) => sum + p.quantity, 0);
    const cartValue = cart.totalUsd;
    const cartCount = cart.items.length;
    return { totalItems, totalStock, cartValue, cartCount };
  }, [products, cart]);

  const handleCheckout = useCallback(async () => {
    if (checkoutLock.current || (cart.items.length === 0 && !pendingCheckout)) return;

    checkoutLock.current = true;
    setCheckingOut(true);
    try {
      const request = pendingCheckout ?? (() => {
        const effectivePriceUsd = (item: CartItem) => item.customPriceUsd ?? item.product.price_usd;
        const effectivePriceSyp = (item: CartItem) => item.customPriceSyp ?? item.product.price_syp;
        const pricing = priceDiscountedLines(cart.items.map(item => ({
          product_id: item.product.id,
          quantity: item.quantity,
          unit_price_usd: effectivePriceUsd(item),
          unit_price_syp: effectivePriceSyp(item),
        })), discount);
        return {
          items: pricing.items.map(({ product_id, quantity, unit_price_usd, unit_price_syp }) => ({
            product_id, quantity, unit_price_usd, unit_price_syp,
          })),
        };
      })();
      setPendingCheckout(request);

      await retryable({ items: request.items, paymentMethod: 'cash' }, async operationId => {
        const result: RpcSaleResponse = await completeSale(operationId, request.items);
        if (!result.success) {
          if (result.uncertain) throw new OperationUncertainError(result.error || t('common.error'));
          throw new OperationRejected(result.error || t('common.error'));
        }
        return result;
      });

      setPendingCheckout(null);
      cart.clearCart();
      setSearch('');
      setDiscount(0);
      setIsCartOpen(false);
      queryClient.invalidateQueries({ queryKey: ['pos-products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: salesQueryKeys.orders });
      queryClient.invalidateQueries({ queryKey: reportQueryKeys.all });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['consignment-sales'] });

      addToast(t('pos.saleComplete'), 'success');
    } catch (err) {
      if (err instanceof OperationRejected || (err instanceof PendingStorageError && !err.resultConfirmed) || err instanceof PendingOperationConflict) {
        setPendingCheckout(null);
      }
      addToast(err instanceof Error ? err.message : t('common.error'), 'error');
    } finally {
      checkoutLock.current = false;
      setCheckingOut(false);
    }
  }, [cart, discount, addToast, queryClient, t, pendingCheckout, retryable]);

  const handleCloseCart = useCallback(() => setIsCartOpen(false), []);

  if (isLoading) {
    return (
      <motion.div
        className="min-h-[100dvh] relative overflow-hidden"
        variants={stagger}
        initial="initial"
        animate="animate"
      >
        {/* Ambient */}
        <div className="absolute inset-0 pointer-events-none" style={{ zIndex: -1 }}>
          <div className="absolute top-[-20%] left-[-10%] w-[600px] h-[600px] rounded-full bg-[var(--clr-gold)]/[0.03] blur-[140px]" />
          <div className="absolute bottom-[-15%] right-[-5%] w-[450px] h-[450px] rounded-full bg-brand-gold/[0.02] blur-[120px]" />
        </div>

        <div className="px-5 md:px-8 lg:px-12 pt-10 md:pt-16 pb-16 md:pb-24 max-w-[1600px] mx-auto">
          <motion.div variants={fadeSlideUp} className="mb-10 md:mb-14">
            <Skeleton className="h-5 w-28 rounded-full mb-5" />
            <Skeleton className="h-11 w-72 rounded-2xl mb-3" />
            <Skeleton className="h-4 w-64 rounded-xl" />
          </motion.div>

          <motion.div variants={fadeSlideUp} className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-10 md:mb-14">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 md:h-32 rounded-2xl bg-brand-dark/60 border border-brand-border/20 p-5 backdrop-blur-sm">
                <Skeleton className="h-4 w-20 rounded-lg mb-4" />
                <Skeleton className="h-8 w-16 rounded-xl" />
              </div>
            ))}
          </motion.div>

          <motion.div variants={fadeSlideUp}>
            <Skeleton className="h-14 w-full rounded-2xl mb-8" />
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 md:gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 overflow-hidden">
                  <Skeleton className="h-28 md:h-32 w-full rounded-none" />
                  <div className="p-4 md:p-5 space-y-3">
                    <Skeleton className="h-4 w-24 rounded-lg" />
                    <Skeleton className="h-3 w-16 rounded-lg" />
                    <Skeleton className="h-6 w-20 rounded-xl" />
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      </motion.div>
    );
  }

  if (error) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-red-900/15 border border-red-800/20 flex items-center justify-center">
            <WarningCircle size={28} weight="duotone" className="text-red-400/70" />
          </div>
          <p className="text-sm text-red-400/60">{t('common.error')}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="min-h-[100dvh] relative overflow-hidden">
        {/* Ambient background — subtle gold glow */}
        <div className="absolute inset-0 pointer-events-none" style={{ zIndex: -1 }}>
          <div className="absolute top-[-20%] left-[-10%] w-[600px] h-[600px] rounded-full bg-[var(--clr-gold)]/[0.03] blur-[140px]" />
          <div className="absolute bottom-[-15%] right-[-5%] w-[450px] h-[450px] rounded-full bg-brand-gold/[0.02] blur-[120px]" />
          <div className="absolute top-[40%] left-[50%] w-[300px] h-[300px] rounded-full bg-brand-gold/[0.015] blur-[100px] -translate-x-1/2 -translate-y-1/2" />
        </div>

        <div className="px-5 md:px-8 lg:px-12 pt-10 md:pt-16 pb-16 md:pb-24 max-w-[1600px] mx-auto">
          {/* Hero Header — Refined */}
          <motion.div
            variants={stagger}
            initial="initial"
            animate="animate"
            className="mb-10 md:mb-14"
          >
            <motion.div variants={fadeSlideUp} className="flex items-center gap-2 mb-5">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--clr-gold)]/[0.08] border border-[var(--clr-gold)]/15 text-[var(--clr-gold)] text-[11px] font-semibold tracking-wider uppercase">
                <Sparkle size={12} weight="fill" />
                {t('pos.title')}
              </span>
            </motion.div>

            <motion.h1
              variants={fadeSlideUp}
              className="text-3xl md:text-4xl lg:text-[2.75rem] font-bold tracking-tight leading-[1.1] mb-3"
              style={{ fontFamily: "'Satoshi', 'Outfit', sans-serif" }}
            >
              <span className="text-brand-light">{t('pos.title')}</span>
            </motion.h1>

            <motion.p
              variants={fadeSlideUp}
              className="text-sm md:text-[15px] text-brand-muted/50 max-w-md leading-relaxed"
            >
              {t('pos.searchProducts')}
            </motion.p>
          </motion.div>

          {/* Bento Metrics — Premium Glass */}
          <motion.div
            variants={stagger}
            initial="initial"
            animate="animate"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-10 md:mb-14"
          >
            {[
              {
                label: t('pos.totalProducts'),
                value: metrics.totalItems.toLocaleString(),
                subtext: t('pos.stock', { count: metrics.totalStock }),
                icon: Package,
                accent: 'gold' as const,
              },
              {
                label: t('pos.totalQuantity'),
                value: metrics.totalStock.toLocaleString(),
                subtext: t('inventory.inStock', { defaultValue: 'in stock' }),
                icon: Hash,
                accent: 'blue' as const,
              },
              {
                label: t('pos.cartItems'),
                value: metrics.cartCount.toLocaleString(),
                subtext: metrics.cartCount === 0 ? t('pos.cartEmpty') : `${metrics.cartCount} ${metrics.cartCount === 1 ? t('pos.item') : t('pos.items')}`,
                icon: Basket,
                accent: 'purple' as const,
              },
              {
                label: t('pos.cartTotal'),
                value: `$${metrics.cartValue.toFixed(2)}`,
                subtext: t('pos.usdTotal'),
                icon: CurrencyDollar,
                accent: 'emerald' as const,
              },
            ].map((m, i) => {
              const accents = {
                gold: {
                  bg: 'bg-gradient-to-br from-[var(--clr-gold)]/[0.06] to-[var(--clr-gold)]/[0.02]',
                  icon: 'text-[var(--clr-gold)]/70',
                  iconBg: 'bg-[var(--clr-gold)]/[0.08]',
                  border: 'border-[var(--clr-gold)]/10',
                  glow: 'group-hover:shadow-[0_0_30px_-8px_var(--clr-gold)]/10',
                },
                blue: {
                  bg: 'bg-gradient-to-br from-blue-500/[0.06] to-blue-500/[0.02]',
                  icon: 'text-blue-400/70',
                  iconBg: 'bg-blue-500/[0.08]',
                  border: 'border-blue-500/10',
                  glow: 'group-hover:shadow-[0_0_30px_-8px_rgba(59,130,246,0.1)]',
                },
                purple: {
                  bg: 'bg-gradient-to-br from-purple-500/[0.06] to-purple-500/[0.02]',
                  icon: 'text-purple-400/70',
                  iconBg: 'bg-purple-500/[0.08]',
                  border: 'border-purple-500/10',
                  glow: 'group-hover:shadow-[0_0_30px_-8px_rgba(168,85,247,0.1)]',
                },
                emerald: {
                  bg: 'bg-gradient-to-br from-emerald-500/[0.06] to-emerald-500/[0.02]',
                  icon: 'text-emerald-400/70',
                  iconBg: 'bg-emerald-500/[0.08]',
                  border: 'border-emerald-500/10',
                  glow: 'group-hover:shadow-[0_0_30px_-8px_rgba(16,185,129,0.1)]',
                },
              };
              const s = accents[m.accent];

              return (
                <motion.div
                  key={i}
                  variants={scaleIn}
                  whileHover={{ y: -4, transition: { duration: 0.25, ease: easeOutExpo } }}
                  className={`group relative rounded-2xl ${s.bg} border ${s.border} p-5 md:p-6 overflow-hidden backdrop-blur-sm transition-shadow duration-300 ${s.glow}`}
                >
                  {/* Subtle inner glow */}
                  <div className="absolute inset-0 rounded-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]" />

                  <div className="relative flex items-start justify-between mb-4">
                    <span className="text-[10px] md:text-[11px] font-semibold text-brand-muted/40 uppercase tracking-widest">
                      {m.label}
                    </span>
                    <div className={`w-10 h-10 rounded-xl ${s.iconBg} flex items-center justify-center`}>
                      <m.icon size={18} weight="duotone" className={s.icon} />
                    </div>
                  </div>
                  <p className="relative text-2xl md:text-3xl font-bold text-brand-light font-mono tracking-tight leading-none mb-1.5">
                    {m.value}
                  </p>
                  <p className="relative text-[10px] md:text-[11px] text-brand-muted/35 truncate">
                    {m.subtext}
                  </p>
                </motion.div>
              );
            })}
          </motion.div>

          {/* Product Grid */}
          <motion.div
            variants={fadeSlideUp}
            initial="initial"
            animate="animate"
          >
            <ProductGrid
              products={products}
              onAddToCart={cart.addToCart}
              search={search}
              onSearchChange={setSearch}
            />
          </motion.div>
        </div>
      </div>

      {/* Floating Cart FAB — Premium */}
      <AnimatePresence>
        {totalQty > 0 && (
          <motion.button
            key="pos-fab"
            onClick={() => setIsCartOpen(true)}
            initial={{ opacity: 0, scale: 0.8, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, y: 24 }}
            transition={{ duration: 0.4, ease: easeOutExpo }}
            className="fixed bottom-6 right-6 z-40 h-14 rounded-2xl bg-[var(--clr-gold)] text-brand-black shadow-[0_4px_32px_-4px_rgba(201,160,60,0.35)] flex items-center gap-2.5 px-5 transition-all duration-300 active:scale-[0.94] hover:shadow-[0_8px_40px_-4px_rgba(201,160,60,0.5)] hover:-translate-y-0.5 cursor-pointer"
          >
            <ShoppingCart size={20} weight="bold" />
            <span className="text-sm font-bold tabular-nums" style={{ fontFamily: "'Satoshi', 'Outfit', sans-serif" }}>
              ${cart.totalUsd.toFixed(2)}
            </span>
            <span className="min-w-[24px] h-[24px] rounded-full bg-brand-black/15 text-brand-black text-[10px] font-bold font-mono flex items-center justify-center px-1.5 leading-none tabular-nums">
              {totalQty}
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Cart Drawer — Premium Glass */}
      <AnimatePresence>
        {isCartOpen && (
          <motion.div
            key="cart-drawer"
            className="fixed inset-0 z-50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <motion.div
              className="absolute inset-0 bg-black/60 backdrop-blur-md"
              onClick={handleCloseCart}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
            <motion.div
              className="absolute right-0 top-0 bottom-0 w-full max-w-md bg-brand-dark/95 backdrop-blur-2xl border-l border-brand-border/20 shadow-[-8px_0_40px_-12px_rgba(0,0,0,0.4)] flex flex-col overflow-hidden"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.4, ease: easeOutExpo }}
            >
              {/* Mobile drag handle */}
              <div className="sm:hidden w-10 h-1 rounded-full bg-brand-muted/15 mx-auto mt-3 shrink-0" />
              <div className="relative flex-1 overflow-hidden">
                <CartPanel
                  items={cart.items}
                  totalUsd={cart.totalUsd}
                  totalSyp={cart.totalSyp}
                  exchangeRate={exchangeRate}
                  onUpdateQuantity={cart.updateQuantity}
                  onUpdateCustomPrice={cart.updateCustomPrice}
                  onRemove={cart.removeFromCart}
                  onCheckout={handleCheckout}
                  isOnline={isOnline}
                  loading={checkingOut}
                  discount={discount}
                  onDiscountChange={setDiscount}
                  onClose={handleCloseCart}
                />
                {pendingCheckout && !checkingOut && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-brand-dark/95 p-8 text-center">
                    <p className="text-sm text-brand-light">{t('pos.salePending')}</p>
                    <button
                      type="button"
                      onClick={handleCheckout}
                      className="rounded-xl bg-brand-gold px-4 py-3 text-sm font-bold text-brand-black"
                    >
                      {t('pos.retrySale')}
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
