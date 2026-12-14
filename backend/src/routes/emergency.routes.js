import express from 'express';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, nowISO } from '../utils/codes.js';
import { createNotification } from '../utils/notify.js';

const router = express.Router();

const TRIAGE_SCORES = {
  'Level 1 - Resuscitation': 1,
  'Level 2 - Emergent': 2,
  'Level 3 - Urgent': 3,
  'Level 4 - Less Urgent': 4,
  'Level 5 - Non-Urgent': 5,
};

router.get('/', authenticate, authorize('emergency', 'read'), async (req, res, next) => {
  try {
    const status = req.query.status || 'all';
    const where = status !== 'all' ? 'WHERE ec.status = ?' : '';
    const params = status !== 'all' ? [status] : [];
    const cases = await db.all(
      `SELECT ec.*,
              COALESCE(p.first_name || ' ' || p.last_name, ec.temp_patient_name) AS patient_name,
              COALESCE(p.phone, ec.temp_patient_phone) AS patient_phone,
              p.patient_code,
              u.full_name AS doctor_name,
              b.bed_number
       FROM emergency_cases ec
       LEFT JOIN patients p ON p.id = ec.patient_id
       LEFT JOIN doctors doc ON doc.id = ec.assigned_doctor_id
       LEFT JOIN users u ON u.id = doc.user_id
       LEFT JOIN beds b ON b.id = ec.bed_id
       ${where}
       ORDER BY ec.status ASC, ec.priority_score ASC, ec.id DESC`,
      params
    );
    return res.json({ cases });
  } catch (err) {
    return next(err);
  }
});

router.post('/', authenticate, authorize('emergency', 'write'), async (req, res, next) => {
  try {
    const {
      patientId,
      tempPatientName,
      tempPatientPhone,
      triageLevel = 'Level 3 - Urgent',
      chiefComplaint,
      vitals,
      assignedDoctorId,
      bedId,
      treatmentRecord,
    } = req.body;

    if (!chiefComplaint) return res.status(400).json({ error: 'Chief complaint is required' });
    if (!patientId && !tempPatientName) {
      return res.status(400).json({ error: 'Select a patient or provide walk-in emergency patient name' });
    }

    const code = await generateCode('EMR', 'emergency_cases', 'emergency_code');
    const score = TRIAGE_SCORES[triageLevel] || 3;

    const caseId = await db.transaction(async (tx) => {
      if (bedId) {
        const bed = await tx.get('SELECT * FROM beds WHERE id = ?', [bedId]);
        if (!bed || bed.status !== 'Available') {
          const e = new Error('Selected emergency bed is not available');
          e.status = 409;
          throw e;
        }
        await tx.run(`UPDATE beds SET status = 'Occupied', current_patient_id = ?, updated_at = ? WHERE id = ?`, [
          patientId || null,
          nowISO(),
          bedId,
        ]);
      }

      const r = await tx.run(
        `INSERT INTO emergency_cases
         (emergency_code, patient_id, temp_patient_name, temp_patient_phone, triage_level, priority_score, chief_complaint, vitals_json, assigned_doctor_id, bed_id, disposition, treatment_record, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Under Treatment', ?, 'Active', ?)`,
        [
          code,
          patientId || null,
          tempPatientName || null,
          tempPatientPhone || null,
          triageLevel,
          score,
          chiefComplaint,
          vitals ? JSON.stringify(vitals) : null,
          assignedDoctorId || null,
          bedId || null,
          treatmentRecord || null,
          req.user.id,
        ]
      );
      return r.lastInsertRowid;
    });

    await createNotification({
      targetRole: 'doctor',
      type: 'Emergency',
      title: `Emergency Triage ${code} (${triageLevel})`,
      message: `${tempPatientName || 'Registered Patient'} - ${chiefComplaint}`,
      link: '/emergency',
    });

    await recordAuditLog(req, {
      action: 'EMERGENCY_REGISTER',
      module: 'emergency',
      entityType: 'emergency_case',
      entityId: caseId,
      details: { code, triageLevel },
    });

    const created = await db.get('SELECT * FROM emergency_cases WHERE id = ?', [caseId]);
    return res.status(201).json({ emergencyCase: created });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', authenticate, authorize('emergency', 'write'), async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM emergency_cases WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Emergency case not found' });

    const { triageLevel, assignedDoctorId, disposition, treatmentRecord, vitals, status } = req.body;
    const nextTriage = triageLevel || existing.triage_level;
    const score = TRIAGE_SCORES[nextTriage] || existing.priority_score;
    const nextStatus = status || (disposition && disposition !== 'Under Treatment' ? 'Resolved' : existing.status);

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE emergency_cases
         SET triage_level = ?, priority_score = ?, assigned_doctor_id = ?, disposition = ?,
             treatment_record = ?, vitals_json = ?, status = ?, updated_at = ?
         WHERE id = ?`,
        [
          nextTriage,
          score,
          assignedDoctorId !== undefined ? assignedDoctorId : existing.assigned_doctor_id,
          disposition ?? existing.disposition,
          treatmentRecord !== undefined ? treatmentRecord : existing.treatment_record,
          vitals ? JSON.stringify(vitals) : existing.vitals_json,
          nextStatus,
          nowISO(),
          existing.id,
        ]
      );

      if (nextStatus === 'Resolved' && existing.bed_id && existing.status === 'Active') {
        await tx.run(
          `UPDATE beds SET status = 'Cleaning', current_patient_id = NULL, updated_at = ? WHERE id = ?`,
          [nowISO(), existing.bed_id]
        );
      }
    });

    await recordAuditLog(req, {
      action: 'EMERGENCY_UPDATE',
      module: 'emergency',
      entityType: 'emergency_case',
      entityId: existing.id,
      details: { disposition, status: nextStatus },
    });

    const updated = await db.get('SELECT * FROM emergency_cases WHERE id = ?', [existing.id]);
    return res.json({ emergencyCase: updated });
  } catch (err) {
    return next(err);
  }
});

export default router;
