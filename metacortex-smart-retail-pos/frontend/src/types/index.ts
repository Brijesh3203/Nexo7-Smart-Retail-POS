export type Role = 'ADMIN' | 'MANAGER' | 'CASHIER';
export type LanguageCode = 'en' | 'zu' | 'st';
export type PaymentMethod = 'CASH' | 'CARD_SIMULATED' | 'UPI_SIMULATED' | 'CUSTOMER_CREDIT';
export type TransactionStatus = 'COMPLETED' | 'REFUNDED' | 'PARTIALLY_REFUNDED' | 'CANCELLED';
export type DiscountType = 'NONE' | 'FIXED' | 'PERCENT';
export type CustomerType = 'WALK_IN' | 'REGULAR' | 'CREDIT' | 'WHOLESALE';

export interface Employee {
  id: string;
  employeeCode: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  role: Role;
  isActive?: boolean;
}

export interface DemoAccountGuide {
  employeeCode: string;
  role: Role;
  pin: string;
  label: string;
}

export interface StoreSettings {
  id: number;
  storeName: string;
  brandName: string;
  address: string;
  phone: string;
  email: string;
  currencyCode: string;
  currencySymbol: string;
  defaultTaxRate: number;
  taxInclusive: boolean;
  receiptHeader: string;
  receiptFooter: string;
  allowNegativeStock: boolean;
  language: LanguageCode;
}

export interface Category {
  id: string;
  name: string;
  description?: string | null;
  color: string;
  _count?: { products: number };
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode?: string | null;
  categoryId: string;
  category?: Category;
  purchasePrice: number;
  sellingPrice: number;
  taxPercent: number;
  currentStock: number;
  minStock: number;
  unit: string;
  imageUrl?: string | null;
  isActive: boolean;
  updatedAt?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  customerType: CustomerType;
  creditLimit: number;
  outstandingBalance: number;
  totalPurchases: number;
  createdAt?: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  outstandingBalance: number;
  createdAt?: string;
}

export interface TransactionItem {
  id?: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  costPrice?: number;
  discountAmount: number;
  taxPercent: number;
  taxAmount: number;
  lineTotal: number;
}

export interface Transaction {
  id: string;
  receiptNumber: string;
  idempotencyKey?: string | null;
  localTransactionId?: string | null;
  cashierId: string;
  cashier?: { id: string; name: string; employeeCode: string };
  customerId?: string | null;
  customer?: { id: string; name: string; phone: string } | null;
  subtotal: number;
  discountAmount: number;
  cartDiscountType: DiscountType;
  cartDiscountValue: number;
  taxAmount: number;
  totalAmount: number;
  estimatedCost?: number;
  paymentMethod: PaymentMethod;
  amountReceived: number;
  changeGiven: number;
  status: TransactionStatus;
  isOfflineSynced: boolean;
  hasStockConflict: boolean;
  notes?: string | null;
  refundReason?: string | null;
  refundedAt?: string | null;
  createdAt: string;
  items: TransactionItem[];
}

export interface CartItem {
  product: Product;
  quantity: number;
  discountAmount: number;
}

export interface HeldSale {
  id: string;
  label: string;
  items: CartItem[];
  customerId: string | null;
  customerName: string | null;
  cartDiscountType: DiscountType;
  cartDiscountValue: number;
  createdAt: string;
}

export interface PendingOfflineTransaction {
  localTransactionId: string;
  idempotencyKey: string;
  receiptNumber: string;
  cashierId: string;
  cashierName: string;
  customerId: string | null;
  customerName: string | null;
  items: {
    productId: string;
    productName: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    taxPercent: number;
  }[];
  cartDiscountType: DiscountType;
  cartDiscountValue: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  amountReceived: number;
  changeGiven: number;
  notes?: string;
  syncStatus: 'PENDING' | 'FAILED' | 'SYNCED';
  retryCount: number;
  lastError?: string;
  createdAt: string;
}

export interface SyncConflictRecord {
  id: string;
  transactionId?: string | null;
  localTransactionId: string;
  productId: string;
  product?: { id: string; name: string; sku: string; currentStock: number };
  transaction?: { id: string; receiptNumber: string; createdAt: string } | null;
  requestedQty: number;
  availableStockAtSync: number;
  resultingStock: number;
  status: 'PENDING_REVIEW' | 'RESOLVED_ACCEPT' | 'RESOLVED_RESTOCK' | 'DISMISSED';
  resolutionNotes?: string | null;
  createdAt: string;
}
