import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { upload } from '../middleware/upload.js';
import { decryptSensitive, encryptSensitive, maskValue } from '../utils/crypto.js';
import { generateCode, nowISO } from '../utils/codes.js';

const router = express.Router();

const patientSchema = z.object({
  firstName: z.string().min(1, 'First name is required'),
  lastName: z.string().min(1, 'Last name is required'),
  dateOfBirth: z.string().min(4, 'Date of birth is required'),
  gender: z.enum(['Male', 'Female', 'Other']),
  bloodGroup: z.string().optional().nullable(),
  phone: z.string().min(5, 'Phone is required'),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  address: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  emergencyContactName: z.string().optional().nullable(),
  emergencyContactPhone: z.string().optional().nullable(),
  emergencyContactRelation: z.string().optional().nullable(),
  insuranceProvider: z.string().optional().nullable(),
  insurancePolicyNumber: z.string().optional().nullable(),
  nationalId: z.string().optional().nullable(),
  allergies: z.string().optional().nullable(),
  chronicConditions: z.string().optional().nullable(),
  medicalHistory: z.string().optional().nullable(),
});

function formatPatientRow(p, roleSlug) {
  const canViewFullPii = ['super-admin', 'hospital-admin', 'receptionist', 'accountant'].includes(roleSlug);
  const rawNid = decryptSensitive(p.national_id_encrypted);
  const rawPol = decryptSensitive(p.insurance_policy_encrypted);
  return {
    ...p,
    national_id: canViewFullPii ? rawNid : maskValue(rawNid),
    insurance_policy_number: canViewFullPii ? rawPol : maskValue(rawPol),
    national_id_encrypted: undefined,
    insurance_policy_encrypted: undefined,
  };
}

