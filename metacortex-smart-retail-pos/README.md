# Nexo7 Smart Retail POS

A complete, portfolio-grade, **offline-first Retail Point of Sale (POS)** web application built for international client demonstrations, featuring realistic South African retail demo data (**SMART RETAIL DEMO STORE**, currency **ZAR**).

## Key Capabilities

- **Role-Based Access Control (RBAC) & PIN Auth**: 4-digit and 6-digit employee PIN authentication (`bcryptjs` hashed), Admin/Manager/Cashier role enforcement, authorized Admin Forgot-PIN recovery, and full security audit logging.
- **Executive Admin Dashboard**: Today's Sales, Est. Profit, Transactions, Customers, Low-Stock Alerts, Daily/Weekly/Monthly charts, Top Products, Payment Breakdown, and date-range filtering.
- **Touch & Keyboard-Optimized POS Billing**: Fast search (`F2`), barcode/SKU scanner input, category filters, item-level & cart-level discounts, automatic VAT calculation, hold/resume sales (`F8`), checkout (`F4`), simulated Card/UPI + Cash + Customer Credit payments, and **80mm thermal printable receipts**.
- **Offline-First PWA (Dexie.js + IndexedDB + Service Worker)**: Caches assets, products, categories, and customers locally; processes sales offline with unique local IDs & idempotency keys; automatically syncs when connectivity returns; and flags multi-device stock conflicts for Admin review instead of silently overwriting stock.
- **Inventory, Customers & Suppliers**: Stock-in/out/adjustments, movement history, inventory valuation, customer credit limits & repayments, supplier purchase orders & payable ledgers.
- **Reports & Localization**: 10 analytical reports with CSV export and printing, plus localization support for **English (`en`)**, **isiZulu (`zu`)**, and **Sesotho (`st`)**.

---

## Demo Login Credentials (`DEMO MODE`)

| Role | Employee Code | Name | PIN | Recovery Code |
|---|---|---|---|---|
| **ADMIN** | `EMP001` | Thabo Mokoena | `1234` (4-digit) | `NEXO7-ADMIN-2026` |
| **MANAGER** | `EMP002` | Nomsa Dlamini | `5678` (4-digit) | — |
| **CASHIER** | `EMP003` | Sipho Ndlovu | `123456` (6-digit) | — |

> **Demo Disclaimer:** Card and UPI payment methods are clearly labeled **Simulated** for portfolio demonstration. No real payment gateway is charged.

---

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router, Zustand, Lucide React, Dexie.js (IndexedDB), `vite-plugin-pwa`
- **Backend:** Node.js, Express.js, TypeScript, Zod validation, `bcryptjs`, `jsonwebtoken`, Helmet
- **Database:** PostgreSQL + Prisma ORM

---

## Installation & Local Development Instructions

### Prerequisites
- Node.js 20+ (tested on Node v24.12.0)
- PostgreSQL 15+ running locally

### 1. Clone / Navigate to Project
```bash
cd metacortex-smart-retail-pos
```

### 2. Configure Backend
```bash
cd backend
cp .env.example .env
# Edit backend/.env and set DATABASE_URL to your PostgreSQL instance
npm install
npx prisma generate
npx prisma db push
npm run prisma:seed
```

### 3. Configure Frontend
```bash
cd ../frontend
cp .env.example .env
npm install
```

### 4. Run Both Services Locally
Terminal 1 (Backend API on port `4000`):
```bash
cd backend
npm run dev
```

Terminal 2 (Frontend Vite dev server on port `5173`):
```bash
cd frontend
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## Running Automated Backend Tests

```bash
cd backend
npm test
```
Covers authentication, PIN hashing & Admin PIN recovery, RBAC, dashboard analytics, inventory & negative-stock protection, server-side checkout & idempotency, authorized refunds, customer/supplier ledgers, offline sync conflict detection/resolution, reports/CSV export, and demo data reset.

---

## Production Deployment Instructions

### Option A: Vercel Live Portfolio Demo (Zero Database / Instant Deploy)
You can upload or connect the `metacortex-smart-retail-pos` folder directly to **Vercel**:
1. Root [vercel.json](vercel.json) automatically builds `frontend/` and configures SPA rewrites.
2. When `VERCEL=1` is detected during build (or `VITE_STANDALONE_DEMO=true` is set), the app automatically boots in **Standalone Browser Demo Mode**, seeding **SMART RETAIL DEMO STORE** (30 products, 10 customers, 5 suppliers, 3 employees, 50 transactions) into **IndexedDB (Dexie.js)** in each visitor's browser.
3. Run via Vercel CLI or connect GitHub to Vercel:
   ```bash
   cd metacortex-smart-retail-pos
   npx vercel --prod
   ```
   Open the generated `https://*.vercel.app` URL directly — login, dashboard, POS billing, offline mode, reports, CSV export, and 80mm receipts all work immediately with no external PostgreSQL server.

### Option B: Docker Compose (Full-Stack PostgreSQL + Express + Nginx)
1. Update `JWT_SECRET` and database password in `docker-compose.yml` or shell environment.
2. Build and start PostgreSQL, Backend API, and Nginx PWA Frontend:
   ```bash
   docker compose up -d --build
   ```
3. Seed the demo data into the running backend container:
   ```bash
   docker compose exec backend npx tsx prisma/seed.ts
   ```
4. Access the application at **http://localhost:8080**.

### Option B: Manual Server Deployment
1. **Backend:**
   ```bash
   cd backend
   npm ci
   npx prisma generate
   npx prisma db push
   npm run prisma:seed
   npm run build
   NODE_ENV=production node dist/index.js
   ```
2. **Frontend:**
   ```bash
   cd frontend
   npm ci
   VITE_API_URL="https://your-api-domain.com/api" npm run build
   # Serve frontend/dist via Nginx, Caddy, Vercel, or Cloudflare Pages (HTTPS required for PWA Service Worker in production)
   ```
