# MedCore HMS — REST API Documentation

Base URL: `http://localhost:5000/api`  
Authentication: `Authorization: Bearer <jwt_token>`

## 1. Authentication (`/api/auth`)
- `POST /auth/login` — Authenticate with `{ email, password }`; returns JWT token and user permissions.
- `POST /auth/logout` — Revokes active session token by incrementing `token_version`.
- `GET /auth/me` — Returns current authenticated user profile & role permissions.
- `POST /auth/change-password` — Updates password & revokes old tokens.
- `GET /auth/demo-roles` — Lists seeded demo role emails.

## 2. Dashboard (`/api/dashboard`)
- `GET /dashboard` — Returns KPIs (patients, doctors, staff, appointments, beds, today/monthly revenue, pending bills, emergency cases), Recharts datasets, recent audit activities, and notifications.

## 3. Patients (`/api/patients`)
- `GET /patients` — Paginated, searchable, filterable (`status`, `gender`, `bloodGroup`) patient list.
- `GET /patients/:id` — Complete patient profile with appointments, OPD visits, IPD admissions, prescriptions, lab orders, invoices, and documents.
- `POST /patients` — Register patient (`PAT-YYYY-XXXX` generated automatically; National ID & Insurance Policy encrypted with AES-256-GCM).
- `PUT /patients/:id` — Update patient demographics & medical history.
- `PATCH /patients/:id/archive` — Archive or restore patient record.
- `DELETE /patients/:id` — Permanently delete patient record.
- `POST /patients/:id/documents` — Upload patient document (`multipart/form-data`, field `file`).
- `GET /patients/:id/documents/:docId/download` — Download uploaded patient document.

## 4. Doctors (`/api/doctors`)
- `GET /doctors` — List doctors with department, fees, availability, and weekly schedules.
- `GET /doctors/:id/performance` — Doctor workload & consultation revenue report.
- `POST /doctors` — Create doctor user + profile + default Mon–Fri schedules.
- `PUT /doctors/:id` — Update doctor details & availability status.
- `PUT /doctors/:id/schedules` — Replace doctor's weekly schedules.
- `DELETE /doctors/:id` — Deactivate doctor account.

## 5. Appointments (`/api/appointments`)
- `GET /appointments` — Filter by `doctorId`, `patientId`, `date`, `status`, `search`.
- `GET /appointments/slots?doctorId=&date=` — Computes available & booked time slots.
- `POST /appointments` — Books appointment with transactional overlap check (prevents double-booking with HTTP `409`).
- `PATCH /appointments/:id/reschedule` — Reschedule with conflict detection.
- `PATCH /appointments/:id/status` — Update status (`Scheduled`, `Confirmed`, `In Progress`, `Completed`, `Cancelled`, `No Show`).
- `POST /appointments/:id/remind` — Dispatches appointment reminder notification.

## 6. OPD Management (`/api/opd`)
- `GET /opd` — Outpatient queue and visit history.
- `POST /opd` — Register OPD visit with daily auto-incremented token number.
- `PUT /opd/:id/consultation` — Save diagnosis, clinical notes, follow-up date, and auto-create pharmacy prescription.
- `POST /opd/:id/bill` — Generate OPD consultation invoice.

## 7. IPD / Inpatient (`/api/ipd`)
- `GET /ipd` — List inpatient admissions.
- `GET /ipd/:id` — Full admission chart with progress notes and bed allocation history.
- `POST /ipd` — Admit patient & mark selected bed as `Occupied`.
- `POST /ipd/:id/notes` — Add daily progress, treatment, or nursing note.
- `POST /ipd/:id/transfer` — Transfer patient to another available bed (marks previous bed `Cleaning`).
- `POST /ipd/:id/discharge` — Discharge patient, release bed to `Cleaning`, save discharge summary, and optionally generate itemized IPD invoice.

## 8. Beds & Wards (`/api/beds`)
- `GET /beds/hierarchy` — Buildings, floors, wards, rooms, beds, and occupancy summary.
- `GET /beds/allocations` — Historical bed allocation log.
- `POST /beds/buildings`, `/beds/floors`, `/beds/wards`, `/beds/rooms`, `/beds/beds` — Create hospital infrastructure.
- `PATCH /beds/beds/:id/status` — Update bed status (`Available`, `Occupied`, `Cleaning`, `Maintenance`, `Reserved`).

