# Nexo7 Smart Retail POS — REST API Documentation

Base URL: `http://localhost:4000/api`  
Authentication: Bearer JWT (`Authorization: Bearer <token>`)

All responses use a consistent envelope:
```json
{
  "success": true,
  "data": { ... }
}
```
Errors return:
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human readable message"
  }
}
```

---

## 1. Health & Authentication

### `GET /api/health`
Public health check returning `{ service, demoMode, timestamp }`.

### `GET /api/auth/demo-accounts`
Public endpoint returning active employee names/codes/roles (never PIN hashes) and the Demo Login guide.

### `POST /api/auth/login`
Authenticates an employee using a 4-digit or 6-digit PIN verified against `bcrypt` `pinHash`.
- Body: `{ "employeeCode": "EMP001", "pin": "1234" }` (or `{ "role": "ADMIN", "pin": "1234" }`)
- Returns: `{ "token": "<jwt>", "user": { "id", "employeeCode", "name", "role" } }`

### `POST /api/auth/forgot-pin`
Resets an active `ADMIN` account PIN using the hashed recovery code.
- Body: `{ "employeeCode": "EMP001", "recoveryCode": "NEXO7-ADMIN-2026", "newPin": "4321" }`

### `GET /api/auth/me`
Requires Bearer JWT. Returns current authenticated employee profile.

---

## 2. Admin Dashboard

### `GET /api/dashboard`
**Role:** `ADMIN`
Query params: `?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD`
Returns:
- `summary`: `todaysSales`, `todaysProfit`, `totalTransactions`, `rangeSales`, `rangeProfit`, `totalProducts`, `totalCustomers`, `lowStockProducts`
- `charts`: `dailySales`, `weeklySales`, `monthlyRevenue`, `topSellingProducts`, `paymentMethodBreakdown`
- `lists`: `recentTransactions`, `lowStockAlerts`, `bestSellingProducts`, `recentInventoryActivity`

---

## 3. Categories & Products

### `GET /api/categories`
**Role:** Any authenticated employee.

### `POST /api/categories` | `PUT /api/categories/:id` | `DELETE /api/categories/:id`
**Role:** `ADMIN`, `MANAGER`

### `GET /api/products`
Query params: `?search=&categoryId=&lowStockOnly=true&includeInactive=true`

### `GET /api/products/:id`
Returns product details + last 20 inventory movements.

### `POST /api/products` | `PUT /api/products/:id` | `DELETE /api/products/:id`
**Role:** `ADMIN`, `MANAGER`
Deleting a product that has historical transactions archives it (`isActive: false`) to preserve financial integrity.

---

## 4. Inventory Control

### `GET /api/inventory/movements`
**Role:** `ADMIN`, `MANAGER` — Filterable by `?productId=&type=&limit=`.

### `GET /api/inventory/valuation`
**Role:** `ADMIN`, `MANAGER` — Returns cost valuation, retail valuation, potential profit, and per-SKU breakdown.

### `POST /api/inventory/adjust`
**Role:** `ADMIN`, `MANAGER`
Body: `{ "productId": "<uuid>", "type": "STOCK_IN | STOCK_OUT | ADJUSTMENT", "quantity": 10, "reason": "Restock", "authorizeNegativeStock": false }`
Prevents negative stock unless `StoreSettings.allowNegativeStock` is enabled or `ADMIN` explicitly sets `authorizeNegativeStock: true`.

---

## 5. POS Transactions & Refunds

### `GET /api/transactions`
- `CASHIER` sees only own transactions (`cashierId == req.user.sub`).
- `ADMIN` & `MANAGER` see all store transactions.
Query params: `?search=&startDate=&endDate=&paymentMethod=&status=`

### `GET /api/transactions/:id`
Returns full receipt details and line items.

### `POST /api/transactions`
**Authoritative server-side billing & stock deduction.**
Never trusts client-side subtotal, discount, tax, or total calculations.
Body:
```json
{
  "items": [{ "productId": "<uuid>", "quantity": 2, "discountAmount": 0 }],
  "customerId": "<uuid or null>",
  "cartDiscountType": "NONE | FIXED | PERCENT",
  "cartDiscountValue": 0,
  "paymentMethod": "CASH | CARD_SIMULATED | UPI_SIMULATED | CUSTOMER_CREDIT",
  "amountReceived": 100,
  "idempotencyKey": "<uuid>"
}
```
- Returns `201` on new sale, or `200` with `duplicate: true` if `idempotencyKey` was already processed.
- `CARD_SIMULATED` and `UPI_SIMULATED` are clearly marked as demo simulations.

### `POST /api/transactions/:id/refund`
Body: `{ "reason": "Damaged item", "action": "REFUND | CANCEL", "authorizerPin": "1234" }`
- `ADMIN` / `MANAGER` can refund directly.
- `CASHIER` must provide a valid `authorizerPin` belonging to an active `ADMIN` or `MANAGER`.
- Restores stock quantities, logs `InventoryMovement` (`REFUND`), updates customer credit/totals, and writes an `AuditLog`.

---

## 6. Offline Synchronization & Conflicts

### `POST /api/sync/transactions`
Batch synchronizes queued IndexedDB offline transactions.
- Body: `{ "transactions": [ { "localTransactionId", "idempotencyKey", "receiptNumber", "items", ... } ] }`
- Uses `idempotencyKey` to skip duplicates (`DUPLICATE_SKIPPED`).
- Detects multi-device offline stock conflicts (`availableStock < requestedQty`) and creates a `SyncConflict` (`PENDING_REVIEW`) + `SYNC_CONFLICT` movement + `AuditLog` instead of silently overwriting stock.

### `GET /api/sync/conflicts`
**Role:** `ADMIN`, `MANAGER` — Lists offline stock conflicts.

### `POST /api/sync/conflicts/:id/resolve`
**Role:** `ADMIN`
Body: `{ "status": "RESOLVED_ACCEPT | RESOLVED_RESTOCK | DISMISSED", "restockQuantity": 10, "notes": "..." }`

---

## 7. Customers & Suppliers

### `GET /api/customers` | `GET /api/customers/:id` | `POST /api/customers`
Available to all authenticated roles (`CASHIER` cannot assign non-zero credit limits).

### `PUT /api/customers/:id`
**Role:** `ADMIN`, `MANAGER`

### `POST /api/customers/:id/payments`
Records a customer credit repayment and reduces `outstandingBalance`.

### `GET /api/suppliers` | `GET /api/suppliers/:id` | `POST /api/suppliers` | `PUT /api/suppliers/:id`
**Role:** `ADMIN`, `MANAGER`

### `POST /api/suppliers/:id/purchases`
**Role:** `ADMIN`, `MANAGER` — Records stock purchase order, increases product `currentStock`, updates `Supplier.outstandingBalance`, and logs `STOCK_IN` movements.

### `POST /api/suppliers/:id/payments`
**Role:** `ADMIN`, `MANAGER` — Records payment against supplier balance.

---

## 8. Reports & Settings

### `GET /api/reports`
**Role:** `ADMIN`, `MANAGER`
Query params: `?type=<report_type>&startDate=&endDate=&search=&format=json|csv`
Supported types: `daily_sales`, `weekly_sales`, `monthly_sales`, `product_performance`, `category_performance`, `cashier_performance`, `payment_methods`, `inventory_valuation`, `low_stock`, `customer_credit`.

### `GET /api/settings/public`
Returns public store settings, currency (`ZAR`), tax rate, receipt text, and language (`en`/`zu`/`st`).

### `GET /api/settings` | `PUT /api/settings` | `POST /api/settings/employees` | `PUT /api/settings/employees/:id` | `POST /api/settings/demo-reset`
**Role:** `ADMIN` only.