router.get('/', authenticate, authorize('patients', 'read'), async (req, res, next) => {
  try {
    const search = (req.query.search || '').trim();
    const status = req.query.status || 'active';
    const gender = req.query.gender || '';
    const bloodGroup = req.query.bloodGroup || '';
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const offset = (page - 1) * limit;

    const conditions = [];
    const params = [];

    if (req.user.roleSlug === 'patient' && req.user.patientId) {
      conditions.push('id = ?');
      params.push(req.user.patientId);
    }
    if (status && status !== 'all') {
      conditions.push('status = ?');
      params.push(status);
    }
    if (gender) {
      conditions.push('gender = ?');
      params.push(gender);
    }
    if (bloodGroup) {
      conditions.push('blood_group = ?');
      params.push(bloodGroup);
    }
    if (search) {
      conditions.push(
        '(LOWER(first_name) LIKE LOWER(?) OR LOWER(last_name) LIKE LOWER(?) OR LOWER(patient_code) LIKE LOWER(?) OR phone LIKE ? OR LOWER(COALESCE(email, \'\')) LIKE LOWER(?))'
      );
      const q = `%${search}%`;
      params.push(q, q, q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = await db.get(`SELECT COUNT(*) AS cnt FROM patients ${where}`, params);
    const rows = await db.all(
      `SELECT * FROM patients ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.json({
      patients: rows.map((r) => formatPatientRow(r, req.user.roleSlug)),
      pagination: {
        total: Number(totalRow?.cnt || 0),
        page,
        limit,
        totalPages: Math.ceil(Number(totalRow?.cnt || 0) / limit) || 1,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', authenticate, authorize('patients', 'read'), async (req, res, next) => {
  try {
    if (req.user.roleSlug === 'patient' && Number(req.params.id) !== Number(req.user.patientId)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const patient = await db.get('SELECT * FROM patients WHERE id = ?', [req.params.id]);
    if (!patient) return res.status(404).json({ error: 'Patient not found' });

    const [appointments, opdVisits, ipdAdmissions, prescriptions, labOrders, invoices, documents] =
      await Promise.all([
        db.all(
          `SELECT a.*, u.full_name AS doctor_name, d.name AS department_name
           FROM appointments a
           JOIN doctors doc ON doc.id = a.doctor_id
           JOIN users u ON u.id = doc.user_id
           JOIN departments d ON d.id = a.department_id
           WHERE a.patient_id = ? ORDER BY a.appointment_date DESC, a.start_time DESC`,
          [patient.id]
        ),
        db.all(
          `SELECT v.*, u.full_name AS doctor_name, d.name AS department_name
           FROM opd_visits v
           JOIN doctors doc ON doc.id = v.doctor_id
           JOIN users u ON u.id = doc.user_id
           JOIN departments d ON d.id = v.department_id
           WHERE v.patient_id = ? ORDER BY v.visit_date DESC, v.id DESC`,
          [patient.id]
        ),
        db.all(
          `SELECT adm.*, u.full_name AS doctor_name, w.name AS ward_name, b.bed_number
           FROM ipd_admissions adm
           JOIN doctors doc ON doc.id = adm.doctor_id
           JOIN users u ON u.id = doc.user_id
           JOIN wards w ON w.id = adm.ward_id
           JOIN beds b ON b.id = adm.bed_id
           WHERE adm.patient_id = ? ORDER BY adm.id DESC`,
          [patient.id]
        ),
        db.all(
          `SELECT rx.*, u.full_name AS doctor_name
           FROM prescriptions rx
           JOIN doctors doc ON doc.id = rx.doctor_id
           JOIN users u ON u.id = doc.user_id
           WHERE rx.patient_id = ? ORDER BY rx.id DESC`,
          [patient.id]
        ),
        db.all(
          `SELECT lo.*, lt.name AS test_name, lt.normal_range, lt.unit
           FROM lab_orders lo
           JOIN lab_tests lt ON lt.id = lo.lab_test_id
           WHERE lo.patient_id = ? ORDER BY lo.id DESC`,
          [patient.id]
        ),
        db.all('SELECT * FROM invoices WHERE patient_id = ? ORDER BY id DESC', [patient.id]),
        db.all(
          `SELECT pd.*, u.full_name AS uploaded_by_name
           FROM patient_documents pd
           LEFT JOIN users u ON u.id = pd.uploaded_by
           WHERE pd.patient_id = ? ORDER BY pd.id DESC`,
          [patient.id]
        ),
      ]);

    return res.json({
      patient: formatPatientRow(patient, req.user.roleSlug),
      appointments,
      opdVisits,
      ipdAdmissions,
      prescriptions,
      labOrders,
      invoices,
      documents,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', authenticate, authorize('patients', 'write'), validateBody(patientSchema), async (req, res, next) => {
  try {
    const b = req.body;
    const patientCode = await generateCode('PAT', 'patients', 'patient_code');
    const result = await db.run(
      `INSERT INTO patients
       (patient_code, first_name, last_name, date_of_birth, gender, blood_group, phone, email, address, city,
        emergency_contact_name, emergency_contact_phone, emergency_contact_relation, insurance_provider,
        insurance_policy_encrypted, national_id_encrypted, allergies, chronic_conditions, medical_history, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      [
        patientCode,
        b.firstName,
        b.lastName,
        b.dateOfBirth,
        b.gender,
        b.bloodGroup || null,
        b.phone,
        b.email || null,
        b.address || null,
        b.city || null,
        b.emergencyContactName || null,
        b.emergencyContactPhone || null,
        b.emergencyContactRelation || null,
        b.insuranceProvider || null,
        encryptSensitive(b.insurancePolicyNumber),
        encryptSensitive(b.nationalId),
        b.allergies || null,
        b.chronicConditions || null,
        b.medicalHistory || null,
      ]
    );
    await recordAuditLog(req, {
      action: 'CREATE_PATIENT',
      module: 'patients',
      entityType: 'patient',
      entityId: result.lastInsertRowid,
      details: { patientCode, name: `${b.firstName} ${b.lastName}` },
    });
    const created = await db.get('SELECT * FROM patients WHERE id = ?', [result.lastInsertRowid]);
    return res.status(201).json({ patient: formatPatientRow(created, req.user.roleSlug) });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', authenticate, authorize('patients', 'write'), validateBody(patientSchema.partial()), async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM patients WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Patient not found' });

    const b = req.body;
    await db.run(
      `UPDATE patients
       SET first_name = ?, last_name = ?, date_of_birth = ?, gender = ?, blood_group = ?, phone = ?, email = ?,
           address = ?, city = ?, emergency_contact_name = ?, emergency_contact_phone = ?, emergency_contact_relation = ?,
           insurance_provider = ?, insurance_policy_encrypted = ?, national_id_encrypted = ?,
           allergies = ?, chronic_conditions = ?, medical_history = ?, updated_at = ?
       WHERE id = ?`,
      [
        b.firstName ?? existing.first_name,
        b.lastName ?? existing.last_name,
        b.dateOfBirth ?? existing.date_of_birth,
        b.gender ?? existing.gender,
        b.bloodGroup !== undefined ? b.bloodGroup : existing.blood_group,
        b.phone ?? existing.phone,
        b.email !== undefined ? b.email : existing.email,
        b.address !== undefined ? b.address : existing.address,
        b.city !== undefined ? b.city : existing.city,
        b.emergencyContactName !== undefined ? b.emergencyContactName : existing.emergency_contact_name,
        b.emergencyContactPhone !== undefined ? b.emergencyContactPhone : existing.emergency_contact_phone,
        b.emergencyContactRelation !== undefined ? b.emergencyContactRelation : existing.emergency_contact_relation,
        b.insuranceProvider !== undefined ? b.insuranceProvider : existing.insurance_provider,
        b.insurancePolicyNumber !== undefined
          ? encryptSensitive(b.insurancePolicyNumber)
          : existing.insurance_policy_encrypted,
        b.nationalId !== undefined ? encryptSensitive(b.nationalId) : existing.national_id_encrypted,
        b.allergies !== undefined ? b.allergies : existing.allergies,
        b.chronicConditions !== undefined ? b.chronicConditions : existing.chronic_conditions,
        b.medicalHistory !== undefined ? b.medicalHistory : existing.medical_history,
        nowISO(),
        req.params.id,
      ]
    );
    await recordAuditLog(req, {
      action: 'UPDATE_PATIENT',
      module: 'patients',
      entityType: 'patient',
      entityId: req.params.id,
    });
    const updated = await db.get('SELECT * FROM patients WHERE id = ?', [req.params.id]);
    return res.json({ patient: formatPatientRow(updated, req.user.roleSlug) });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/archive', authenticate, authorize('patients', 'write'), async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM patients WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Patient not found' });
    const nextStatus = existing.status === 'archived' ? 'active' : 'archived';
    await db.run('UPDATE patients SET status = ?, updated_at = ? WHERE id = ?', [nextStatus, nowISO(), req.params.id]);
    await recordAuditLog(req, {
      action: nextStatus === 'archived' ? 'ARCHIVE_PATIENT' : 'RESTORE_PATIENT',
      module: 'patients',
      entityType: 'patient',
      entityId: req.params.id,
    });
    return res.json({ message: `Patient ${nextStatus}`, status: nextStatus });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', authenticate, authorize('patients', 'write'), async (req, res, next) => {
  try {
    const existing = await db.get('SELECT id, patient_code FROM patients WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Patient not found' });
    await db.run('DELETE FROM patients WHERE id = ?', [req.params.id]);
    await recordAuditLog(req, {
      action: 'DELETE_PATIENT',
      module: 'patients',
      entityType: 'patient',
      entityId: req.params.id,
      details: { patientCode: existing.patient_code },
    });
    return res.json({ message: 'Patient record permanently deleted' });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/:id/documents',
  authenticate,
  authorize('patients', 'write'),
  (req, _res, next) => {
    req.uploadSubdir = 'patient-docs';
    next();
  },
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'Document file is required' });
      const patient = await db.get('SELECT id FROM patients WHERE id = ?', [req.params.id]);
      if (!patient) return res.status(404).json({ error: 'Patient not found' });

      const title = req.body.title || req.file.originalname;
      const docType = req.body.documentType || 'Medical Report';
      const relPath = `patient-docs/${req.file.filename}`;

      const result = await db.run(
        `INSERT INTO patient_documents (patient_id, uploaded_by, title, document_type, file_name, file_path, mime_type, file_size, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          patient.id,
          req.user.id,
          title,
          docType,
          req.file.originalname,
          relPath,
          req.file.mimetype,
          req.file.size,
          req.body.notes || null,
        ]
      );
      await recordAuditLog(req, {
        action: 'UPLOAD_PATIENT_DOCUMENT',
        module: 'patients',
        entityType: 'patient_document',
        entityId: result.lastInsertRowid,
      });
      const doc = await db.get('SELECT * FROM patient_documents WHERE id = ?', [result.lastInsertRowid]);
      return res.status(201).json({ document: doc });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/:id/documents/:docId/download', authenticate, authorize('patients', 'read'), async (req, res, next) => {
  try {
    const doc = await db.get('SELECT * FROM patient_documents WHERE id = ? AND patient_id = ?', [
      req.params.docId,
      req.params.id,
    ]);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    const fullPath = path.resolve(process.cwd(), 'uploads', doc.file_path);
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File missing on server' });
    return res.download(fullPath, doc.file_name);
  } catch (err) {
    return next(err);
  }
});

export default router;