## 9. Emergency (`/api/emergency`)
- `GET /emergency` — Triage-sorted emergency cases.
- `POST /emergency` — Register registered or walk-in emergency patient with triage level (1–5) & doctor/bed assignment.
- `PUT /emergency/:id` — Update triage, treatment record, and disposition.

## 10. Pharmacy (`/api/pharmacy`)
- `GET /pharmacy/medicines` — Inventory with `low_stock`, `expired`, `expiring_soon` filters.
- `POST /pharmacy/medicines`, `PUT /pharmacy/medicines/:id` — Manage medicines.
- `GET /pharmacy/prescriptions` — View doctor prescriptions.
- `POST /pharmacy/prescriptions/:id/dispense` — Dispense prescription, decrement stock, create invoice, payment & finance income entry.
- `GET /pharmacy/sales`, `POST /pharmacy/sales` — POS medicine sales.
- `GET /pharmacy/purchase-orders`, `POST /pharmacy/purchase-orders`, `POST /pharmacy/purchase-orders/:id/receive` — Purchase order lifecycle updating medicine stock.

## 11. Laboratory (`/api/laboratory`)
- `GET /laboratory/catalog`, `POST /laboratory/tests` — Lab test categories & catalog.
- `GET /laboratory/orders`, `POST /laboratory/orders` — Book lab tests.
- `PATCH /laboratory/orders/:id/sample` — Record sample collection & sample ID.
- `POST /laboratory/orders/:id/result` — Submit result values, abnormal flag, and optional file upload (`reportFile`).
- `PATCH /laboratory/orders/:id/review` — Doctor review sign-off.
- `POST /laboratory/orders/:id/bill` — Generate lab invoice.
- `GET /laboratory/orders/:id/print` — Download/view PDF lab diagnostic report.

## 12. Billing & Finance (`/api/billing`, `/api/finance`)
- `GET /billing/invoices`, `POST /billing/invoices` — Manage itemized invoices with discount & tax.
- `POST /billing/invoices/:id/payments` — Record full or partial payment (`Cash`, `Card`, `Bank Transfer`, `Insurance`).
- `POST /billing/invoices/:id/refund` — Process refund & record expense entry.
- `GET /billing/invoices/:id/pdf` — Generate PDF invoice.
- `GET /billing/payments` — Payment & refund ledger.
- `GET /finance/summary`, `GET /finance/transactions`, `POST /finance/transactions` — P&L summary & income/expense ledger.

## 13. Staff & HR (`/api/hr`)
- `GET /hr/staff`, `POST /hr/staff`, `PUT /hr/staff/:id` — Staff directory (encrypted bank account).
- `GET /hr/attendance`, `POST /hr/attendance` — Daily attendance tracking.
- `GET /hr/shifts`, `POST /hr/shifts` — Shift schedules.
- `GET /hr/leaves`, `POST /hr/leaves`, `PATCH /hr/leaves/:id/decision` — Leave workflow.
- `GET /hr/payroll`, `POST /hr/payroll`, `POST /hr/payroll/:id/pay` — Payroll calculation & disbursement.

## 14. Inventory (`/api/inventory`)
- `GET /inventory/items`, `POST /inventory/items`, `PUT /inventory/items/:id` — Medical supplies & equipment.
- `POST /inventory/items/:id/adjust` — Stock adjustments with audit trail & low-stock alerts.
- `POST /inventory/suppliers`, `GET /inventory/purchase-orders`, `POST /inventory/purchase-orders`, `POST /inventory/purchase-orders/:id/receive`.

## 15. Departments, Reports, Notifications & Settings
- `GET/POST/PUT/DELETE /api/departments`
- `GET /api/reports/:type?format=json|csv|xlsx|pdf&from=&to=` (`patient`, `doctor`, `appointment`, `opd`, `ipd`, `pharmacy`, `laboratory`, `income`, `expense`, `staff`, `inventory`)
- `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`, `POST /api/notifications/scan-alerts`
- `GET/PUT /api/settings/hospital`, `POST /api/settings/hospital/logo`
- `GET/POST/PATCH /api/settings/users`, `PUT /api/settings/roles/:id/permissions`
- `GET /api/settings/audit-logs`, `GET /api/settings/backup`, `POST /api/settings/restore`
