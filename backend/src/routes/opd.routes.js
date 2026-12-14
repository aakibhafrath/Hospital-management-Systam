import express from 'express';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, nowISO, todayISO } from '../utils/codes.js';

const router = express.Router();

const opdSchema = z.object({
  patientId: z.coerce.number().int().positive(),
  doctorId: z.coerce.number().int().positive(),
  departmentId: z.coerce.number().int().positive().optional(),
  appointmentId: z.coerce.number().int().positive().optional().nullable(),
  visitDate: z.string().optional(),
  chiefComplaint: z.string().optional().nullable(),
  symptoms: z.string().optional().nullable(),
  vitals: z.record(z.any()).optional().nullable(),
});

router.get('/', authenticate, authorize('opd', 'read'), async (req, res, next) => {
  try {
    const { date, status, doctorId, search } = req.query;
    const conditions = [];
    const params = [];

    if (req.user.roleSlug === 'patient' && req.user.patientId) {
      conditions.push('v.patient_id = ?');
      params.push(req.user.patientId);
    }
    if (date) {
      conditions.push('v.visit_date = ?');
      params.push(date);
    }
    if (status && status !== 'all') {
      conditions.push('v.status = ?');
      params.push(status);
    }
    if (doctorId) {
      conditions.push('v.doctor_id = ?');
      params.push(doctorId);
    }
    if (search) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(LOWER(v.visit_code) LIKE LOWER(?) OR LOWER(p.first_name) LIKE LOWER(?) OR LOWER(p.last_name) LIKE LOWER(?))'
      );
      params.push(q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const visits = await db.all(
      `SELECT v.*,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name, p.gender, p.blood_group, p.allergies,
              u.full_name AS doctor_name,
              d.name AS department_name
       FROM opd_visits v
       JOIN patients p ON p.id = v.patient_id
       JOIN doctors doc ON doc.id = v.doctor_id
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = v.department_id
       ${where}
       ORDER BY v.visit_date DESC, v.token_number ASC`,
      params
    );
    return res.json({ visits });
  } catch (err) {
    return next(err);
  }
});

