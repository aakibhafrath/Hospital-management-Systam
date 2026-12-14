import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { recordAuditLog } from '../middleware/audit.js';
import { upload } from '../middleware/upload.js';
import { generateCode, nowISO, todayISO } from '../utils/codes.js';
import { createNotification } from '../utils/notify.js';

const router = express.Router();

router.get('/catalog', authenticate, authorize('laboratory', 'read'), async (_req, res, next) => {
  try {
    const [categories, tests] = await Promise.all([
      db.all('SELECT * FROM lab_test_categories ORDER BY name ASC'),
      db.all(
        `SELECT lt.*, ltc.name AS category_name
         FROM lab_tests lt
         JOIN lab_test_categories ltc ON ltc.id = lt.category_id
         ORDER BY lt.name ASC`
      ),
    ]);
    return res.json({ categories, tests });
  } catch (err) {
    return next(err);
  }
});

router.post('/tests', authenticate, authorize('laboratory', 'write'), async (req, res, next) => {
  try {
    const { testCode, name, categoryId, price = 50, normalRange, unit, turnaroundHours = 24, sampleType = 'Blood', description } = req.body;
    if (!name || !categoryId) return res.status(400).json({ error: 'Test name and category are required' });
    const code = testCode || (await generateCode('LAB', 'lab_tests', 'test_code'));
    const r = await db.run(
      `INSERT INTO lab_tests (test_code, name, category_id, price, normal_range, unit, turnaround_hours, sample_type, description, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [code.toUpperCase(), name, Number(categoryId), Number(price), normalRange || null, unit || null, Number(turnaroundHours), sampleType, description || null]
    );
    const test = await db.get('SELECT * FROM lab_tests WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ test });
  } catch (err) {
    return next(err);
  }
});

router.get('/orders', authenticate, authorize('laboratory', 'read'), async (req, res, next) => {
  try {
    const { status, search } = req.query;
    const conditions = [];
    const params = [];

    if (req.user.roleSlug === 'patient' && req.user.patientId) {
      conditions.push('lo.patient_id = ?');
      params.push(req.user.patientId);
    }
    if (status && status !== 'all') {
      conditions.push('lo.status = ?');
      params.push(status);
    }
    if (search) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(LOWER(lo.order_code) LIKE LOWER(?) OR LOWER(p.first_name) LIKE LOWER(?) OR LOWER(p.last_name) LIKE LOWER(?) OR LOWER(lt.name) LIKE LOWER(?))'
      );
      params.push(q, q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const orders = await db.all(
      `SELECT lo.*,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name, p.gender, p.date_of_birth,
              lt.test_code, lt.name AS test_name, lt.normal_range, lt.unit, lt.price, lt.sample_type,
              ltc.name AS category_name,
              u.full_name AS doctor_name
       FROM lab_orders lo
       JOIN patients p ON p.id = lo.patient_id
       JOIN lab_tests lt ON lt.id = lo.lab_test_id
       JOIN lab_test_categories ltc ON ltc.id = lt.category_id
       LEFT JOIN doctors doc ON doc.id = lo.doctor_id
       LEFT JOIN users u ON u.id = doc.user_id
       ${where}
       ORDER BY lo.id DESC`,
      params
    );
    return res.json({ orders });
  } catch (err) {
    return next(err);
  }
});

router.post('/orders', authenticate, authorize('laboratory', 'write'), async (req, res, next) => {
  try {
    const { patientId, doctorId, labTestId, opdVisitId, ipdAdmissionId } = req.body;
    if (!patientId || !labTestId) return res.status(400).json({ error: 'patientId and labTestId are required' });

    const orderCode = await generateCode('LBO', 'lab_orders', 'order_code');
    const r = await db.run(
      `INSERT INTO lab_orders (order_code, patient_id, doctor_id, lab_test_id, opd_visit_id, ipd_admission_id, status, billed)
       VALUES (?, ?, ?, ?, ?, ?, 'Ordered', 0)`,
      [orderCode, Number(patientId), doctorId ? Number(doctorId) : null, Number(labTestId), opdVisitId || null, ipdAdmissionId || null]
    );
    await recordAuditLog(req, {
      action: 'CREATE_LAB_ORDER',
      module: 'laboratory',
      entityType: 'lab_order',
      entityId: r.lastInsertRowid,
      details: { orderCode },
    });
    const order = await db.get('SELECT * FROM lab_orders WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ order });
  } catch (err) {
    return next(err);
  }
});

router.patch('/orders/:id/sample', authenticate, authorize('laboratory', 'write'), async (req, res, next) => {
  try {
    const order = await db.get('SELECT * FROM lab_orders WHERE id = ?', [req.params.id]);
    if (!order) return res.status(404).json({ error: 'Lab order not found' });
    const sampleId = req.body.sampleId || `SMP-${String(order.id).padStart(4, '0')}`;
    const now = nowISO();
    await db.run(
      `UPDATE lab_orders SET sample_id = ?, sample_collected_by = ?, sample_collected_at = ?, status = 'Sample Collected', updated_at = ? WHERE id = ?`,
      [sampleId, req.user.id, now, now, order.id]
    );
    return res.json({ message: 'Sample collected', sampleId });
  } catch (err) {
    return next(err);
  }
});

router.patch('/orders/:id/process', authenticate, authorize('laboratory', 'write'), async (req, res, next) => {
  try {
    await db.run("UPDATE lab_orders SET status = 'Processing', updated_at = ? WHERE id = ?", [nowISO(), req.params.id]);
    return res.json({ message: 'Order marked as Processing' });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/orders/:id/result',
  authenticate,
  authorize('laboratory', 'write'),
  (req, _res, next) => {
    req.uploadSubdir = 'lab-reports';
    next();
  },
  upload.single('reportFile'),
  async (req, res, next) => {
    try {
      const order = await db.get(
        `SELECT lo.*, lt.name AS test_name, p.first_name || ' ' || p.last_name AS patient_name, p.user_id AS patient_user_id,
                doc.user_id AS doctor_user_id
         FROM lab_orders lo
         JOIN lab_tests lt ON lt.id = lo.lab_test_id
         JOIN patients p ON p.id = lo.patient_id
         LEFT JOIN doctors doc ON doc.id = lo.doctor_id
         WHERE lo.id = ?`,
        [req.params.id]
      );
      if (!order) return res.status(404).json({ error: 'Lab order not found' });

      const { resultValue, resultNotes, isAbnormal } = req.body;
      const reportPath = req.file ? `lab-reports/${req.file.filename}` : order.report_file_path;
      const now = nowISO();

      await db.run(
        `UPDATE lab_orders
         SET result_value = ?, result_notes = ?, is_abnormal = ?, report_file_path = ?,
             processed_by = ?, processed_at = ?, status = 'Completed', updated_at = ?
         WHERE id = ?`,
        [
          resultValue ?? order.result_value,
          resultNotes ?? order.result_notes,
          isAbnormal === true || isAbnormal === 'true' || isAbnormal === '1' ? 1 : 0,
          reportPath,
          req.user.id,
          now,
          now,
          order.id,
        ]
      );

      await createNotification({
        userId: order.doctor_user_id || null,
        targetRole: 'doctor',
        type: 'Lab Result',
        title: `Lab Result Ready: ${order.order_code}`,
        message: `${order.test_name} for ${order.patient_name} is ready for review.`,
        link: '/laboratory',
      });

      await recordAuditLog(req, {
        action: 'LAB_RESULT_SUBMITTED',
        module: 'laboratory',
        entityType: 'lab_order',
        entityId: order.id,
        details: { resultValue, isAbnormal },
      });

      return res.json({ message: 'Lab result saved' });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch('/orders/:id/review', authenticate, authorize('laboratory', 'write'), async (req, res, next) => {
  try {
    const order = await db.get('SELECT * FROM lab_orders WHERE id = ?', [req.params.id]);
    if (!order) return res.status(404).json({ error: 'Lab order not found' });

    await db.run(
      `UPDATE lab_orders
       SET reviewed_by_doctor_id = ?, reviewed_at = ?, doctor_review_notes = ?, status = 'Reviewed', updated_at = ?
       WHERE id = ?`,
      [req.user.doctorId || order.doctor_id, nowISO(), req.body.reviewNotes || 'Reviewed by clinician', nowISO(), order.id]
    );
    return res.json({ message: 'Lab report reviewed' });
  } catch (err) {
    return next(err);
  }
});

router.post('/orders/:id/bill', authenticate, authorize('laboratory', 'write'), async (req, res, next) => {
  try {
    const order = await db.get(
      `SELECT lo.*, lt.name AS test_name, lt.price
       FROM lab_orders lo JOIN lab_tests lt ON lt.id = lo.lab_test_id WHERE lo.id = ?`,
      [req.params.id]
    );
    if (!order) return res.status(404).json({ error: 'Lab order not found' });
    if (order.billed) return res.status(400).json({ error: 'Lab order already billed' });

    const invNum = await generateCode('INV', 'invoices', 'invoice_number');
    const today = todayISO();
    const subtotal = Number(order.price || 0);
    const taxRate = 5;
    const taxAmount = Number(((subtotal * taxRate) / 100).toFixed(2));
    const total = Number((subtotal + taxAmount).toFixed(2));

    const invId = await db.transaction(async (tx) => {
      const r = await tx.run(
        `INSERT INTO invoices (invoice_number, patient_id, billing_type, reference_id, issue_date, due_date, subtotal, discount_amount, tax_rate, tax_amount, total_amount, paid_amount, balance_due, status, notes, created_by)
         VALUES (?, ?, 'Laboratory', ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, 'Unpaid', ?, ?)`,
        [invNum, order.patient_id, order.id, today, today, subtotal, taxRate, taxAmount, total, total, `Lab Order ${order.order_code}`, req.user.id]
      );
      await tx.run(
        `INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price)
         VALUES (?, 'Laboratory', ?, 1, ?, ?)`,
        [r.lastInsertRowid, `${order.test_name} (${order.order_code})`, subtotal, subtotal]
      );
      await tx.run('UPDATE lab_orders SET billed = 1, updated_at = ? WHERE id = ?', [nowISO(), order.id]);
      return r.lastInsertRowid;
    });
    const invoice = await db.get('SELECT * FROM invoices WHERE id = ?', [invId]);
    return res.status(201).json({ invoice });
  } catch (err) {
    return next(err);
  }
});

router.get('/orders/:id/print', authenticate, authorize('laboratory', 'read'), async (req, res, next) => {
  try {
    const order = await db.get(
      `SELECT lo.*, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name, p.date_of_birth, p.gender,
              lt.test_code, lt.name AS test_name, lt.normal_range, lt.unit, lt.sample_type,
              u.full_name AS doctor_name
       FROM lab_orders lo
       JOIN patients p ON p.id = lo.patient_id
       JOIN lab_tests lt ON lt.id = lo.lab_test_id
       LEFT JOIN doctors doc ON doc.id = lo.doctor_id
       LEFT JOIN users u ON u.id = doc.user_id
       WHERE lo.id = ?`,
      [req.params.id]
    );
    if (!order) return res.status(404).json({ error: 'Lab order not found' });

    const settings = await db.get('SELECT * FROM hospital_settings LIMIT 1');
    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${order.order_code}-report.pdf"`);
    doc.pipe(res);

    doc.fillColor('#0369a1').fontSize(20).text(settings?.hospital_name || 'MedCore Hospital');
    doc.fillColor('#475569').fontSize(10).text(`${settings?.address || ''} | ${settings?.phone || ''}`);
    doc.moveDown(0.5);
    doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke('#0284c7');
    doc.moveDown(1);

    doc.fillColor('#0f172a').fontSize(15).text('LABORATORY DIAGNOSTIC REPORT', { align: 'center' });
    doc.moveDown(1);

    doc.fontSize(10);
    doc.text(`Order Code: ${order.order_code}          Sample ID: ${order.sample_id || 'Pending'}`);
    doc.text(`Patient: ${order.patient_name} (${order.patient_code})   Gender: ${order.gender}   DOB: ${order.date_of_birth}`);
    doc.text(`Ordering Physician: ${order.doctor_name || 'N/A'}   Status: ${order.status}`);
    doc.moveDown(1);

    doc.rect(45, doc.y, 505, 24).fill('#0284c7');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10).text('Test Name                 Result                  Normal Range              Flag', 52, doc.y - 18);
    doc.font('Helvetica').fillColor('#0f172a').moveDown(1.2);

    const flag = order.is_abnormal ? 'ABNORMAL' : 'Normal';
    doc.text(`${order.test_name} (${order.test_code})`, 52, doc.y, { continued: true, width: 170 });
    doc.text(`   ${order.result_value || 'Pending'} ${order.unit || ''}`, { continued: true });
    doc.text(`   | Ref: ${order.normal_range || 'N/A'}   | ${flag}`);
    doc.moveDown(1.2);

    if (order.result_notes) {
      doc.font('Helvetica-Bold').text('Technician Notes:');
      doc.font('Helvetica').text(order.result_notes);
      doc.moveDown(0.8);
    }
    if (order.doctor_review_notes) {
      doc.font('Helvetica-Bold').text('Clinician Review:');
      doc.font('Helvetica').text(order.doctor_review_notes);
    }

    doc.end();
  } catch (err) {
    return next(err);
  }
});

router.get('/orders/:id/attachment', authenticate, authorize('laboratory', 'read'), async (req, res, next) => {
  try {
    const order = await db.get('SELECT report_file_path FROM lab_orders WHERE id = ?', [req.params.id]);
    if (!order?.report_file_path) return res.status(404).json({ error: 'No uploaded attachment' });
    const full = path.resolve(process.cwd(), 'uploads', order.report_file_path);
    if (!fs.existsSync(full)) return res.status(404).json({ error: 'File missing' });
    return res.sendFile(full);
  } catch (err) {
    return next(err);
  }
});

export default router;
