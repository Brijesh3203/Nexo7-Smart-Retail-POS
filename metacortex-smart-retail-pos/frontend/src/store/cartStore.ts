import { create } from 'zustand';
import { CartItem, Customer, DiscountType, Product } from '../types';

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

interface CartState {
  items: CartItem[];
  selectedCustomer: Customer | null;
  cartDiscountType: DiscountType;
  cartDiscountValue: number;
  taxInclusive: boolean;
  addItem: (product: Product, qty?: number) => void;
  updateQty: (productId: string, qty: number) => void;
  setItemDiscount: (productId: string, discountAmount: number) => void;
  removeItem: (productId: string) => void;
  setCustomer: (customer: Customer | null) => void;
  setCartDiscount: (type: DiscountType, value: number) => void;
  setTaxInclusive: (inclusive: boolean) => void;
  restoreCart: (payload: {
    items: CartItem[];
    customer: Customer | null;
    cartDiscountType: DiscountType;
    cartDiscountValue: number;
  }) => void;
  clearCart: () => void;
  getTotals: () => {
    subtotal: number;
    itemDiscountTotal: number;
    cartDiscountAmount: number;
    discountAmount: number;
    taxAmount: number;
    totalAmount: number;
    itemCount: number;
  };
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  selectedCustomer: null,
  cartDiscountType: 'NONE',
  cartDiscountValue: 0,
  taxInclusive: false,

  addItem: (product, qty = 1) =>
    set((state) => {
      const existing = state.items.find((i) => i.product.id === product.id);
      if (existing) {
        return {
          items: state.items.map((i) =>
            i.product.id === product.id ? { ...i, quantity: i.quantity + qty } : i
          ),
        };
      }
      return {
        items: [...state.items, { product, quantity: qty, discountAmount: 0 }],
      };
    }),

  updateQty: (productId, qty) =>
    set((state) => {
      if (qty <= 0) {
        return { items: state.items.filter((i) => i.product.id !== productId) };
      }
      return {
        items: state.items.map((i) =>
          i.product.id === productId ? { ...i, quantity: qty } : i
        ),
      };
    }),

  setItemDiscount: (productId, discountAmount) =>
    set((state) => ({
      items: state.items.map((i) =>
        i.product.id === productId
          ? {
              ...i,
              discountAmount: Math.max(
                0,
                Math.min(discountAmount, Number(i.product.sellingPrice) * i.quantity)
              ),
            }
          : i
      ),
    })),

  removeItem: (productId) =>
    set((state) => ({
      items: state.items.filter((i) => i.product.id !== productId),
    })),

  setCustomer: (selectedCustomer) => set({ selectedCustomer }),

  setCartDiscount: (cartDiscountType, cartDiscountValue) =>
    set({ cartDiscountType, cartDiscountValue: Math.max(0, cartDiscountValue) }),

  setTaxInclusive: (taxInclusive) => set({ taxInclusive }),

  restoreCart: (payload) =>
    set({
      items: payload.items,
      selectedCustomer: payload.customer,
      cartDiscountType: payload.cartDiscountType,
      cartDiscountValue: payload.cartDiscountValue,
    }),

  clearCart: () =>
    set({
      items: [],
      selectedCustomer: null,
      cartDiscountType: 'NONE',
      cartDiscountValue: 0,
    }),

  getTotals: () => {
    const { items, cartDiscountType, cartDiscountValue, taxInclusive } = get();
    let subtotal = 0;
    let itemDiscountTotal = 0;

    const pre = items.map((item) => {
      const lineGross = roundMoney(Number(item.product.sellingPrice) * item.quantity);
      const itemDisc = roundMoney(Math.min(Math.max(0, item.discountAmount), lineGross));
      const net = roundMoney(lineGross - itemDisc);
      subtotal = roundMoney(subtotal + lineGross);
      itemDiscountTotal = roundMoney(itemDiscountTotal + itemDisc);
      return { item, net };
    });

    const netAfterItem = roundMoney(subtotal - itemDiscountTotal);
    let cartDiscountAmount = 0;
    if (cartDiscountType === 'FIXED') {
      cartDiscountAmount = roundMoney(Math.min(cartDiscountValue, netAfterItem));
    } else if (cartDiscountType === 'PERCENT') {
      cartDiscountAmount = roundMoney((netAfterItem * Math.min(cartDiscountValue, 100)) / 100);
    }

    let taxAmount = 0;
    let totalAmount = 0;
    let distributed = 0;

    pre.forEach((entry, idx) => {
      let share = 0;
      if (netAfterItem > 0 && cartDiscountAmount > 0) {
        if (idx === pre.length - 1) {
          share = roundMoney(cartDiscountAmount - distributed);
        } else {
          share = roundMoney((entry.net / netAfterItem) * cartDiscountAmount);
          distributed = roundMoney(distributed + share);
        }
      }
      const afterDisc = roundMoney(Math.max(0, entry.net - share));
      const rate = Math.max(0, Number(entry.item.product.taxPercent || 0)) / 100;
      let lineTax = 0;
      let lineTotal = 0;
      if (taxInclusive) {
        lineTax = rate > 0 ? roundMoney(afterDisc - afterDisc / (1 + rate)) : 0;
        lineTotal = afterDisc;
      } else {
        lineTax = roundMoney(afterDisc * rate);
        lineTotal = roundMoney(afterDisc + lineTax);
      }
      taxAmount = roundMoney(taxAmount + lineTax);
      totalAmount = roundMoney(totalAmount + lineTotal);
    });

    return {
      subtotal,
      itemDiscountTotal,
      cartDiscountAmount,
      discountAmount: roundMoney(itemDiscountTotal + cartDiscountAmount),
      taxAmount,
      totalAmount,
      itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    };
  },
}));
