import express from 'express';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, nowISO, todayISO } from '../utils/codes.js';
import { createNotification } from '../utils/notify.js';

const router = express.Router();

const admitSchema = z.object({
  patientId: z.coerce.number().int().positive(),
  doctorId: z.coerce.number().int().positive(),
  departmentId: z.coerce.number().int().positive().optional(),
  wardId: z.coerce.number().int().positive(),
  bedId: z.coerce.number().int().positive(),
  admissionType: z.enum(['Planned', 'Emergency', 'Transfer']).default('Planned'),
  admissionReason: z.string().min(2),
  initialDiagnosis: z.string().optional().nullable(),
});

router.get('/', authenticate, authorize('ipd', 'read'), async (req, res, next) => {
  try {
    const { status, search } = req.query;
    const conditions = [];
    const params = [];

    if (req.user.roleSlug === 'patient' && req.user.patientId) {
      conditions.push('adm.patient_id = ?');
      params.push(req.user.patientId);
    }
    if (status && status !== 'all') {
      conditions.push('adm.status = ?');
      params.push(status);
    }
    if (search) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(LOWER(adm.admission_code) LIKE LOWER(?) OR LOWER(p.first_name) LIKE LOWER(?) OR LOWER(p.last_name) LIKE LOWER(?) OR LOWER(b.bed_number) LIKE LOWER(?))'
      );
      params.push(q, q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const admissions = await db.all(
      `SELECT adm.*,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name, p.phone AS patient_phone, p.blood_group,
              u.full_name AS doctor_name,
              d.name AS department_name,
              w.name AS ward_name, w.ward_type,
              b.bed_number, b.daily_rate AS bed_daily_rate
       FROM ipd_admissions adm
       JOIN patients p ON p.id = adm.patient_id
       JOIN doctors doc ON doc.id = adm.doctor_id
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = adm.department_id
       JOIN wards w ON w.id = adm.ward_id
       JOIN beds b ON b.id = adm.bed_id
       ${where}
       ORDER BY adm.id DESC`,
      params
    );
    return res.json({ admissions });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', authenticate, authorize('ipd', 'read'), async (req, res, next) => {
  try {
    const admission = await db.get(
      `SELECT adm.*,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name, p.date_of_birth, p.gender, p.blood_group, p.allergies,
              u.full_name AS doctor_name, d.name AS department_name,
              w.name AS ward_name, b.bed_number, b.daily_rate AS bed_daily_rate
       FROM ipd_admissions adm
       JOIN patients p ON p.id = adm.patient_id
       JOIN doctors doc ON doc.id = adm.doctor_id
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = adm.department_id
       JOIN wards w ON w.id = adm.ward_id
       JOIN beds b ON b.id = adm.bed_id
       WHERE adm.id = ?`,
      [req.params.id]
    );
    if (!admission) return res.status(404).json({ error: 'Admission not found' });

    const notes = await db.all(
      `SELECT n.*, u.full_name AS recorded_by_name
       FROM ipd_progress_notes n
       LEFT JOIN users u ON u.id = n.recorded_by
       WHERE n.admission_id = ?
       ORDER BY n.id DESC`,
      [admission.id]
    );
    const allocations = await db.all(
      `SELECT ba.*, b.bed_number, w.name AS ward_name
       FROM bed_allocations ba
       JOIN beds b ON b.id = ba.bed_id
       JOIN wards w ON w.id = b.ward_id
       WHERE ba.admission_id = ?
       ORDER BY ba.id DESC`,
      [admission.id]
    );
    return res.json({ admission, notes, allocations });
  } catch (err) {
    return next(err);
  }
});

router.post('/', authenticate, authorize('ipd', 'write'), validateBody(admitSchema), async (req, res, next) => {
  try {
    const b = req.body;
    const doctor = await db.get('SELECT * FROM doctors WHERE id = ?', [b.doctorId]);
    if (!doctor) return res.status(404).json({ error: 'Doctor not found' });

    const patient = await db.get('SELECT * FROM patients WHERE id = ?', [b.patientId]);
    if (!patient) return res.status(404).json({ error: 'Patient not found' });

    const admissionCode = await generateCode('ADM', 'ipd_admissions', 'admission_code');
    const admissionDate = nowISO();

    const admissionId = await db.transaction(async (tx) => {
      const bed = await tx.get('SELECT * FROM beds WHERE id = ?', [b.bedId]);
      if (!bed) {
        const e = new Error('Selected bed not found');
        e.status = 404;
        throw e;
      }
      if (bed.status !== 'Available') {
        const e = new Error(`Bed ${bed.bed_number} is currently ${bed.status} and cannot be allocated`);
        e.status = 409;
        throw e;
      }

      const resAdm = await tx.run(
        `INSERT INTO ipd_admissions
         (admission_code, patient_id, doctor_id, department_id, ward_id, bed_id, admission_date, admission_type, admission_reason, initial_diagnosis, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Admitted', ?)`,
        [
          admissionCode,
          b.patientId,
          b.doctorId,
          b.departmentId || doctor.department_id,
          b.wardId,
          b.bedId,
          admissionDate,
          b.admissionType,
          b.admissionReason,
          b.initialDiagnosis || null,
          req.user.id,
        ]
      );

      await tx.run(
        `UPDATE beds SET status = 'Occupied', current_patient_id = ?, current_admission_id = ?, updated_at = ? WHERE id = ?`,
        [b.patientId, resAdm.lastInsertRowid, admissionDate, b.bedId]
      );

      await tx.run(
        `INSERT INTO bed_allocations (bed_id, patient_id, admission_id, allocated_by, notes)
         VALUES (?, ?, ?, ?, ?)`,
        [b.bedId, b.patientId, resAdm.lastInsertRowid, req.user.id, `Initial IPD admission (${admissionCode})`]
      );

      return resAdm.lastInsertRowid;
    });

    await createNotification({
      targetRole: 'nurse',
      type: 'Admission',
      title: `New IPD Admission ${admissionCode}`,
      message: `${patient.first_name} ${patient.last_name} admitted under IPD.`,
      link: '/ipd',
    });

    await recordAuditLog(req, {
      action: 'IPD_ADMIT',
      module: 'ipd',
      entityType: 'ipd_admission',
      entityId: admissionId,
      details: { admissionCode, patientId: b.patientId, bedId: b.bedId },
    });

    const created = await db.get('SELECT * FROM ipd_admissions WHERE id = ?', [admissionId]);
    return res.status(201).json({ admission: created });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/notes', authenticate, authorize('ipd', 'write'), async (req, res, next) => {
  try {
    const adm = await db.get('SELECT * FROM ipd_admissions WHERE id = ?', [req.params.id]);
    if (!adm) return res.status(404).json({ error: 'Admission not found' });

    const { noteType, vitals, clinicalNote, treatmentGiven } = req.body;
    if (!clinicalNote) return res.status(400).json({ error: 'Clinical note is required' });

    const result = await db.run(
      `INSERT INTO ipd_progress_notes (admission_id, recorded_by, note_type, vitals_json, clinical_note, treatment_given)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [adm.id, req.user.id, noteType || 'Progress', vitals ? JSON.stringify(vitals) : null, clinicalNote, treatmentGiven || null]
    );
    const note = await db.get(
      `SELECT n.*, u.full_name AS recorded_by_name
       FROM ipd_progress_notes n LEFT JOIN users u ON u.id = n.recorded_by WHERE n.id = ?`,
      [result.lastInsertRowid]
    );
    return res.status(201).json({ note });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/transfer', authenticate, authorize('ipd', 'write'), async (req, res, next) => {
  try {
    const adm = await db.get('SELECT * FROM ipd_admissions WHERE id = ?', [req.params.id]);
    if (!adm) return res.status(404).json({ error: 'Admission not found' });
    if (adm.status !== 'Admitted') return res.status(400).json({ error: 'Only active admissions can be transferred' });

    const { newWardId, newBedId, reason } = req.body;
    if (!newWardId || !newBedId) return res.status(400).json({ error: 'newWardId and newBedId are required' });

    const now = nowISO();
    await db.transaction(async (tx) => {
      const targetBed = await tx.get('SELECT * FROM beds WHERE id = ?', [newBedId]);
      if (!targetBed || targetBed.status !== 'Available') {
        const e = new Error('Target bed is not available');
        e.status = 409;
        throw e;
      }

      // Release old bed -> Cleaning
      await tx.run(
        `UPDATE beds SET status = 'Cleaning', current_patient_id = NULL, current_admission_id = NULL, updated_at = ? WHERE id = ?`,
        [now, adm.bed_id]
      );
      await tx.run(
        `UPDATE bed_allocations SET released_at = ?, release_reason = ? WHERE admission_id = ? AND bed_id = ? AND released_at IS NULL`,
        [now, reason || 'Transferred to another bed', adm.id, adm.bed_id]
      );

      // Allocate new bed
      await tx.run(
        `UPDATE beds SET status = 'Occupied', current_patient_id = ?, current_admission_id = ?, updated_at = ? WHERE id = ?`,
        [adm.patient_id, adm.id, now, newBedId]
      );
      await tx.run(
        `INSERT INTO bed_allocations (bed_id, patient_id, admission_id, allocated_by, notes) VALUES (?, ?, ?, ?, ?)`,
        [newBedId, adm.patient_id, adm.id, req.user.id, reason || 'Ward/Bed transfer']
      );

      await tx.run(
        `UPDATE ipd_admissions SET ward_id = ?, bed_id = ?, updated_at = ? WHERE id = ?`,
        [newWardId, newBedId, now, adm.id]
      );
      await tx.run(
        `INSERT INTO ipd_progress_notes (admission_id, recorded_by, note_type, clinical_note)
         VALUES (?, ?, 'Transfer', ?)`,
        [adm.id, req.user.id, `Transferred to bed ${targetBed.bed_number}. Reason: ${reason || 'Clinical requirement'}`]
      );
    });

    await recordAuditLog(req, {
      action: 'IPD_TRANSFER',
      module: 'ipd',
      entityType: 'ipd_admission',
      entityId: adm.id,
      details: { newWardId, newBedId },
    });
    return res.json({ message: 'Patient transferred successfully' });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/discharge', authenticate, authorize('ipd', 'write'), async (req, res, next) => {
  try {
    const adm = await db.get(
      `SELECT adm.*, b.bed_number, b.daily_rate
       FROM ipd_admissions adm
       JOIN beds b ON b.id = adm.bed_id
       WHERE adm.id = ?`,
      [req.params.id]
    );
    if (!adm) return res.status(404).json({ error: 'Admission not found' });
    if (adm.status === 'Discharged') return res.status(400).json({ error: 'Patient already discharged' });

    const { finalDiagnosis, dischargeSummary, dischargeInstructions, generateBill = true, treatmentCharges = 0 } = req.body;
    const now = nowISO();
    const today = todayISO();

    const start = new Date(adm.admission_date);
    const end = new Date();
    const stayDays = Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60 * 24)));
    const bedCharge = stayDays * Number(adm.daily_rate || 200);

    const invoiceNum = generateBill ? await generateCode('INV', 'invoices', 'invoice_number') : null;

    let createdInvoiceId = null;
    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE ipd_admissions
         SET discharge_date = ?, final_diagnosis = ?, discharge_summary = ?, discharge_instructions = ?,
             status = 'Discharged', billed = ?, updated_at = ?
         WHERE id = ?`,
        [
          now,
          finalDiagnosis || adm.initial_diagnosis,
          dischargeSummary || 'Patient stabilized and cleared for discharge.',
          dischargeInstructions || 'Follow up in OPD in 7 days.',
          generateBill ? 1 : adm.billed,
          now,
          adm.id,
        ]
      );

      await tx.run(
        `UPDATE beds SET status = 'Cleaning', current_patient_id = NULL, current_admission_id = NULL, updated_at = ? WHERE id = ?`,
        [now, adm.bed_id]
      );
      await tx.run(
        `UPDATE bed_allocations SET released_at = ?, release_reason = 'Discharged' WHERE admission_id = ? AND released_at IS NULL`,
        [now, adm.id]
      );

      if (generateBill && !adm.billed) {
        const settings = await tx.get('SELECT tax_rate_default FROM hospital_settings LIMIT 1');
        const taxRate = Number(settings?.tax_rate_default || 5);
        const treatAmt = Number(treatmentCharges || 0);
        const subtotal = Number((bedCharge + treatAmt).toFixed(2));
        const taxAmt = Number(((subtotal * taxRate) / 100).toFixed(2));
        const totalAmt = Number((subtotal + taxAmt).toFixed(2));

        const invRes = await tx.run(
          `INSERT INTO invoices (invoice_number, patient_id, billing_type, reference_id, issue_date, due_date, subtotal, discount_amount, tax_rate, tax_amount, total_amount, paid_amount, balance_due, status, notes, created_by)
           VALUES (?, ?, 'IPD', ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, 'Unpaid', ?, ?)`,
          [
            invoiceNum,
            adm.patient_id,
            adm.id,
            today,
            today,
            subtotal,
            taxRate,
            taxAmt,
            totalAmt,
            totalAmt,
            `IPD Final Discharge Bill (${adm.admission_code})`,
            req.user.id,
          ]
        );
        createdInvoiceId = invRes.lastInsertRowid;

        await tx.run(
          `INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price)
           VALUES (?, 'Bed', ?, ?, ?, ?)`,
          [createdInvoiceId, `Bed ${adm.bed_number} (${stayDays} day${stayDays > 1 ? 's' : ''})`, stayDays, adm.daily_rate, bedCharge]
        );
        if (treatAmt > 0) {
          await tx.run(
            `INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price)
             VALUES (?, 'Treatment', 'Inpatient Clinical & Nursing Care', 1, ?, ?)`,
            [createdInvoiceId, treatAmt, treatAmt]
          );
        }
      }
    });

    await recordAuditLog(req, {
      action: 'IPD_DISCHARGE',
      module: 'ipd',
      entityType: 'ipd_admission',
      entityId: adm.id,
      details: { stayDays, invoiceNum },
    });

    return res.json({
      message: 'Patient discharged and bed marked for cleaning',
      stayDays,
      invoiceId: createdInvoiceId,
      invoiceNumber: invoiceNum,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
