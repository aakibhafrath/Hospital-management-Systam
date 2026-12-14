import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, nowISO } from '../utils/codes.js';

const router = express.Router();

const createDoctorSchema = z.object({
  fullName: z.string().min(2),
  email: z.string().email(),
  phone: z.string().min(5),
  password: z.string().min(6).optional(),
  departmentId: z.coerce.number().int().positive(),
  specialization: z.string().min(2),
  qualification: z.string().min(2),
  licenseNumber: z.string().min(3),
  experienceYears: z.coerce.number().int().min(0).default(0),
  consultationFee: z.coerce.number().min(0).default(100),
  availabilityStatus: z.enum(['Available', 'In Surgery', 'On Leave', 'Off Duty']).optional(),
  bio: z.string().optional().nullable(),
});

router.get('/', authenticate, authorize('doctors', 'read'), async (req, res, next) => {
  try {
    const search = (req.query.search || '').trim();
    const departmentId = req.query.departmentId || '';
    const availability = req.query.availability || '';

    const conditions = [];
    const params = [];

    if (departmentId) {
      conditions.push('doc.department_id = ?');
      params.push(departmentId);
    }
    if (availability) {
      conditions.push('doc.availability_status = ?');
      params.push(availability);
    }
    if (search) {
      conditions.push(
        '(LOWER(u.full_name) LIKE LOWER(?) OR LOWER(doc.specialization) LIKE LOWER(?) OR LOWER(doc.doctor_code) LIKE LOWER(?))'
      );
      const q = `%${search}%`;
      params.push(q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const doctors = await db.all(
      `SELECT doc.*, u.full_name, u.email, u.phone, d.name AS department_name,
              (SELECT COUNT(*) FROM appointments a WHERE a.doctor_id = doc.id) AS total_appointments,
              (SELECT COUNT(*) FROM opd_visits v WHERE v.doctor_id = doc.id AND v.status = 'Completed') AS completed_opd,
              (SELECT COUNT(*) FROM ipd_admissions adm WHERE adm.doctor_id = doc.id AND adm.status = 'Admitted') AS active_inpatients
       FROM doctors doc
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = doc.department_id
       ${where}
       ORDER BY u.full_name ASC`,
      params
    );

    const schedules = await db.all('SELECT * FROM doctor_schedules ORDER BY day_of_week ASC, start_time ASC');
    const scheduleMap = new Map();
    for (const s of schedules) {
      if (!scheduleMap.has(s.doctor_id)) scheduleMap.set(s.doctor_id, []);
      scheduleMap.get(s.doctor_id).push(s);
    }

    return res.json({
      doctors: doctors.map((d) => ({ ...d, schedules: scheduleMap.get(d.id) || [] })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/performance', authenticate, authorize('doctors', 'read'), async (req, res, next) => {
  try {
    const doc = await db.get(
      `SELECT doc.*, u.full_name, u.email, u.phone, d.name AS department_name
       FROM doctors doc
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = doc.department_id
       WHERE doc.id = ?`,
      [req.params.id]
    );
    if (!doc) return res.status(404).json({ error: 'Doctor not found' });

    const [aptsByStatus, opdCount, ipdCount, labCount, estRevenue] = await Promise.all([
      db.all('SELECT status, COUNT(*) AS count FROM appointments WHERE doctor_id = ? GROUP BY status', [doc.id]),
      db.get('SELECT COUNT(*) AS total, SUM(CASE WHEN status = \'Completed\' THEN 1 ELSE 0 END) AS completed FROM opd_visits WHERE doctor_id = ?', [doc.id]),
      db.get('SELECT COUNT(*) AS total, SUM(CASE WHEN status = \'Admitted\' THEN 1 ELSE 0 END) AS active FROM ipd_admissions WHERE doctor_id = ?', [doc.id]),
      db.get('SELECT COUNT(*) AS total FROM lab_orders WHERE doctor_id = ?', [doc.id]),
      db.get('SELECT COALESCE(SUM(consultation_fee), 0) AS revenue FROM opd_visits WHERE doctor_id = ? AND status = \'Completed\'', [doc.id]),
    ]);

    return res.json({
      doctor: doc,
      performance: {
        appointmentsByStatus: aptsByStatus,
        opdTotal: Number(opdCount?.total || 0),
        opdCompleted: Number(opdCount?.completed || 0),
        ipdTotal: Number(ipdCount?.total || 0),
        ipdActive: Number(ipdCount?.active || 0),
        labOrdersIssued: Number(labCount?.total || 0),
        consultationRevenue: Number(estRevenue?.revenue || 0),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', authenticate, authorize('doctors', 'write'), validateBody(createDoctorSchema), async (req, res, next) => {
  try {
    const b = req.body;
    const dupEmail = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [b.email]);
    if (dupEmail) return res.status(409).json({ error: 'Email already registered' });

    const dupLic = await db.get('SELECT id FROM doctors WHERE license_number = ?', [b.licenseNumber]);
    if (dupLic) return res.status(409).json({ error: 'Medical license number already exists' });

    const role = await db.get("SELECT id FROM roles WHERE slug = 'doctor'");
    const passwordHash = await bcrypt.hash(b.password || 'Doctor@123', 10);
    const doctorCode = await generateCode('DOC', 'doctors', 'doctor_code');

    const createdId = await db.transaction(async (tx) => {
      const userRes = await tx.run(
        `INSERT INTO users (role_id, employee_id, email, password_hash, full_name, phone, status)
         VALUES (?, ?, ?, ?, ?, ?, 'Active')`,
        [role.id, doctorCode, b.email, passwordHash, b.fullName, b.phone]
      );
      const docRes = await tx.run(
        `INSERT INTO doctors (user_id, doctor_code, department_id, specialization, qualification, license_number, experience_years, consultation_fee, availability_status, bio, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
        [
          userRes.lastInsertRowid,
          doctorCode,
          b.departmentId,
          b.specialization,
          b.qualification,
          b.licenseNumber,
          b.experienceYears,
          b.consultationFee,
          b.availabilityStatus || 'Available',
          b.bio || null,
        ]
      );
      for (let dow = 1; dow <= 5; dow += 1) {
        await tx.run(
          `INSERT INTO doctor_schedules (doctor_id, day_of_week, start_time, end_time, slot_duration_minutes, max_patients, is_active)
           VALUES (?, ?, '09:00', '17:00', 30, 16, 1)`,
          [docRes.lastInsertRowid, dow]
        );
      }
      return docRes.lastInsertRowid;
    });

    await recordAuditLog(req, {
      action: 'CREATE_DOCTOR',
      module: 'doctors',
      entityType: 'doctor',
      entityId: createdId,
      details: { doctorCode, fullName: b.fullName },
    });

    const doctor = await db.get(
      `SELECT doc.*, u.full_name, u.email, u.phone, d.name AS department_name
       FROM doctors doc
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = doc.department_id
       WHERE doc.id = ?`,
      [createdId]
    );
    return res.status(201).json({ doctor });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', authenticate, authorize('doctors', 'write'), validateBody(createDoctorSchema.partial()), async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM doctors WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Doctor not found' });

    const b = req.body;
    await db.transaction(async (tx) => {
      if (b.fullName || b.phone || b.email) {
        const user = await tx.get('SELECT * FROM users WHERE id = ?', [existing.user_id]);
        await tx.run('UPDATE users SET full_name = ?, phone = ?, email = ?, updated_at = ? WHERE id = ?', [
          b.fullName ?? user.full_name,
          b.phone ?? user.phone,
          b.email ?? user.email,
          nowISO(),
          existing.user_id,
        ]);
      }
      await tx.run(
        `UPDATE doctors
         SET department_id = ?, specialization = ?, qualification = ?, license_number = ?,
             experience_years = ?, consultation_fee = ?, availability_status = ?, bio = ?, updated_at = ?
         WHERE id = ?`,
        [
          b.departmentId ?? existing.department_id,
          b.specialization ?? existing.specialization,
          b.qualification ?? existing.qualification,
          b.licenseNumber ?? existing.license_number,
          b.experienceYears !== undefined ? b.experienceYears : existing.experience_years,
          b.consultationFee !== undefined ? b.consultationFee : existing.consultation_fee,
          b.availabilityStatus ?? existing.availability_status,
          b.bio !== undefined ? b.bio : existing.bio,
          nowISO(),
          req.params.id,
        ]
      );
    });

    await recordAuditLog(req, {
      action: 'UPDATE_DOCTOR',
      module: 'doctors',
      entityType: 'doctor',
      entityId: req.params.id,
    });
    const updated = await db.get(
      `SELECT doc.*, u.full_name, u.email, u.phone, d.name AS department_name
       FROM doctors doc
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = doc.department_id
       WHERE doc.id = ?`,
      [req.params.id]
    );
    return res.json({ doctor: updated });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id/schedules', authenticate, authorize('doctors', 'write'), async (req, res, next) => {
  try {
    const schedules = Array.isArray(req.body.schedules) ? req.body.schedules : [];
    const doctor = await db.get('SELECT id FROM doctors WHERE id = ?', [req.params.id]);
    if (!doctor) return res.status(404).json({ error: 'Doctor not found' });

    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM doctor_schedules WHERE doctor_id = ?', [doctor.id]);
      for (const s of schedules) {
        await tx.run(
          `INSERT INTO doctor_schedules (doctor_id, day_of_week, start_time, end_time, slot_duration_minutes, max_patients, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            doctor.id,
            Number(s.dayOfWeek ?? s.day_of_week),
            s.startTime || s.start_time || '09:00',
            s.endTime || s.end_time || '17:00',
            Number(s.slotDurationMinutes ?? s.slot_duration_minutes ?? 30),
            Number(s.maxPatients ?? s.max_patients ?? 16),
            s.isActive === false || s.is_active === 0 ? 0 : 1,
          ]
        );
      }
    });

    const saved = await db.all('SELECT * FROM doctor_schedules WHERE doctor_id = ? ORDER BY day_of_week ASC', [doctor.id]);
    return res.json({ schedules: saved });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', authenticate, authorize('doctors', 'write'), async (req, res, next) => {
  try {
    const doc = await db.get('SELECT * FROM doctors WHERE id = ?', [req.params.id]);
    if (!doc) return res.status(404).json({ error: 'Doctor not found' });
    await db.run("UPDATE doctors SET status = 'Inactive', availability_status = 'Off Duty' WHERE id = ?", [doc.id]);
    await db.run("UPDATE users SET status = 'Inactive' WHERE id = ?", [doc.user_id]);
    await recordAuditLog(req, {
      action: 'DEACTIVATE_DOCTOR',
      module: 'doctors',
      entityType: 'doctor',
      entityId: doc.id,
    });
    return res.json({ message: 'Doctor deactivated' });
  } catch (err) {
    return next(err);
  }
});

export default router;
