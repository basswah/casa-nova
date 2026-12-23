import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AnimatePresence, motion, type Easing } from 'framer-motion';
import {
  ShoppingCart,
  Package,
  Basket,
  CurrencyDollar,
  Hash,
} from '@phosphor-icons/react';
import { usePosProducts } from '@/features/pos/hooks/usePosProducts';
import { usePosCart } from '@/features/pos/hooks/usePosCart';
import { useUnsavedCartWarning } from '@/features/pos/hooks/useUnsavedCartWarning';
import { ProductGrid } from '@/features/pos/components/ProductGrid';
import { CartPanel } from '@/features/pos/components/CartPanel';
import { Dialog } from '@/features/shared/components/Dialog';
import { completeSale, OperationUncertainError } from '@/features/sales/services/api';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import { OperationRejected, PendingOperationConflict, PendingStorageError, pendingOperationEvent } from '@/lib/pending-operations';
import { getOperationActor } from '@/lib/operation-actor';
import { invalidateBusinessQueries } from '@/lib/invalidate-business-queries';
import { useSettings } from '@/features/settings/hooks/useSettingsQuery';
import { useProfile } from '@/features/admin/hooks/useUsers';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { Skeleton } from '@/features/shared/components/Skeleton';
import type { CheckoutPayload, RpcSaleResponse } from '@/types/pos';
import { cartBaseItems, priceCart } from '@/features/pos/services/cart-pricing';
import { useNetworkStatus } from '@/lib/use-network-status';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';