router.post('/', authenticate, authorize('opd', 'write'), validateBody(opdSchema), async (req, res, next) => {
  try {
    const b = req.body;
    const visitDate = b.visitDate || todayISO();
    const doctor = await db.get('SELECT * FROM doctors WHERE id = ?', [b.doctorId]);
    if (!doctor) return res.status(404).json({ error: 'Doctor not found' });

    const maxTok = await db.get('SELECT COALESCE(MAX(token_number), 0) AS max_tok FROM opd_visits WHERE visit_date = ?', [
      visitDate,
    ]);
    const tokenNumber = Number(maxTok?.max_tok || 0) + 1;
    const visitCode = await generateCode('OPD', 'opd_visits', 'visit_code');

    const result = await db.run(
      `INSERT INTO opd_visits
       (visit_code, token_number, visit_date, patient_id, doctor_id, department_id, appointment_id, vitals_json, chief_complaint, symptoms, consultation_fee, status, billed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Waiting', 0)`,
      [
        visitCode,
        tokenNumber,
        visitDate,
        b.patientId,
        b.doctorId,
        b.departmentId || doctor.department_id,
        b.appointmentId || null,
        b.vitals ? JSON.stringify(b.vitals) : null,
        b.chiefComplaint || null,
        b.symptoms || null,
        doctor.consultation_fee,
      ]
    );

    if (b.appointmentId) {
      await db.run("UPDATE appointments SET status = 'In Progress', updated_at = ? WHERE id = ?", [
        nowISO(),
        b.appointmentId,
      ]);
    }

    await recordAuditLog(req, {
      action: 'OPD_REGISTER',
      module: 'opd',
      entityType: 'opd_visit',
      entityId: result.lastInsertRowid,
      details: { visitCode, tokenNumber },
    });

    const created = await db.get(
      `SELECT v.*, p.first_name || ' ' || p.last_name AS patient_name, u.full_name AS doctor_name, d.name AS department_name
       FROM opd_visits v
       JOIN patients p ON p.id = v.patient_id
       JOIN doctors doc ON doc.id = v.doctor_id
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = v.department_id
       WHERE v.id = ?`,
      [result.lastInsertRowid]
    );
    return res.status(201).json({ visit: created });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id/consultation', authenticate, authorize('opd', 'write'), async (req, res, next) => {
  try {
    const visit = await db.get('SELECT * FROM opd_visits WHERE id = ?', [req.params.id]);
    if (!visit) return res.status(404).json({ error: 'OPD visit not found' });

    const { vitals, diagnosis, clinicalNotes, followUpDate, status, prescriptionItems, prescriptionNotes } = req.body;

    const rxCode = Array.isArray(prescriptionItems) && prescriptionItems.length > 0
      ? await generateCode('RX', 'prescriptions', 'prescription_code')
      : null;

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE opd_visits
         SET vitals_json = ?, diagnosis = ?, clinical_notes = ?, follow_up_date = ?, status = ?, updated_at = ?
         WHERE id = ?`,
        [
          vitals ? JSON.stringify(vitals) : visit.vitals_json,
          diagnosis ?? visit.diagnosis,
          clinicalNotes ?? visit.clinical_notes,
          followUpDate || visit.follow_up_date,
          status || 'Completed',
          nowISO(),
          visit.id,
        ]
      );

      if (visit.appointment_id && (status === 'Completed' || !status)) {
        await tx.run("UPDATE appointments SET status = 'Completed', updated_at = ? WHERE id = ?", [
          nowISO(),
          visit.appointment_id,
        ]);
      }

      if (rxCode) {
        const rxRes = await tx.run(
          `INSERT INTO prescriptions (prescription_code, patient_id, doctor_id, opd_visit_id, notes, status)
           VALUES (?, ?, ?, ?, ?, 'Pending')`,
          [rxCode, visit.patient_id, visit.doctor_id, visit.id, prescriptionNotes || null]
        );
        for (const item of prescriptionItems) {
          let medName = item.medicineName || 'Medicine';
          if (item.medicineId) {
            const med = await tx.get('SELECT name FROM medicines WHERE id = ?', [item.medicineId]);
            if (med) medName = med.name;
          }
          await tx.run(
            `INSERT INTO prescription_items (prescription_id, medicine_id, medicine_name, dosage, frequency, duration_days, quantity, instructions, dispensed_qty)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
            [
              rxRes.lastInsertRowid,
              item.medicineId || null,
              medName,
              item.dosage || '1 tab',
              item.frequency || 'BID',
              Number(item.durationDays || 5),
              Number(item.quantity || 10),
              item.instructions || null,
            ]
          );
        }
      }
    });

    await recordAuditLog(req, {
      action: 'OPD_CONSULTATION_SAVED',
      module: 'opd',
      entityType: 'opd_visit',
      entityId: visit.id,
      details: { diagnosis, rxCode },
    });

    const updated = await db.get('SELECT * FROM opd_visits WHERE id = ?', [visit.id]);
    return res.json({ visit: updated, prescriptionCode: rxCode });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/bill', authenticate, authorize('opd', 'write'), async (req, res, next) => {
  try {
    const visit = await db.get(
      `SELECT v.*, u.full_name AS doctor_name
       FROM opd_visits v
       JOIN doctors doc ON doc.id = v.doctor_id
       JOIN users u ON u.id = doc.user_id
       WHERE v.id = ?`,
      [req.params.id]
    );
    if (!visit) return res.status(404).json({ error: 'OPD visit not found' });
    if (visit.billed) return res.status(400).json({ error: 'OPD visit has already been billed' });

    const settings = await db.get('SELECT tax_rate_default FROM hospital_settings LIMIT 1');
    const taxRate = Number(settings?.tax_rate_default || 5);
    const subtotal = Number(visit.consultation_fee || 0);
    const taxAmount = Number(((subtotal * taxRate) / 100).toFixed(2));
    const total = Number((subtotal + taxAmount).toFixed(2));
    const invoiceNum = await generateCode('INV', 'invoices', 'invoice_number');
    const today = todayISO();

    const invoiceId = await db.transaction(async (tx) => {
      const invRes = await tx.run(
        `INSERT INTO invoices (invoice_number, patient_id, billing_type, reference_id, issue_date, due_date, subtotal, discount_amount, tax_rate, tax_amount, total_amount, paid_amount, balance_due, status, notes, created_by)
         VALUES (?, ?, 'OPD', ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, 'Unpaid', ?, ?)`,
        [
          invoiceNum,
          visit.patient_id,
          visit.id,
          today,
          today,
          subtotal,
          taxRate,
          taxAmount,
          total,
          total,
          `OPD Consultation ${visit.visit_code}`,
          req.user.id,
        ]
      );
      await tx.run(
        `INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price)
         VALUES (?, 'Consultation', ?, 1, ?, ?)`,
        [invRes.lastInsertRowid, `OPD Consultation - ${visit.doctor_name} (${visit.visit_code})`, subtotal, subtotal]
      );
      await tx.run('UPDATE opd_visits SET billed = 1, updated_at = ? WHERE id = ?', [nowISO(), visit.id]);
      return invRes.lastInsertRowid;
    });

    const invoice = await db.get('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
    return res.status(201).json({ invoice });
  } catch (err) {
    return next(err);
  }
});

export default router;
