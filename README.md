# MedCore Hospital Management System (HMS)

A complete, full-stack Hospital Management System built with **React.js + Tailwind CSS + Recharts + Lucide React** on the frontend and **Node.js + Express.js + JWT + RBAC** on the backend, supporting **PostgreSQL**, **MySQL 8+**, and zero-config **SQLite** for instant local execution.

---

## Architecture Overview

- `backend/` — Modular Express.js REST API, JWT authentication, 10-role RBAC middleware, Zod input validation, AES-256-GCM field encryption, `pdfkit` PDF invoices & lab reports, `exceljs` `.xlsx` exports, CSV exports, `multer` file uploads, and database migrations/seeds.
- `frontend/` — React 18 + Vite + Tailwind CSS medical-themed dashboard with light/dark mode, Recharts analytics, role-filtered navigation, sortable/searchable/paginated tables, and interactive modals across all 18 clinical & operational modules.
- `database/` — Production DDL schemas for PostgreSQL (`database/postgresql/schema.sql`) and MySQL (`database/mysql/schema.sql`).
- `docs/API.md` — Full REST API endpoint reference.

---

## Quick Start (Local Development)

### 1. Install Dependencies
```bash
cd backend && npm install
cd ../frontend && npm install
```

### 2. Configure Environment
Copy `backend/.env.example` to `backend/.env`:
- **Zero-config local mode (default):** `DB_CLIENT=sqlite` (uses Node.js built-in SQLite at `backend/data/hms.sqlite`).
- **MySQL 8+ mode:** Set `DB_CLIENT=mysql2`, `DB_HOST`, `DB_PORT=3306`, `DB_NAME=hms_db`, `DB_USER`, `DB_PASSWORD` and create database `CREATE DATABASE hms_db;`.
- **PostgreSQL 14+ mode:** Set `DB_CLIENT=pg`, `DB_HOST`, `DB_PORT=5432`, `DB_NAME=hms_db`, `DB_USER`, `DB_PASSWORD` and create database `CREATE DATABASE hms_db;`.

### 3. Initialize Database Schema & Seed Demo Data
```bash
cd backend
npm run setup
```

### 4. Run Backend & Frontend
Terminal 1 (Backend API on port `5000`):
```bash
cd backend
npm run dev
```

Terminal 2 (Frontend Vite Dev Server on port `5173`):
```bash
cd frontend
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## Demo Login Credentials

All seeded demo accounts use password: **`Admin@123`** (and are also available via the one-click role switcher on the Login screen):

| Role | Email | Password |
| :--- | :--- | :--- |
| Super Admin | `superadmin@medcore.com` | `Admin@123` |
| Hospital Admin | `admin@medcore.com` | `Admin@123` |
| Doctor | `doctor@medcore.com` | `Admin@123` |
| Nurse | `nurse@medcore.com` | `Admin@123` |
| Receptionist | `receptionist@medcore.com` | `Admin@123` |
| Pharmacist | `pharmacist@medcore.com` | `Admin@123` |
| Laboratory Technician | `lab@medcore.com` | `Admin@123` |
| Accountant | `accountant@medcore.com` | `Admin@123` |
| HR Manager | `hr@medcore.com` | `Admin@123` |
| Patient | `patient@medcore.com` | `Admin@123` |

---

## Running Automated Tests

```bash
cd backend
npm test
```
The E2E suite tests JWT authentication, RBAC access denial, patient registration, double-booking prevention (`409`), OPD token/consultation/prescription/billing, IPD admission/transfer/discharge, pharmacy dispensing & PO receiving, laboratory sample/result/review/PDF, billing partial payments & refunds, finance P&L, HR, inventory, CSV/XLSX/PDF report exports, database backup, and logout token revocation.

---

## Production Deployment

1. Build the frontend production bundle:
   ```bash
   cd frontend && npm run build
   ```
2. Set strong `JWT_SECRET`, `ENCRYPTION_KEY`, and `DB_CLIENT=pg` (or `mysql2`) in `backend/.env`.
3. Run `npm --prefix backend run setup` once to migrate and seed initial roles/departments/settings.
4. Start the Express server (`npm --prefix backend start`), which serves both `/api/*` and the built `frontend/dist` bundle.
5. Or deploy via Docker Compose (`docker-compose.yml`).