interface PendingCheckout {
  items: CheckoutPayload['items'];
  pricing?: { baseItems: CheckoutPayload['items']; discount: number };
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
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const retryable = useRetryableOperation('sale');
  const checkoutLock = useRef(false);
  const [discount, setDiscount] = useState(0);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const isOnline = useNetworkStatus();
  const { data: products = [], isLoading, error, retry } = usePosProducts();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { profile } = useProfile();
  const addToast = useToastStore((s) => s.addToast);
  const exchangeRate = settings?.exchangeRate ?? 0;
  const cart = usePosCart(products, exchangeRate);
  useUnsavedCartWarning(cart.items.length > 0 && !pendingCheckout);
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
    const cartValue = priceCart(cart.items, discount).totalUsd;
    const cartCount = cart.items.length;
    return { totalItems, totalStock, cartValue, cartCount };
  }, [products, cart, discount]);

  const handleCheckout = useCallback(async () => {
    if (checkoutLock.current || (cart.items.length === 0 && !pendingCheckout)) return;
    if (!pendingCheckout && (!Number.isFinite(exchangeRate) || exchangeRate <= 0)) {
      addToast(t('settings.invalidRate', 'Please enter a valid rate'), 'error');
      return;
    }

    checkoutLock.current = true;
    setCheckoutError(null);
    setCheckingOut(true);
    try {
      const request = pendingCheckout ?? (() => {
        const pricing = priceCart(cart.items, discount);
        return {
          pricing: { baseItems: cartBaseItems(cart.items), discount },
          items: pricing.items.map(({ product_id, quantity, unit_price_usd, unit_price_syp }) => ({
            product_id, quantity, unit_price_usd, unit_price_syp,
          })),
        };
      })();
      setPendingCheckout(request);

      await retryable({ items: request.items, paymentMethod: 'cash', pricing: request.pricing }, async operationId => {
        const result: RpcSaleResponse = await completeSale(operationId, request.items, 'cash', request.pricing);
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
      void invalidateBusinessQueries(queryClient, 'sale');

      addToast(t('pos.saleComplete'), 'success');
    } catch (err) {
      if (err instanceof OperationRejected || (err instanceof PendingStorageError && !err.resultConfirmed) || err instanceof PendingOperationConflict) {
        setPendingCheckout(null);
      }
      setCheckoutError(t(err instanceof OperationRejected ? 'pos.saleRejected' : 'pos.saleUnconfirmed'));
    } finally {
      checkoutLock.current = false;
      setCheckingOut(false);
    }
  }, [cart, discount, addToast, queryClient, t, pendingCheckout, retryable, exchangeRate]);

  const handleCloseCart = useCallback(() => {
    setIsCartOpen(false);
    setCheckoutError(null);
  }, []);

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
          <div className="absolute top-[-20%] left-[-10%] w-[600px] h-[600px] rounded-full bg-[var(--clr-accent)]/[0.03] blur-[140px]" />
          <div className="absolute bottom-[-15%] right-[-5%] w-[450px] h-[450px] rounded-full bg-brand-accent/[0.02] blur-[120px]" />
        </div>

        <div className="px-1 md:px-5 lg:px-8 pt-3 md:pt-5 pb-12 max-w-[1600px] mx-auto">
          <motion.div variants={fadeSlideUp} className="mb-4 md:mb-5">
            <Skeleton className="h-9 w-48 rounded-lg" />
          </motion.div>

          <motion.div variants={fadeSlideUp} className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3 mb-4 md:mb-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-20 md:h-24 rounded-xl bg-brand-dark/60 border border-brand-border/20 p-5 backdrop-blur-sm">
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
        <QueryErrorState onRetry={() => void retry()} />
      </div>
    );
  }

  return (
    <>
      <div className="min-h-[100dvh] relative overflow-hidden">
        {/* Ambient background */}
        <div className="absolute inset-0 pointer-events-none" style={{ zIndex: -1 }}>
          <div className="absolute top-[-20%] left-[-10%] w-[600px] h-[600px] rounded-full bg-[var(--clr-accent)]/[0.03] blur-[140px]" />
          <div className="absolute bottom-[-15%] right-[-5%] w-[450px] h-[450px] rounded-full bg-brand-accent/[0.02] blur-[120px]" />
          <div className="absolute top-[40%] left-[50%] w-[300px] h-[300px] rounded-full bg-brand-accent/[0.015] blur-[100px] -translate-x-1/2 -translate-y-1/2" />
        </div>

        <div className="px-1 md:px-5 lg:px-8 pt-3 md:pt-5 pb-12 max-w-[1600px] mx-auto">
          {/* Register heading */}
          <motion.div
            variants={stagger}
            initial="initial"
            animate="animate"
            className="mb-4 md:mb-5"
          >
            <motion.h1
              variants={fadeSlideUp}
              className="text-2xl md:text-3xl font-bold leading-tight"
            >
              <span className="text-brand-light">{t('pos.title')}</span>
            </motion.h1>

          </motion.div>

          {/* Register summary */}
          <motion.div
            variants={stagger}
            initial="initial"
            animate="animate"
            className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3 mb-4 md:mb-5"
          >
            {[
              {
                label: t('pos.totalProducts'),
                value: metrics.totalItems.toLocaleString(),
                subtext: t('pos.stock', { count: metrics.totalStock }),
                icon: Package,
              },
              {
                label: t('pos.totalQuantity'),
                value: metrics.totalStock.toLocaleString(),
                subtext: t('inventory.inStock', { defaultValue: 'in stock' }),
                icon: Hash,
              },
              {
                label: t('pos.cartItems'),
                value: metrics.cartCount.toLocaleString(),
                subtext: metrics.cartCount === 0 ? t('pos.cartEmpty') : `${metrics.cartCount} ${metrics.cartCount === 1 ? t('pos.item') : t('pos.items')}`,
                icon: Basket,
              },
              {
                label: t('pos.cartTotal'),
                value: `$${metrics.cartValue.toFixed(2)}`,
                subtext: t('pos.usdTotal'),
                icon: CurrencyDollar,
              },
            ].map((m, i) => {
              const total = i === 3;
              return (
                <motion.div key={i} variants={scaleIn} className={`rounded-xl border p-3 md:p-4 flex items-center gap-3 ${total ? 'bg-brand-accent/8 border-brand-accent/40' : 'bg-brand-dark border-brand-border/50'}`}>
                  <div className="hidden sm:flex w-9 h-9 rounded-lg bg-brand-accent/10 text-brand-accent items-center justify-center shrink-0">
                    <m.icon size={18} weight="regular" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-brand-muted truncate">{m.label}</p>
                    <p className={`text-lg md:text-xl font-bold tabular-nums leading-tight ${total ? 'text-brand-accent' : 'text-brand-light'}`}>{m.value}</p>
                    <p className="hidden md:block text-xs text-brand-muted truncate">{m.subtext}</p>
                  </div>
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
            data-cart-trigger
            aria-label={t('pos.cart', { count: totalQty })}
            onClick={() => setIsCartOpen(true)}
            initial={{ opacity: 0, scale: 0.8, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, y: 24 }}
            transition={{ duration: 0.4, ease: easeOutExpo }}
            className="fixed bottom-6 end-6 z-40 h-14 rounded-2xl bg-[var(--clr-accent)] text-brand-on-accent shadow-[0_4px_32px_-4px_rgba(6,61,57,0.35)] flex items-center gap-2.5 px-5 transition-all duration-300 active:scale-[0.94] hover:shadow-[0_8px_40px_-4px_rgba(6,61,57,0.5)] hover:-translate-y-0.5 cursor-pointer"
          >
            <ShoppingCart size={20} weight="bold" />
            <span className="text-sm font-bold tabular-nums">
              ${metrics.cartValue.toFixed(2)}
            </span>
            <span className="min-w-[24px] h-[24px] rounded-full bg-brand-on-accent/15 text-brand-on-accent text-[10px] font-bold font-mono flex items-center justify-center px-1.5 leading-none tabular-nums">
              {totalQty}
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Cart Drawer — Premium Glass */}
      <AnimatePresence>
        {isCartOpen && (
          <Dialog open label={t('pos.cart', { count: cart.items.length })} onClose={handleCloseCart}
            dismissible={!checkingOut} placement="drawer">
            <motion.div
              data-cart-drawer
              className="absolute end-0 top-0 bottom-0 w-full max-w-md bg-brand-dark/95 backdrop-blur-2xl border-s border-brand-border/20 shadow-[-8px_0_40px_-12px_rgba(0,0,0,0.4)] flex flex-col overflow-hidden"
              initial={{ x: document.documentElement.dir === 'rtl' ? '-100%' : '100%' }}
              animate={{ x: 0 }}
              exit={{ x: document.documentElement.dir === 'rtl' ? '-100%' : '100%' }}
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
                  canEditPrices={profile?.role === 'admin' || profile?.role === 'manager'}
                  error={checkoutError}
                  discount={discount}
                  onDiscountChange={setDiscount}
                  onClose={handleCloseCart}
                />
                {pendingCheckout && !checkingOut && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-brand-dark/95 p-8 text-center">
                    <p className="text-sm text-brand-light">{t('pos.salePending')}</p>
                    {checkoutError && <p role="alert" className="text-sm text-status-danger">{checkoutError}</p>}
                    <button
                      type="button"
                      onClick={handleCheckout}
                      className="rounded-xl bg-brand-accent px-4 py-3 text-sm font-bold text-brand-on-accent"
                    >
                      {t('pos.retrySale')}
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          </Dialog>
        )}
      </AnimatePresence>
    </>
  );
};
