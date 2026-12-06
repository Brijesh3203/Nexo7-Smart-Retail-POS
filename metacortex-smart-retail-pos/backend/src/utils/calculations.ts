import { DiscountType } from '@prisma/client';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface ServerCartItemInput {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  taxPercent: number;
  discountAmount?: number;
}

export interface CalculatedLineItem {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  discountAmount: number;
  taxPercent: number;
  taxAmount: number;
  lineTotal: number;
}

export interface CalculatedTotals {
  items: CalculatedLineItem[];
  subtotal: number;
  itemDiscountTotal: number;
  cartDiscountAmount: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  estimatedCost: number;
}

/**
 * Authoritative server-side financial calculation.
 * Never trusts client-provided subtotals, tax, or grand totals.
 */
export function calculateTransactionTotals(params: {
  items: ServerCartItemInput[];
  cartDiscountType?: DiscountType;
  cartDiscountValue?: number;
  taxInclusive?: boolean;
}): CalculatedTotals {
  const { items, cartDiscountType = 'NONE', cartDiscountValue = 0, taxInclusive = false } = params;

  let grossSubtotal = 0;
  let itemDiscountTotal = 0;

  const preItems = items.map((item) => {
    const lineGross = roundMoney(item.unitPrice * item.quantity);
    const rawItemDiscount = Math.max(0, item.discountAmount ?? 0);
    const clampedItemDiscount = roundMoney(Math.min(rawItemDiscount, lineGross));
    const netBeforeCartDiscount = roundMoney(lineGross - clampedItemDiscount);

    grossSubtotal = roundMoney(grossSubtotal + lineGross);
    itemDiscountTotal = roundMoney(itemDiscountTotal + clampedItemDiscount);

    return {
      ...item,
      lineGross,
      clampedItemDiscount,
      netBeforeCartDiscount,
    };
  });

  const netAfterItemDiscounts = roundMoney(grossSubtotal - itemDiscountTotal);

  let cartDiscountAmount = 0;
  if (cartDiscountType === 'FIXED') {
    cartDiscountAmount = roundMoney(Math.min(Math.max(0, cartDiscountValue), netAfterItemDiscounts));
  } else if (cartDiscountType === 'PERCENT') {
    const pct = Math.min(Math.max(0, cartDiscountValue), 100);
    cartDiscountAmount = roundMoney((netAfterItemDiscounts * pct) / 100);
  }

  let totalTax = 0;
  let totalAmount = 0;
  let estimatedCost = 0;

  // Distribute cart discount proportionally across items for accurate line tax calculation
  let distributedCartDiscount = 0;
  const calculatedItems: CalculatedLineItem[] = preItems.map((item, idx) => {
    let itemShareOfCartDiscount = 0;
    if (netAfterItemDiscounts > 0 && cartDiscountAmount > 0) {
      if (idx === preItems.length - 1) {
        itemShareOfCartDiscount = roundMoney(cartDiscountAmount - distributedCartDiscount);
      } else {
        itemShareOfCartDiscount = roundMoney(
          (item.netBeforeCartDiscount / netAfterItemDiscounts) * cartDiscountAmount
        );
        distributedCartDiscount = roundMoney(distributedCartDiscount + itemShareOfCartDiscount);
      }
    }

    const taxableOrGrossAfterDiscount = roundMoney(
      Math.max(0, item.netBeforeCartDiscount - itemShareOfCartDiscount)
    );
    const rate = Math.max(0, item.taxPercent) / 100;

    let taxAmount = 0;
    let lineTotal = 0;
    if (taxInclusive) {
      taxAmount = rate > 0 ? roundMoney(taxableOrGrossAfterDiscount - taxableOrGrossAfterDiscount / (1 + rate)) : 0;
      lineTotal = taxableOrGrossAfterDiscount;
    } else {
      taxAmount = roundMoney(taxableOrGrossAfterDiscount * rate);
      lineTotal = roundMoney(taxableOrGrossAfterDiscount + taxAmount);
    }

    totalTax = roundMoney(totalTax + taxAmount);
    totalAmount = roundMoney(totalAmount + lineTotal);
    estimatedCost = roundMoney(estimatedCost + item.costPrice * item.quantity);

    return {
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      quantity: item.quantity,
      unitPrice: roundMoney(item.unitPrice),
      costPrice: roundMoney(item.costPrice),
      discountAmount: item.clampedItemDiscount,
      taxPercent: roundMoney(item.taxPercent),
      taxAmount,
      lineTotal,
    };
  });

  const discountAmount = roundMoney(itemDiscountTotal + cartDiscountAmount);

  return {
    items: calculatedItems,
    subtotal: grossSubtotal,
    itemDiscountTotal,
    cartDiscountAmount,
    discountAmount,
    taxAmount: totalTax,
    totalAmount,
    estimatedCost,
  };
}
