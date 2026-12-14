import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const testDbPath = path.resolve(process.cwd(), 'data/hms-e2e-test.sqlite');
if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
process.env.DB_CLIENT = 'sqlite';
process.env.DB_SQLITE_PATH = testDbPath;
process.env.NODE_ENV = 'test';

const { default: app } = await import('../src/app.js');
const { default: db, initDb, closeDb } = await import('../src/db/index.js');
const { runMigrations } = await import('../src/db/migrate.js');
const { seedDatabase } = await import('../src/db/seed.js');

let server;
let baseUrl;

async function req(method, urlPath, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, headers: res.headers };
}

test.before(async () => {
  await initDb();
  await runMigrations();
  await seedDatabase({ force: true });
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await closeDb();
  if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
});

test('Full HMS E2E Workflow across all modules & RBAC', async () => {
  // 1. Auth & RBAC
  const adminLogin = await req('POST', '/api/auth/login', {
    body: { email: 'superadmin@medcore.com', password: 'Admin@123' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;
  assert.ok(adminToken);

  const patientLogin = await req('POST', '/api/auth/login', {
    body: { email: 'patient@medcore.com', password: 'Admin@123' },
  });
  assert.equal(patientLogin.status, 200);
  const patientToken = patientLogin.data.token;

  // Patient must be blocked from Finance & Settings
  const forbiddenFin = await req('GET', '/api/finance/summary', { token: patientToken });
  assert.equal(forbiddenFin.status, 403);
  const forbiddenSettings = await req('GET', '/api/settings/users', { token: patientToken });
  assert.equal(forbiddenSettings.status, 403);

  // 2. Dashboard KPIs
  const dash = await req('GET', '/api/dashboard', { token: adminToken });
  assert.equal(dash.status, 200);
  assert.ok(dash.data.kpis.totalPatients >= 5);
  assert.ok(dash.data.kpis.totalDoctors >= 4);

  // 3. Patient CRUD & Archive
  const createPat = await req('POST', '/api/patients', {
    token: adminToken,
    body: {
      firstName: 'Liam',
      lastName: 'OConnor',
      dateOfBirth: '1990-04-12',
      gender: 'Male',
      bloodGroup: 'A-',
      phone: '+1-555-9911',
      email: 'liam.oconnor@example.com',
      allergies: 'Dust',
    },
  });
  assert.equal(createPat.status, 201);
  const patId = createPat.data.patient.id;
  assert.match(createPat.data.patient.patient_code, /^PAT-\d{4}-\d{4}$/);

  const patProfile = await req('GET', `/api/patients/${patId}`, { token: adminToken });
  assert.equal(patProfile.status, 200);
  assert.equal(patProfile.data.patient.first_name, 'Liam');

  // 4. Appointments & Double-Booking Prevention
  const aptDate = '2027-01-15';
  const apt1 = await req('POST', '/api/appointments', {
    token: adminToken,
    body: {
      patientId: patId,
      doctorId: 1,
      appointmentDate: aptDate,
      startTime: '10:00',
      type: 'OPD',
      reason: 'Chest checkup',
    },
  });
  assert.equal(apt1.status, 201);

  const doubleBook = await req('POST', '/api/appointments', {
    token: adminToken,
    body: {
      patientId: 1,
      doctorId: 1,
      appointmentDate: aptDate,
      startTime: '10:00',
      type: 'OPD',
    },
  });
  assert.equal(doubleBook.status, 409);

  // 5. OPD Registration, Consultation with Prescription & Billing
  const opdReg = await req('POST', '/api/opd', {
    token: adminToken,
    body: {
      patientId: patId,
      doctorId: 1,
      appointmentId: apt1.data.appointment.id,
      chiefComplaint: 'Palpitations',
      vitals: { bp: '130/84', hr: 82 },
    },
  });
  assert.equal(opdReg.status, 201);
  const visitId = opdReg.data.visit.id;

  const opdConsult = await req('PUT', `/api/opd/${visitId}/consultation`, {
    token: adminToken,
    body: {
      diagnosis: 'Benign Sinus Tachycardia',
      clinicalNotes: 'Hydration & cardiology follow-up',
      status: 'Completed',
      prescriptionItems: [
        { medicineId: 1, dosage: '10mg', frequency: 'OD', durationDays: 10, quantity: 10 },
      ],
    },
  });
  assert.equal(opdConsult.status, 200);
  assert.ok(opdConsult.data.prescriptionCode);

  const opdBill = await req('POST', `/api/opd/${visitId}/bill`, { token: adminToken });
  assert.equal(opdBill.status, 201);

  // 6. IPD Admission, Progress Note, Transfer & Discharge
  const bedsRes = await req('GET', '/api/beds/hierarchy', { token: adminToken });
  assert.equal(bedsRes.status, 200);
  const availBeds = bedsRes.data.beds.filter((b) => b.status === 'Available');
  assert.ok(availBeds.length >= 2);

  const admitRes = await req('POST', '/api/ipd', {
    token: adminToken,
    body: {
      patientId: patId,
      doctorId: 1,
      wardId: availBeds[0].ward_id,
      bedId: availBeds[0].id,
      admissionType: 'Planned',
      admissionReason: 'Telemetry monitoring',
      initialDiagnosis: 'Observation',
    },
  });
  assert.equal(admitRes.status, 201);
  const admId = admitRes.data.admission.id;

  const transferRes = await req('POST', `/api/ipd/${admId}/transfer`, {
    token: adminToken,
    body: { newWardId: availBeds[1].ward_id, newBedId: availBeds[1].id, reason: 'Step-down unit' },
  });
  assert.equal(transferRes.status, 200);

  const dischargeRes = await req('POST', `/api/ipd/${admId}/discharge`, {
    token: adminToken,
    body: {
      finalDiagnosis: 'Resolved',
      dischargeSummary: 'Stable on discharge',
      generateBill: true,
      treatmentCharges: 150,
    },
  });
  assert.equal(dischargeRes.status, 200);
  assert.ok(dischargeRes.data.invoiceId);

  // 7. Pharmacy Dispense & PO Receive
  const rxList = await req('GET', '/api/pharmacy/prescriptions', { token: adminToken });
  const pendingRx = rxList.data.prescriptions.find((r) => r.status === 'Pending');
  assert.ok(pendingRx);
  const dispRes = await req('POST', `/api/pharmacy/prescriptions/${pendingRx.id}/dispense`, {
    token: adminToken,
    body: { paymentMethod: 'Card' },
  });
  assert.equal(dispRes.status, 200);

  const poList = await req('GET', '/api/pharmacy/purchase-orders', { token: adminToken });
  const openPo = poList.data.orders.find((o) => o.status === 'Ordered');
  if (openPo) {
    const recPo = await req('POST', `/api/pharmacy/purchase-orders/${openPo.id}/receive`, { token: adminToken });
    assert.equal(recPo.status, 200);
  }

  // 8. Laboratory Workflow + PDF Report
  const labOrd = await req('POST', '/api/laboratory/orders', {
    token: adminToken,
    body: { patientId: patId, doctorId: 1, labTestId: 1 },
  });
  assert.equal(labOrd.status, 201);
  const loId = labOrd.data.order.id;

  assert.equal((await req('PATCH', `/api/laboratory/orders/${loId}/sample`, { token: adminToken, body: {} })).status, 200);
  assert.equal(
    (
      await req('POST', `/api/laboratory/orders/${loId}/result`, {
        token: adminToken,
        body: { resultValue: '7.2 x10^9/L', resultNotes: 'Normal WBC', isAbnormal: false },
      })
    ).status,
    200
  );
  assert.equal((await req('PATCH', `/api/laboratory/orders/${loId}/review`, { token: adminToken, body: { reviewNotes: 'Normal' } })).status, 200);
  const labPdf = await req('GET', `/api/laboratory/orders/${loId}/print`, { token: adminToken });
  assert.equal(labPdf.status, 200);
  assert.ok(labPdf.headers.get('content-type').includes('application/pdf'));

  // 9. Billing Partial Payment, Refund & Invoice PDF
  const invPdf = await req('GET', `/api/billing/invoices/${dischargeRes.data.invoiceId}/pdf`, { token: adminToken });
  assert.equal(invPdf.status, 200);
  assert.ok(invPdf.headers.get('content-type').includes('application/pdf'));

  const payRes = await req('POST', `/api/billing/invoices/${dischargeRes.data.invoiceId}/payments`, {
    token: adminToken,
    body: { amount: 100, paymentMethod: 'Cash' },
  });
  assert.equal(payRes.status, 200);
  assert.equal(payRes.data.invoice.status, 'Partially Paid');

  const refRes = await req('POST', `/api/billing/invoices/${dischargeRes.data.invoiceId}/refund`, {
    token: adminToken,
    body: { amount: 50, paymentMethod: 'Cash', notes: 'Overcharge correction' },
  });
  assert.equal(refRes.status, 200);

  // 10. Finance, HR, Inventory, Reports (JSON/CSV/XLSX/PDF), Settings Backup
  assert.equal((await req('GET', '/api/finance/summary', { token: adminToken })).status, 200);
  assert.equal((await req('GET', '/api/hr/staff', { token: adminToken })).status, 200);
  assert.equal((await req('GET', '/api/inventory/items', { token: adminToken })).status, 200);

  const repJson = await req('GET', '/api/reports/patient?format=json', { token: adminToken });
  assert.equal(repJson.status, 200);
  const repCsv = await req('GET', '/api/reports/income?format=csv', { token: adminToken });
  assert.equal(repCsv.status, 200);
  const repXlsx = await req('GET', '/api/reports/pharmacy?format=xlsx', { token: adminToken });
  assert.equal(repXlsx.status, 200);
  const repPdf = await req('GET', '/api/reports/doctor?format=pdf', { token: adminToken });
  assert.equal(repPdf.status, 200);

  const backup = await req('GET', '/api/settings/backup', { token: adminToken });
  assert.equal(backup.status, 200);

  // 11. Logout revokes token
  const logout = await req('POST', '/api/auth/logout', { token: adminToken });
  assert.equal(logout.status, 200);
  const afterLogout = await req('GET', '/api/auth/me', { token: adminToken });
  assert.equal(afterLogout.status, 401);
});
