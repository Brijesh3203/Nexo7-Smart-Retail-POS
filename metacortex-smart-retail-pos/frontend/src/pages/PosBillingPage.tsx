import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Barcode,
  Plus,
  Minus,
  Trash2,
  PauseCircle,
  PlayCircle,
  ShoppingCart,
  CreditCard,
  Banknote,
  Smartphone,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  WifiOff,
} from 'lucide-react';
import { api, ApiError } from '../services/api';
import {
  cacheCatalogAndCustomers,
  enqueueOfflineSale,
} from '../services/syncService';
import { offlineDb } from '../db/dexie';
import { useCartStore } from '../store/cartStore';
import { useSettingsStore } from '../store/settingsStore';
import { useAuthStore } from '../store/authStore';
import { useNetworkStore } from '../store/networkStore';
import { t } from '../i18n/translations';
import {
  Category,
  Customer,
  DiscountType,
  HeldSale,
  PaymentMethod,
  Product,
  Transaction,
} from '../types';
import { Modal } from '../components/Modal';
import { Receipt80mm } from '../components/Receipt80mm';

export const PosBillingPage: React.FC = () => {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { user } = useAuthStore();
  const { settings, formatMoney, language } = useSettingsStore();
  const { isOnline } = useNetworkStore();
  const {
    items,
    selectedCustomer,
    cartDiscountType,
    cartDiscountValue,
    addItem,
    updateQty,
    setItemDiscount,
    removeItem,
    setCustomer,
    setCartDiscount,
    setTaxInclusive,
    restoreCart,
    clearCart,
    getTotals,
  } = useCartStore();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [heldSales, setHeldSales] = useState<HeldSale[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Modals
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);

  // Checkout state
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [amountReceived, setAmountReceived] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const totals = getTotals();

  const loadPosData = async () => {
    const cached = await cacheCatalogAndCustomers();
    setProducts(cached.products);
    setCategories(cached.categories);
    setCustomers(cached.customers);
    const held = await offlineDb.heldSales.orderBy('createdAt').reverse().toArray();
    setHeldSales(held);
  };

  useEffect(() => {
    setTaxInclusive(Boolean(settings.taxInclusive));
  }, [settings.taxInclusive, setTaxInclusive]);

  useEffect(() => {
    loadPosData();
  }, []);

  const showToast = (type: 'success' | 'error' | 'info', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const handleHoldSale = async () => {
    if (items.length === 0) {
      showToast('info', 'Cart is empty — nothing to hold.');
      return;
    }
    const held: HeldSale = {
      id: `HELD-${Date.now()}`,
      label: selectedCustomer?.name || `Walk-in (${items.length} items)`,
      items,
      customerId: selectedCustomer?.id ?? null,
      customerName: selectedCustomer?.name ?? null,
      cartDiscountType,
      cartDiscountValue,
      createdAt: new Date().toISOString(),
    };
    await offlineDb.heldSales.put(held);
    const updatedHeld = await offlineDb.heldSales.orderBy('createdAt').reverse().toArray();
    setHeldSales(updatedHeld);
    clearCart();
    showToast('info', `Sale held (${held.label}). Resume anytime from Held Sales.`);
  };

  const handleResumeHeld = async (held: HeldSale) => {
    const matchedCustomer = held.customerId
      ? customers.find((c) => c.id === held.customerId) || null
      : null;
    restoreCart({
      items: held.items,
      customer: matchedCustomer,
      cartDiscountType: held.cartDiscountType,
      cartDiscountValue: held.cartDiscountValue,
    });
    await offlineDb.heldSales.delete(held.id);
    setHeldSales(await offlineDb.heldSales.orderBy('createdAt').reverse().toArray());
    setHeldModalOpen(false);
  };

  const openCheckout = () => {
    if (items.length === 0) {
      showToast('error', 'Add at least one product to the cart before checkout.');
      return;
    }
    setPaymentMethod('CASH');
    setAmountReceived(totals.totalAmount.toFixed(2));
    setCheckoutOpen(true);
  };

  // Keyboard shortcuts: F2 Search, F4 Checkout, F8 Hold Sale, ESC handled in Modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        openCheckout();
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleHoldSale();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleAddProduct = (product: Product) => {
    const currentInCart = items.find((i) => i.product.id === product.id)?.quantity ?? 0;
    if (!settings.allowNegativeStock && product.currentStock <= currentInCart) {
      showToast('error', `Insufficient stock for ${product.name} (${product.currentStock} available).`);
      return;
    }
    addItem(product, 1);
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim().toLowerCase();
    if (!code) return;
    const match = products.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === code) ||
        p.sku.toLowerCase() === code
    );
    if (match) {
      handleAddProduct(match);
      setBarcodeInput('');
    } else {
      showToast('error', `No product found matching barcode/SKU "${barcodeInput}".`);
    }
  };

  const handleCompleteSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;

    const receivedNum = Number(amountReceived || 0);
    if (paymentMethod === 'CASH' && receivedNum < totals.totalAmount) {
      showToast('error', 'Cash received cannot be less than the grand total.');
      return;
    }
    if (paymentMethod === 'CUSTOMER_CREDIT') {
      if (!selectedCustomer) {
        showToast('error', 'Please select a registered customer for Customer Credit sales.');
        return;
      }
      const projected = Number(selectedCustomer.outstandingBalance) + totals.totalAmount;
      if (projected > Number(selectedCustomer.creditLimit)) {
        showToast(
          'error',
          `Credit limit exceeded. Available credit: ${formatMoney(
            Math.max(0, Number(selectedCustomer.creditLimit) - Number(selectedCustomer.outstandingBalance))
          )}`
        );
        return;
      }
    }

    setSubmitting(true);
    const idempotencyKey = crypto.randomUUID();
    const localTxId = `OFF-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const saveOfflineFallback = async () => {
      const localReceiptNum = `NX7-OFF-${String(Date.now()).slice(-6)}`;
      const offlineReceipt = await enqueueOfflineSale({
        localTransactionId: localTxId,
        idempotencyKey,
        receiptNumber: localReceiptNum,
        cashierId: user!.id,
        cashierName: user!.name,
        customerId: selectedCustomer?.id ?? null,
        customerName: selectedCustomer?.name ?? null,
        items: items.map((i) => ({
          productId: i.product.id,
          productName: i.product.name,
          sku: i.product.sku,
          quantity: i.quantity,
          unitPrice: Number(i.product.sellingPrice),
          discountAmount: i.discountAmount,
          taxPercent: Number(i.product.taxPercent),
        })),
        cartDiscountType,
        cartDiscountValue,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        paymentMethod,
        amountReceived:
          paymentMethod === 'CASH'
            ? receivedNum
            : paymentMethod === 'CUSTOMER_CREDIT'
              ? 0
              : totals.totalAmount,
        changeGiven:
          paymentMethod === 'CASH' ? Math.max(0, Number((receivedNum - totals.totalAmount).toFixed(2))) : 0,
        syncStatus: 'PENDING',
        retryCount: 0,
        createdAt: new Date().toISOString(),
      });

      setProducts(await offlineDb.products.toArray());
      clearCart();
      setCheckoutOpen(false);
      setReceiptTx(offlineReceipt);
      showToast('info', 'Offline mode: Sale saved to IndexedDB and queued for auto-sync.');
    };

    try {
      if (!isOnline) {
        await saveOfflineFallback();
        return;
      }

      const created = await api.post<Transaction>('/transactions', {
        items: items.map((i) => ({
          productId: i.product.id,
          quantity: i.quantity,
          discountAmount: i.discountAmount,
        })),
        customerId: selectedCustomer?.id ?? null,
        cartDiscountType,
        cartDiscountValue,
        paymentMethod,
        amountReceived: paymentMethod === 'CASH' ? receivedNum : totals.totalAmount,
        idempotencyKey,
      });

      clearCart();
      setCheckoutOpen(false);
      setReceiptTx(created);
      showToast('success', `Sale ${created.receiptNumber} completed!`);
      await loadPosData();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        await saveOfflineFallback();
      } else {
        showToast('error', err instanceof ApiError ? err.message : 'Checkout failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const filteredProducts = products.filter((p) => {
    if (!p.isActive) return false;
    const matchesCategory = !selectedCategoryId || p.categoryId === selectedCategoryId;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.barcode && p.barcode.toLowerCase().includes(q));
    return matchesCategory && matchesSearch;
  });

  const changeDue =
    paymentMethod === 'CASH'
      ? Math.max(0, Number(amountReceived || 0) - totals.totalAmount)
      : 0;

  return (
    <div className="flex flex-col lg:flex-row gap-4 h-full min-h-[calc(100vh-7rem)]">
      {/* LEFT SIDE: Catalog Search, Barcode, Categories, Product Grid */}
      <div className="flex-1 flex flex-col min-w-0 space-y-3">
        {toast && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-medium border flex items-center gap-2 ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : toast.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-blue-50 border-blue-200 text-blue-800'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {/* Search & Barcode Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
          <div className="sm:col-span-7 relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(language, 'searchProducts')}
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
          <form onSubmit={handleBarcodeSubmit} className="sm:col-span-5 flex gap-1.5">
            <div className="relative flex-1">
              <Barcode className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Scan barcode / SKU + Enter"
                className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-xs font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Add
            </button>
          </form>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategoryId('')}
            className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              !selectedCategoryId
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {t(language, 'allCategories')}
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategoryId(cat.id)}
              className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                selectedCategoryId === cat.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Product Cards Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 overflow-y-auto pr-1 pb-2">
          {filteredProducts.map((product) => {
            const isOut = product.currentStock <= 0 && !settings.allowNegativeStock;
            const isLow = product.currentStock <= product.minStock;
            return (
              <div
                key={product.id}
                className={`rounded-xl bg-white border p-3 shadow-sm flex flex-col justify-between transition-colors ${
                  isOut ? 'border-slate-200 opacity-65' : 'border-slate-200 hover:border-blue-300'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <img
                      src={product.imageUrl || '/products/grocery.svg'}
                      alt={product.name}
                      className="h-12 w-12 rounded-lg border border-slate-100 bg-slate-50"
                    />
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        product.currentStock <= 0
                          ? 'bg-red-100 text-red-700'
                          : isLow
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {product.currentStock > 0
                        ? `${product.currentStock} ${t(language, 'inStock')}`
                        : t(language, 'outOfStock')}
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-xs font-bold text-slate-900 line-clamp-2 min-h-[2rem]">
                    {product.name}
                  </h3>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">{product.sku}</div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {formatMoney(product.sellingPrice)}
                  </span>
                  <button
                    type="button"
                    disabled={isOut}
                    onClick={() => handleAddProduct(product)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 active:scale-[0.98]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t(language, 'addToCart')}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* RIGHT SIDE: Cart, Discounts, Customer, Totals & Checkout */}
      <div className="w-full lg:w-[400px] xl:w-[430px] shrink-0 bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col">
        {/* Cart Header */}
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900">
              {t(language, 'cartTitle')} ({totals.itemCount})
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            {heldSales.length > 0 && (
              <button
                type="button"
                onClick={() => setHeldModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
              >
                <PlayCircle className="h-3.5 w-3.5" />
                Held ({heldSales.length})
              </button>
            )}
            <button
              type="button"
              onClick={clearCart}
              disabled={items.length === 0}
              className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-red-600 disabled:opacity-40"
            >
              {t(language, 'clearCart')}
            </button>
          </div>
        </div>

        {/* Customer Selection */}
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60">
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            Customer Account
          </label>
          <select
            value={selectedCustomer?.id || ''}
            onChange={(e) => {
              const found = customers.find((c) => c.id === e.target.value) || null;
              setCustomer(found);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="">{t(language, 'walkInCustomer')}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.phone}) — Credit Avail:{' '}
                {formatMoney(Math.max(0, Number(c.creditLimit) - Number(c.outstandingBalance)))}
              </option>
            ))}
          </select>
        </div>

        {/* Cart Line Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 px-4 min-h-[200px]">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center py-10 text-center text-slate-400">
              <ShoppingCart className="h-8 w-8 mb-2 opacity-40" />
              <p className="text-xs font-medium">Cart is empty</p>
              <p className="text-[11px] mt-0.5">Tap products or scan a barcode to start billing</p>
            </div>
          ) : (
            items.map((item) => {
              const lineNet =
                Number(item.product.sellingPrice) * item.quantity - item.discountAmount;
              return (
                <div key={item.product.id} className="py-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {item.product.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatMoney(item.product.sellingPrice)} × {item.quantity}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-bold text-slate-900">
                        {formatMoney(Math.max(0, lineNet))}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeItem(item.product.id)}
                        className="text-slate-400 hover:text-red-600 p-0.5"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, item.quantity - 1)}
                        className="p-1.5 text-slate-600 hover:bg-slate-200 rounded-l-lg"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="px-3 text-xs font-bold text-slate-900">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => handleAddProduct(item.product)}
                        className="p-1.5 text-slate-600 hover:bg-slate-200 rounded-r-lg"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-500">Item Disc (R):</span>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={item.discountAmount || ''}
                        placeholder="0"
                        onChange={(e) =>
                          setItemDiscount(item.product.id, Number(e.target.value || 0))
                        }
                        className="w-16 rounded-md border border-slate-200 px-2 py-1 text-right text-xs"
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Cart Discount & Totals */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">Cart Discount</span>
            <div className="flex items-center gap-1.5">
              <select
                value={cartDiscountType}
                onChange={(e) =>
                  setCartDiscount(e.target.value as DiscountType, cartDiscountValue)
                }
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value="NONE">None</option>
                <option value="FIXED">Fixed (R)</option>
                <option value="PERCENT">Percent (%)</option>
              </select>
              {cartDiscountType !== 'NONE' && (
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={cartDiscountValue || ''}
                  onChange={(e) =>
                    setCartDiscount(cartDiscountType, Number(e.target.value || 0))
                  }
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-xs"
                />
              )}
            </div>
          </div>

          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>{t(language, 'subtotal')}</span>
              <span>{formatMoney(totals.subtotal)}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-600 font-medium">
                <span>{t(language, 'discount')}</span>
                <span>-{formatMoney(totals.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>{t(language, 'tax')}</span>
              <span>{formatMoney(totals.taxAmount)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
              <span>{t(language, 'grandTotal')}</span>
              <span>{formatMoney(totals.totalAmount)}</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={handleHoldSale}
              disabled={items.length === 0}
              className="col-span-1 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white py-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <PauseCircle className="h-4 w-4" />
              <span>{t(language, 'holdSale')}</span>
            </button>
            <button
              type="button"
              onClick={openCheckout}
              disabled={items.length === 0}
              className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
            >
              {!isOnline && <WifiOff className="h-4 w-4" />}
              <span>{t(language, 'checkout')}</span>
            </button>
          </div>
          <div className="text-[10px] text-center text-slate-400">
            Shortcuts: F2 Search · F4 Checkout · F8 Hold Sale · ESC Close
          </div>
        </div>
      </div>

      {/* Checkout Modal */}
      <Modal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        title="Complete Payment"
        subtitle={`Grand Total: ${formatMoney(totals.totalAmount)}`}
      >
        <form onSubmit={handleCompleteSale} className="space-y-4">
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-800">
            {t(language, 'simulatedNotice')}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              {t(language, 'paymentMethod')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'CASH', label: 'Cash', icon: Banknote },
                { id: 'CARD_SIMULATED', label: 'Card (POS Terminal)', icon: CreditCard },
                { id: 'UPI_SIMULATED', label: 'UPI / Instant EFT', icon: Smartphone },
                { id: 'CUSTOMER_CREDIT', label: 'Customer Credit', icon: UserCheck },
              ].map((pm) => {
                const Icon = pm.icon;
                const active = paymentMethod === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setPaymentMethod(pm.id as PaymentMethod)}
                    className={`flex items-center gap-2 rounded-xl border p-3 text-left text-xs font-semibold transition-all ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-700 ring-1 ring-blue-600'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{pm.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {paymentMethod === 'CASH' && (
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700">
                {t(language, 'amountReceived')}
              </label>
              <input
                type="number"
                step="0.01"
                min={totals.totalAmount}
                required
                value={amountReceived}
                onChange={(e) => setAmountReceived(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Exact', val: totals.totalAmount },
                  { label: 'R50', val: 50 },
                  { label: 'R100', val: 100 },
                  { label: 'R200', val: 200 },
                  { label: 'R500', val: 500 },
                ].map((btn) => (
                  <button
                    key={btn.label}
                    type="button"
                    onClick={() => setAmountReceived(btn.val.toFixed(2))}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-800">
                  {t(language, 'changeDue')}
                </span>
                <span className="text-lg font-bold text-emerald-700">
                  {formatMoney(changeDue)}
                </span>
              </div>
            </div>
          )}

          {paymentMethod === 'CUSTOMER_CREDIT' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              {selectedCustomer ? (
                <>
                  <div className="font-semibold text-slate-900">{selectedCustomer.name}</div>
                  <div className="text-slate-600">
                    Credit Limit: {formatMoney(selectedCustomer.creditLimit)} · Current Balance:{' '}
                    {formatMoney(selectedCustomer.outstandingBalance)}
                  </div>
                </>
              ) : (
                <div className="text-red-600 font-medium">
                  Select a registered customer on the cart panel before charging Customer Credit.
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setCheckoutOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? 'Processing...' : t(language, 'completeSale')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Held Sales Modal */}
      <Modal
        open={heldModalOpen}
        onClose={() => setHeldModalOpen(false)}
        title="Held Sales Queue"
        subtitle="Resume any paused transaction"
      >
        <div className="space-y-2">
          {heldSales.map((h) => (
            <div
              key={h.id}
              className="rounded-xl border border-slate-200 p-3 flex items-center justify-between"
            >
              <div>
                <div className="text-xs font-bold text-slate-900">{h.label}</div>
                <div className="text-[11px] text-slate-500">
                  {new Date(h.createdAt).toLocaleTimeString()} · {h.items.length} product line(s)
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleResumeHeld(h)}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Resume
              </button>
            </div>
          ))}
        </div>
      </Modal>

      {/* Printable 80mm Receipt Modal */}
      <Modal
        open={Boolean(receiptTx)}
        onClose={() => setReceiptTx(null)}
        title="Sale Receipt Ready"
        subtitle={
          receiptTx?.isOfflineSynced === false && receiptTx?.localTransactionId
            ? 'Saved offline in IndexedDB (pending sync)'
            : 'Transaction recorded & inventory updated'
        }
        maxWidthClass="max-w-md"
      >
        {receiptTx && <Receipt80mm transaction={receiptTx} />}
      </Modal>
    </div>
  );
};
