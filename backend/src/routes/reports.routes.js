import express from 'express';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { sendCsv, sendExcel, sendPdfTable } from '../utils/export.js';

const router = express.Router();

const REPORT_DEFS = {
  patient: {
    title: 'Patient Registration & Demographics Report',
    columns: [
      { header: 'Patient ID', key: 'patient_code', width: 16 },
      { header: 'Full Name', key: 'full_name', width: 24 },
      { header: 'Gender', key: 'gender', width: 10 },
      { header: 'DOB', key: 'date_of_birth', width: 14 },
      { header: 'Blood', key: 'blood_group', width: 10 },
      { header: 'Phone', key: 'phone', width: 18 },
      { header: 'Status', key: 'status', width: 12 },
    ],
    query: async ({ from, to }) => {
      const cond = [];
      const params = [];
      if (from) { cond.push('created_at >= ?'); params.push(from); }
      if (to) { cond.push('created_at <= ?'); params.push(`${to} 23:59:59`); }
      const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
      return db.all(
        `SELECT patient_code, first_name || ' ' || last_name AS full_name, gender, date_of_birth,
                COALESCE(blood_group, '-') AS blood_group, phone, status
         FROM patients ${where} ORDER BY id DESC`,
        params
      );
    },
  },
  doctor: {
    title: 'Doctor Performance & Workload Report',
    columns: [
      { header: 'Code', key: 'doctor_code', width: 16 },
      { header: 'Doctor', key: 'full_name', width: 24 },
      { header: 'Department', key: 'department_name', width: 18 },
      { header: 'Specialization', key: 'specialization', width: 24 },
      { header: 'Fee', key: 'consultation_fee', width: 10 },
      { header: 'Appointments', key: 'total_appointments', width: 14 },
      { header: 'Completed OPD', key: 'completed_opd', width: 14 },
    ],
    query: async () =>
      db.all(
        `SELECT doc.doctor_code, u.full_name, d.name AS department_name, doc.specialization, doc.consultation_fee,
                (SELECT COUNT(*) FROM appointments a WHERE a.doctor_id = doc.id) AS total_appointments,
                (SELECT COUNT(*) FROM opd_visits v WHERE v.doctor_id = doc.id AND v.status = 'Completed') AS completed_opd
         FROM doctors doc
         JOIN users u ON u.id = doc.user_id
         JOIN departments d ON d.id = doc.department_id
         ORDER BY u.full_name ASC`
      ),
  },
  appointment: {
    title: 'Appointments Schedule & Status Report',
    columns: [
      { header: 'Code', key: 'appointment_code', width: 16 },
      { header: 'Date', key: 'appointment_date', width: 14 },
      { header: 'Time', key: 'start_time', width: 10 },
      { header: 'Patient', key: 'patient_name', width: 22 },
      { header: 'Doctor', key: 'doctor_name', width: 22 },
      { header: 'Department', key: 'department_name', width: 18 },
      { header: 'Status', key: 'status', width: 14 },
    ],
    query: async ({ from, to }) => {
      const cond = [];
      const params = [];
      if (from) { cond.push('a.appointment_date >= ?'); params.push(from); }
      if (to) { cond.push('a.appointment_date <= ?'); params.push(to); }
      const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
      return db.all(
        `SELECT a.appointment_code, a.appointment_date, a.start_time,
                p.first_name || ' ' || p.last_name AS patient_name,
                u.full_name AS doctor_name, d.name AS department_name, a.status
         FROM appointments a
         JOIN patients p ON p.id = a.patient_id
         JOIN doctors doc ON doc.id = a.doctor_id
         JOIN users u ON u.id = doc.user_id
         JOIN departments d ON d.id = a.department_id
         ${where} ORDER BY a.appointment_date DESC`,
        params
      );
    },
  },
  opd: {
    title: 'OPD Visits & Consultation Report',
    columns: [
      { header: 'Visit Code', key: 'visit_code', width: 16 },
      { header: 'Token', key: 'token_number', width: 10 },
      { header: 'Date', key: 'visit_date', width: 14 },
      { header: 'Patient', key: 'patient_name', width: 22 },
      { header: 'Doctor', key: 'doctor_name', width: 22 },
      { header: 'Diagnosis', key: 'diagnosis', width: 26 },
      { header: 'Fee', key: 'consultation_fee', width: 10 },
      { header: 'Status', key: 'status', width: 12 },
    ],
    query: async ({ from, to }) => {
      const cond = [];
      const params = [];
      if (from) { cond.push('v.visit_date >= ?'); params.push(from); }
      if (to) { cond.push('v.visit_date <= ?'); params.push(to); }
      const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
      return db.all(
        `SELECT v.visit_code, v.token_number, v.visit_date,
                p.first_name || ' ' || p.last_name AS patient_name,
                u.full_name AS doctor_name, COALESCE(v.diagnosis, '-') AS diagnosis, v.consultation_fee, v.status
         FROM opd_visits v
         JOIN patients p ON p.id = v.patient_id
         JOIN doctors doc ON doc.id = v.doctor_id
         JOIN users u ON u.id = doc.user_id
         ${where} ORDER BY v.visit_date DESC, v.token_number ASC`,
        params
      );
    },
  },
  ipd: {
    title: 'IPD Inpatient Admissions Report',
    columns: [
      { header: 'Admission ID', key: 'admission_code', width: 16 },
      { header: 'Patient', key: 'patient_name', width: 22 },
      { header: 'Doctor', key: 'doctor_name', width: 22 },
      { header: 'Ward', key: 'ward_name', width: 20 },
      { header: 'Bed', key: 'bed_number', width: 12 },
      { header: 'Admitted', key: 'admission_date', width: 20 },
      { header: 'Status', key: 'status', width: 14 },
    ],
    query: async () =>
      db.all(
        `SELECT adm.admission_code, p.first_name || ' ' || p.last_name AS patient_name,
                u.full_name AS doctor_name, w.name AS ward_name, b.bed_number, adm.admission_date, adm.status
         FROM ipd_admissions adm
         JOIN patients p ON p.id = adm.patient_id
         JOIN doctors doc ON doc.id = adm.doctor_id
         JOIN users u ON u.id = doc.user_id
         JOIN wards w ON w.id = adm.ward_id
         JOIN beds b ON b.id = adm.bed_id
         ORDER BY adm.id DESC`
      ),
  },
  pharmacy: {
    title: 'Pharmacy Inventory & Expiry Report',
    columns: [
      { header: 'SKU', key: 'sku', width: 12 },
      { header: 'Medicine', key: 'name', width: 24 },
      { header: 'Category', key: 'category_name', width: 18 },
      { header: 'Batch', key: 'batch_number', width: 15 },
      { header: 'Stock', key: 'stock_quantity', width: 10 },
      { header: 'Reorder', key: 'reorder_level', width: 10 },
      { header: 'Selling $', key: 'selling_price', width: 10 },
      { header: 'Expiry', key: 'expiry_date', width: 14 },
    ],
    query: async () =>
      db.all(
        `SELECT m.sku, m.name, mc.name AS category_name, m.batch_number, m.stock_quantity, m.reorder_level, m.selling_price, m.expiry_date
         FROM medicines m JOIN medicine_categories mc ON mc.id = m.category_id ORDER BY m.expiry_date ASC`
      ),
  },
  laboratory: {
    title: 'Laboratory Diagnostic Orders Report',
    columns: [
      { header: 'Order Code', key: 'order_code', width: 16 },
      { header: 'Patient', key: 'patient_name', width: 22 },
      { header: 'Test Name', key: 'test_name', width: 26 },
      { header: 'Sample ID', key: 'sample_id', width: 14 },
      { header: 'Result', key: 'result_value', width: 16 },
      { header: 'Abnormal', key: 'abnormal_flag', width: 10 },
      { header: 'Status', key: 'status', width: 16 },
    ],
    query: async () =>
      db.all(
        `SELECT lo.order_code, p.first_name || ' ' || p.last_name AS patient_name,
                lt.name AS test_name, COALESCE(lo.sample_id, '-') AS sample_id,
                COALESCE(lo.result_value, 'Pending') AS result_value,
                CASE WHEN lo.is_abnormal = 1 THEN 'Yes' ELSE 'No' END AS abnormal_flag, lo.status
         FROM lab_orders lo
         JOIN patients p ON p.id = lo.patient_id
         JOIN lab_tests lt ON lt.id = lo.lab_test_id
         ORDER BY lo.id DESC`
      ),
  },
  income: {
    title: 'Hospital Income Ledger Report',
    columns: [
      { header: 'Txn Code', key: 'transaction_code', width: 16 },
      { header: 'Date', key: 'transaction_date', width: 14 },
      { header: 'Category', key: 'category', width: 22 },
      { header: 'Description', key: 'description', width: 32 },
      { header: 'Method', key: 'payment_method', width: 16 },
      { header: 'Amount', key: 'amount', width: 12 },
    ],
    query: async ({ from, to }) => {
      const cond = ["type = 'Income'"];
      const params = [];
      if (from) { cond.push('transaction_date >= ?'); params.push(from); }
      if (to) { cond.push('transaction_date <= ?'); params.push(to); }
      return db.all(
        `SELECT transaction_code, transaction_date, category, description, payment_method, amount
         FROM financial_transactions WHERE ${cond.join(' AND ')} ORDER BY transaction_date DESC`,
        params
      );
    },
  },
  expense: {
    title: 'Hospital Expense Ledger Report',
    columns: [
      { header: 'Txn Code', key: 'transaction_code', width: 16 },
      { header: 'Date', key: 'transaction_date', width: 14 },
      { header: 'Category', key: 'category', width: 22 },
      { header: 'Description', key: 'description', width: 32 },
      { header: 'Method', key: 'payment_method', width: 16 },
      { header: 'Amount', key: 'amount', width: 12 },
    ],
    query: async ({ from, to }) => {
      const cond = ["type = 'Expense'"];
      const params = [];
      if (from) { cond.push('transaction_date >= ?'); params.push(from); }
      if (to) { cond.push('transaction_date <= ?'); params.push(to); }
      return db.all(
        `SELECT transaction_code, transaction_date, category, description, payment_method, amount
         FROM financial_transactions WHERE ${cond.join(' AND ')} ORDER BY transaction_date DESC`,
        params
      );
    },
  },
  staff: {
    title: 'Staff Directory & Payroll Summary Report',
    columns: [
      { header: 'Staff Code', key: 'staff_code', width: 16 },
      { header: 'Name', key: 'full_name', width: 22 },
      { header: 'Department', key: 'department_name', width: 18 },
      { header: 'Designation', key: 'designation', width: 24 },
      { header: 'Type', key: 'employment_type', width: 14 },
      { header: 'Base Salary', key: 'base_salary', width: 14 },
      { header: 'Status', key: 'status', width: 12 },
    ],
    query: async () =>
      db.all(
        `SELECT s.staff_code, s.first_name || ' ' || s.last_name AS full_name,
                COALESCE(d.name, '-') AS department_name, s.designation, s.employment_type, s.base_salary, s.status
         FROM staff s LEFT JOIN departments d ON d.id = s.department_id ORDER BY s.staff_code ASC`
      ),
  },
  inventory: {
    title: 'Medical Supplies & Equipment Inventory Report',
    columns: [
      { header: 'Item Code', key: 'item_code', width: 14 },
      { header: 'Name', key: 'name', width: 28 },
      { header: 'Category', key: 'category', width: 20 },
      { header: 'Qty', key: 'quantity', width: 10 },
      { header: 'Unit', key: 'unit', width: 10 },
      { header: 'Min Stock', key: 'min_stock_level', width: 12 },
      { header: 'Condition', key: 'condition_status', width: 18 },
    ],
    query: async () =>
      db.all(
        `SELECT item_code, name, category, quantity, unit, min_stock_level, condition_status
         FROM inventory_items ORDER BY name ASC`
      ),
  },
};

router.get('/:type', authenticate, authorize('reports', 'read'), async (req, res, next) => {
  try {
    const def = REPORT_DEFS[req.params.type];
    if (!def) {
      return res.status(404).json({ error: `Unknown report type: ${req.params.type}` });
    }
    const { from, to, format = 'json' } = req.query;
    const rows = await def.query({ from, to });

    if (format === 'csv') {
      return sendCsv(res, `${req.params.type}-report`, def.columns, rows);
    }
    if (format === 'xlsx' || format === 'excel') {
      return await sendExcel(res, `${req.params.type}-report`, def.title, def.columns, rows);
    }
    if (format === 'pdf') {
      return sendPdfTable(
        res,
        `${req.params.type}-report`,
        def.title,
        from || to ? `Date Range: ${from || 'Start'} to ${to || 'Present'}` : 'All Records',
        def.columns,
        rows
      );
    }

    return res.json({
      type: req.params.type,
      title: def.title,
      columns: def.columns,
      rows,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
