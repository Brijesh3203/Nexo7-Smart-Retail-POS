# Nexo7 Smart Retail POS — Testing Checklist

## 1. Authentication & Security
- [x] Demo accounts load on login screen without exposing `pinHash`.
- [x] Admin (`EMP001`, 4-digit PIN `1234`), Manager (`EMP002`, 4-digit PIN `5678`), and Cashier (`EMP003`, 6-digit PIN `123456`) sign in successfully.
- [x] Invalid PINs are rejected with `401` and logged to `AuditLog`.
- [x] Admin Forgot PIN flow validates recovery code (`NEXO7-ADMIN-2026`), rejects Cashier accounts (`403`), and updates hashed PIN.
- [x] RBAC blocks Cashier from `/api/dashboard`, `/api/suppliers`, `/api/reports`, `/api/settings`, and `/api/inventory/adjust`.

## 2. Admin Dashboard
- [x] Displays Today's Sales, Today's Est. Profit, Total Transactions, Total Products, Total Customers, and Low-Stock Alerts.
- [x] Date-range filter updates charts and metrics.
- [x] Daily, Weekly, Monthly, Top-Selling Products, and Payment Method Breakdown charts render cleanly.

## 3. POS Billing & 80mm Receipts
- [x] Search products by name/SKU (`F2` shortcut focuses search).
- [x] Barcode / SKU input adds matching item on Enter.
- [x] Category filter pills filter product cards.
- [x] Quantity controls, item-level discount, and cart-level discount (Fixed / Percent) update totals.
- [x] Hold Sale (`F8`) saves cart to IndexedDB; Resume restores cart.
- [x] Checkout (`F4`) recalculates all totals on backend (ignores client tampering).
- [x] Payment methods: Cash (with change calculation), Card (Simulated), UPI (Simulated), Customer Credit (checks credit limit).
- [x] Printable 80mm thermal receipt renders store info, items, VAT, payment, change, and footer.

## 4. Inventory, Customers & Suppliers
- [x] Add/Edit/Delete products (archives if historical transactions exist).
- [x] Stock-In / Stock-Out / Adjustments prevent negative stock unless authorized.
- [x] Inventory valuation computes total cost value, retail value, and margin.
- [x] Customer credit payments reduce `outstandingBalance`.
- [x] Supplier purchases add stock + `STOCK_IN` movement and update payable balance.

## 5. Offline-First PWA & Sync Engine
- [x] Service Worker (`sw.js`) and Web App Manifest generated in Vite production build.
- [x] Products, categories, and customers cached in IndexedDB via Dexie.js.
- [x] Sales completed while offline queue in `pendingTransactions` with unique `localTransactionId` and `idempotencyKey`.
- [x] Duplicate `idempotencyKey` retries return `DUPLICATE_SKIPPED` without double-deducting stock.
- [x] Offline stock shortages flag `SyncConflict` (`PENDING_REVIEW`) for Admin review without silently overwriting stock.

## 6. Reports, Settings & Localization
- [x] All 10 report types load with date/search filters and export valid CSV files.
- [x] Language switcher toggles UI copy between English (`en`), isiZulu (`zu`), and Sesotho (`st`).
- [x] Settings allow updating store details, ZAR currency, VAT rate, receipt text, employee PINs, and Demo Data Reset.
