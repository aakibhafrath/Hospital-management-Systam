import express from 'express';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, nowISO } from '../utils/codes.js';
import { createNotification } from '../utils/notify.js';

const router = express.Router();

function timeToMinutes(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(mins) {
  const h = String(Math.floor(mins / 60)).padStart(2, '0');
  const m = String(mins % 60).padStart(2, '0');
  return `${h}:${m}`;
}

const createAptSchema = z.object({
  patientId: z.coerce.number().int().positive(),
  doctorId: z.coerce.number().int().positive(),
  departmentId: z.coerce.number().int().positive().optional(),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Start time must be HH:MM'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  type: z.enum(['OPD', 'Follow-up', 'Consultation', 'Emergency']).default('OPD'),
  reason: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

router.get('/', authenticate, authorize('appointments', 'read'), async (req, res, next) => {
  try {
    const { doctorId, patientId, date, status, search } = req.query;
    const conditions = [];
    const params = [];

    if (req.user.roleSlug === 'patient' && req.user.patientId) {
      conditions.push('a.patient_id = ?');
      params.push(req.user.patientId);
    } else if (req.user.roleSlug === 'doctor' && req.user.doctorId && req.query.mine === 'true') {
      conditions.push('a.doctor_id = ?');
      params.push(req.user.doctorId);
    }

    if (doctorId) {
      conditions.push('a.doctor_id = ?');
      params.push(doctorId);
    }
    if (patientId) {
      conditions.push('a.patient_id = ?');
      params.push(patientId);
    }
    if (date) {
      conditions.push('a.appointment_date = ?');
      params.push(date);
    }
    if (status && status !== 'all') {
      conditions.push('a.status = ?');
      params.push(status);
    }
    if (search) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(LOWER(a.appointment_code) LIKE LOWER(?) OR LOWER(p.first_name) LIKE LOWER(?) OR LOWER(p.last_name) LIKE LOWER(?) OR LOWER(u.full_name) LIKE LOWER(?))'
      );
      params.push(q, q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db.all(
      `SELECT a.*,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name, p.phone AS patient_phone,
              u.full_name AS doctor_name, doc.specialization, doc.consultation_fee,
              d.name AS department_name
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       JOIN doctors doc ON doc.id = a.doctor_id
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = a.department_id
       ${where}
       ORDER BY a.appointment_date DESC, a.start_time ASC`,
      params
    );
    return res.json({ appointments: rows });
  } catch (err) {
    return next(err);
  }
});

router.get('/slots', authenticate, authorize('appointments', 'read'), async (req, res, next) => {
  try {
    const { doctorId, date } = req.query;
    if (!doctorId || !date) {
      return res.status(400).json({ error: 'doctorId and date are required' });
    }
    const dayOfWeek = new Date(`${date}T12:00:00`).getDay(); // 0=Sun..6=Sat
    const schedule = await db.get(
      `SELECT * FROM doctor_schedules WHERE doctor_id = ? AND day_of_week = ? AND is_active = 1`,
      [doctorId, dayOfWeek]
    );

    const startMin = timeToMinutes(schedule?.start_time || '09:00');
    const endMin = timeToMinutes(schedule?.end_time || '17:00');
    const step = Number(schedule?.slot_duration_minutes || 30);

    const booked = await db.all(
      `SELECT start_time, end_time FROM appointments
       WHERE doctor_id = ? AND appointment_date = ? AND status NOT IN ('Cancelled', 'No Show')`,
      [doctorId, date]
    );

    const slots = [];
    for (let m = startMin; m + step <= endMin; m += step) {
      const slotStart = minutesToTime(m);
      const slotEnd = minutesToTime(m + step);
      const conflict = booked.some((b) => {
        const bStart = timeToMinutes(b.start_time);
        const bEnd = timeToMinutes(b.end_time);
        return m < bEnd && m + step > bStart;
      });
      slots.push({
        startTime: slotStart,
        endTime: slotEnd,
        available: !conflict && Boolean(schedule || dayOfWeek !== 0),
        booked: conflict,
      });
    }

    return res.json({
      date,
      doctorId: Number(doctorId),
      hasSchedule: Boolean(schedule),
      slots,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', authenticate, authorize('appointments', 'write'), validateBody(createAptSchema), async (req, res, next) => {
  try {
    const b = req.body;
    const doctor = await db.get(
      `SELECT doc.*, u.full_name, u.id AS doc_user_id FROM doctors doc JOIN users u ON u.id = doc.user_id WHERE doc.id = ?`,
      [b.doctorId]
    );
    if (!doctor) return res.status(404).json({ error: 'Doctor not found' });

    const patient = await db.get('SELECT * FROM patients WHERE id = ?', [b.patientId]);
    if (!patient) return res.status(404).json({ error: 'Patient not found' });

    const startMin = timeToMinutes(b.startTime);
    const endTime = b.endTime || minutesToTime(startMin + 30);
    const endMin = timeToMinutes(endTime);
    if (endMin <= startMin) {
      return res.status(400).json({ error: 'End time must be after start time' });
    }

    const code = await generateCode('APT', 'appointments', 'appointment_code');

    const createdId = await db.transaction(async (tx) => {
      // Prevent double booking for doctor on same date & overlapping time
      const existing = await tx.all(
        `SELECT id, start_time, end_time FROM appointments
         WHERE doctor_id = ? AND appointment_date = ? AND status NOT IN ('Cancelled', 'No Show')`,
        [b.doctorId, b.appointmentDate]
      );
      const overlap = existing.find((e) => {
        const es = timeToMinutes(e.start_time);
        const ee = timeToMinutes(e.end_time);
        return startMin < ee && endMin > es;
      });
      if (overlap) {
        const err = new Error(
          `Double-booking prevented: Dr. ${doctor.full_name} already has an appointment from ${overlap.start_time} to ${overlap.end_time} on ${b.appointmentDate}.`
        );
        err.status = 409;
        throw err;
      }

      const resInsert = await tx.run(
        `INSERT INTO appointments
         (appointment_code, patient_id, doctor_id, department_id, appointment_date, start_time, end_time, type, status, reason, notes, notification_sent, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled', ?, ?, 1, ?)`,
        [
          code,
          b.patientId,
          b.doctorId,
          b.departmentId || doctor.department_id,
          b.appointmentDate,
          b.startTime,
          endTime,
          b.type,
          b.reason || null,
          b.notes || null,
          req.user.id,
        ]
      );
      return resInsert.lastInsertRowid;
    });

    await createNotification({
      userId: doctor.doc_user_id,
      type: 'Appointment',
      title: `New Appointment ${code}`,
      message: `${patient.first_name} ${patient.last_name} scheduled for ${b.appointmentDate} at ${b.startTime}.`,
      link: '/appointments',
    });

    await recordAuditLog(req, {
      action: 'CREATE_APPOINTMENT',
      module: 'appointments',
      entityType: 'appointment',
      entityId: createdId,
      details: { code, doctorId: b.doctorId, date: b.appointmentDate, startTime: b.startTime },
    });

    const created = await db.get(
      `SELECT a.*, p.first_name || ' ' || p.last_name AS patient_name, u.full_name AS doctor_name, d.name AS department_name
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       JOIN doctors doc ON doc.id = a.doctor_id
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = a.department_id
       WHERE a.id = ?`,
      [createdId]
    );
    return res.status(201).json({ appointment: created });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/reschedule', authenticate, authorize('appointments', 'write'), async (req, res, next) => {
  try {
    const existingApt = await db.get('SELECT * FROM appointments WHERE id = ?', [req.params.id]);
    if (!existingApt) return res.status(404).json({ error: 'Appointment not found' });

    const appointmentDate = req.body.appointmentDate || existingApt.appointment_date;
    const startTime = req.body.startTime || existingApt.start_time;
    const startMin = timeToMinutes(startTime);
    const endTime = req.body.endTime || minutesToTime(startMin + 30);
    const endMin = timeToMinutes(endTime);
    const doctorId = Number(req.body.doctorId || existingApt.doctor_id);

    await db.transaction(async (tx) => {
      const others = await tx.all(
        `SELECT id, start_time, end_time FROM appointments
         WHERE doctor_id = ? AND appointment_date = ? AND id != ? AND status NOT IN ('Cancelled', 'No Show')`,
        [doctorId, appointmentDate, existingApt.id]
      );
      const conflict = others.find((o) => startMin < timeToMinutes(o.end_time) && endMin > timeToMinutes(o.start_time));
      if (conflict) {
        const err = new Error(`Slot conflict: Doctor already booked ${conflict.start_time}-${conflict.end_time}`);
        err.status = 409;
        throw err;
      }

      await tx.run(
        `UPDATE appointments
         SET doctor_id = ?, appointment_date = ?, start_time = ?, end_time = ?, status = 'Scheduled', notes = ?, updated_at = ?
         WHERE id = ?`,
        [doctorId, appointmentDate, startTime, endTime, req.body.notes ?? existingApt.notes, nowISO(), existingApt.id]
      );
    });

    await recordAuditLog(req, {
      action: 'RESCHEDULE_APPOINTMENT',
      module: 'appointments',
      entityType: 'appointment',
      entityId: existingApt.id,
      details: { appointmentDate, startTime },
    });

    const updated = await db.get('SELECT * FROM appointments WHERE id = ?', [existingApt.id]);
    return res.json({ appointment: updated });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', authenticate, authorize('appointments', 'write'), async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowed = ['Scheduled', 'Confirmed', 'In Progress', 'Completed', 'Cancelled', 'No Show'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid appointment status' });
    }
    const apt = await db.get('SELECT * FROM appointments WHERE id = ?', [req.params.id]);
    if (!apt) return res.status(404).json({ error: 'Appointment not found' });

    await db.run('UPDATE appointments SET status = ?, updated_at = ? WHERE id = ?', [status, nowISO(), apt.id]);
    await recordAuditLog(req, {
      action: `APPOINTMENT_${status.toUpperCase().replace(/\s+/g, '_')}`,
      module: 'appointments',
      entityType: 'appointment',
      entityId: apt.id,
    });
    return res.json({ message: `Appointment updated to ${status}`, status });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/remind', authenticate, authorize('appointments', 'write'), async (req, res, next) => {
  try {
    const apt = await db.get(
      `SELECT a.*, p.first_name || ' ' || p.last_name AS patient_name, p.user_id AS patient_user_id
       FROM appointments a JOIN patients p ON p.id = a.patient_id WHERE a.id = ?`,
      [req.params.id]
    );
    if (!apt) return res.status(404).json({ error: 'Appointment not found' });

    await db.run('UPDATE appointments SET notification_sent = 1 WHERE id = ?', [apt.id]);
    await createNotification({
      userId: apt.patient_user_id || null,
      targetRole: 'receptionist',
      type: 'Appointment',
      title: `Appointment Reminder Sent (${apt.appointment_code})`,
      message: `Reminder dispatched to ${apt.patient_name} for ${apt.appointment_date} at ${apt.start_time}.`,
      link: '/appointments',
    });
    return res.json({ message: 'Appointment reminder logged & notification sent' });
  } catch (err) {
    return next(err);
  }
});

export default router;
