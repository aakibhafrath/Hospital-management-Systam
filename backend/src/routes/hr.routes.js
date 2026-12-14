import express from 'express';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { decryptSensitive, encryptSensitive, maskValue } from '../utils/crypto.js';
import { generateCode, nowISO, todayISO } from '../utils/codes.js';

const router = express.Router();

const staffSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(5),
  departmentId: z.coerce.number().int().positive().optional().nullable(),
  designation: z.string().min(2),
  employmentType: z.enum(['Full-Time', 'Part-Time', 'Contract']).default('Full-Time'),
  joinDate: z.string().min(4),
  baseSalary: z.coerce.number().min(0),
  bankAccount: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  emergencyContact: z.string().optional().nullable(),
});

router.get('/staff', authenticate, authorize('hr', 'read'), async (req, res, next) => {
  try {
    const search = (req.query.search || '').trim();
    const params = [];
    let where = '';
    if (search) {
      const q = `%${search}%`;
      where =
        'WHERE LOWER(s.first_name) LIKE LOWER(?) OR LOWER(s.last_name) LIKE LOWER(?) OR LOWER(s.staff_code) LIKE LOWER(?) OR LOWER(s.designation) LIKE LOWER(?)';
      params.push(q, q, q, q);
    }

    const rows = await db.all(
      `SELECT s.*, d.name AS department_name
       FROM staff s
       LEFT JOIN departments d ON d.id = s.department_id
       ${where}
       ORDER BY s.id DESC`,
      params
    );

    const canSeeBank = ['super-admin', 'hospital-admin', 'hr-manager', 'accountant'].includes(req.user.roleSlug);
    return res.json({
      staff: rows.map((r) => ({
        ...r,
        bank_account: canSeeBank ? decryptSensitive(r.bank_account_encrypted) : maskValue(decryptSensitive(r.bank_account_encrypted)),
        bank_account_encrypted: undefined,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/staff', authenticate, authorize('hr', 'write'), validateBody(staffSchema), async (req, res, next) => {
  try {
    const b = req.body;
    const dup = await db.get('SELECT id FROM staff WHERE LOWER(email) = LOWER(?)', [b.email]);
    if (dup) return res.status(409).json({ error: 'Staff email already exists' });

    const code = await generateCode('STF', 'staff', 'staff_code');
    const r = await db.run(
      `INSERT INTO staff (staff_code, first_name, last_name, email, phone, department_id, designation, employment_type, join_date, base_salary, bank_account_encrypted, address, emergency_contact, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
      [
        code,
        b.firstName,
        b.lastName,
        b.email,
        b.phone,
        b.departmentId || null,
        b.designation,
        b.employmentType,
        b.joinDate,
        b.baseSalary,
        encryptSensitive(b.bankAccount),
        b.address || null,
        b.emergencyContact || null,
      ]
    );
    await recordAuditLog(req, {
      action: 'CREATE_STAFF',
      module: 'hr',
      entityType: 'staff',
      entityId: r.lastInsertRowid,
      details: { code, name: `${b.firstName} ${b.lastName}` },
    });
    const member = await db.get('SELECT * FROM staff WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ staff: member });
  } catch (err) {
    return next(err);
  }
});

router.put('/staff/:id', authenticate, authorize('hr', 'write'), validateBody(staffSchema.partial()), async (req, res, next) => {
  try {
    const ex = await db.get('SELECT * FROM staff WHERE id = ?', [req.params.id]);
    if (!ex) return res.status(404).json({ error: 'Staff member not found' });
    const b = req.body;
    await db.run(
      `UPDATE staff
       SET first_name = ?, last_name = ?, phone = ?, department_id = ?, designation = ?,
           employment_type = ?, base_salary = ?, bank_account_encrypted = ?, address = ?, emergency_contact = ?, status = ?, updated_at = ?
       WHERE id = ?`,
      [
        b.firstName ?? ex.first_name,
        b.lastName ?? ex.last_name,
        b.phone ?? ex.phone,
        b.departmentId !== undefined ? b.departmentId : ex.department_id,
        b.designation ?? ex.designation,
        b.employmentType ?? ex.employment_type,
        b.baseSalary !== undefined ? b.baseSalary : ex.base_salary,
        b.bankAccount !== undefined ? encryptSensitive(b.bankAccount) : ex.bank_account_encrypted,
        b.address !== undefined ? b.address : ex.address,
        b.emergencyContact !== undefined ? b.emergencyContact : ex.emergency_contact,
        req.body.status ?? ex.status,
        nowISO(),
        ex.id,
      ]
    );
    const updated = await db.get('SELECT * FROM staff WHERE id = ?', [ex.id]);
    return res.json({ staff: updated });
  } catch (err) {
    return next(err);
  }
});

router.get('/attendance', authenticate, authorize('hr', 'read'), async (req, res, next) => {
  try {
    const date = req.query.date || todayISO();
    const rows = await db.all(
      `SELECT sa.*, s.staff_code, s.first_name || ' ' || s.last_name AS staff_name, s.designation
       FROM staff_attendance sa
       JOIN staff s ON s.id = sa.staff_id
       WHERE sa.attendance_date = ?
       ORDER BY sa.id DESC`,
      [date]
    );
    return res.json({ attendance: rows, date });
  } catch (err) {
    return next(err);
  }
});

router.post('/attendance', authenticate, authorize('hr', 'write'), async (req, res, next) => {
  try {
    const { staffId, attendanceDate, checkIn, checkOut, status = 'Present', notes } = req.body;
    if (!staffId) return res.status(400).json({ error: 'staffId is required' });
    const dt = attendanceDate || todayISO();
    const existing = await db.get(
      'SELECT id FROM staff_attendance WHERE staff_id = ? AND attendance_date = ?',
      [staffId, dt]
    );
    if (existing) {
      await db.run(
        `UPDATE staff_attendance SET check_in = ?, check_out = ?, status = ?, notes = ?, marked_by = ? WHERE id = ?`,
        [checkIn || null, checkOut || null, status, notes || null, req.user.id, existing.id]
      );
    } else {
      await db.run(
        `INSERT INTO staff_attendance (staff_id, attendance_date, check_in, check_out, status, notes, marked_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [staffId, dt, checkIn || '09:00', checkOut || null, status, notes || null, req.user.id]
      );
    }
    return res.json({ message: 'Attendance recorded' });
  } catch (err) {
    return next(err);
  }
});

router.get('/shifts', authenticate, authorize('hr', 'read'), async (_req, res, next) => {
  try {
    const shifts = await db.all(
      `SELECT sh.*, s.staff_code, s.first_name || ' ' || s.last_name AS staff_name, s.designation
       FROM staff_shifts sh JOIN staff s ON s.id = sh.staff_id ORDER BY sh.shift_date DESC, sh.id DESC`
    );
    return res.json({ shifts });
  } catch (err) {
    return next(err);
  }
});

router.post('/shifts', authenticate, authorize('hr', 'write'), async (req, res, next) => {
  try {
    const { staffId, shiftName, shiftDate, startTime, endTime, wardOrDept, notes } = req.body;
    if (!staffId || !shiftName || !shiftDate) return res.status(400).json({ error: 'staffId, shiftName and shiftDate required' });
    const r = await db.run(
      `INSERT INTO staff_shifts (staff_id, shift_name, shift_date, start_time, end_time, ward_or_dept, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [staffId, shiftName, shiftDate, startTime || '08:00', endTime || '16:00', wardOrDept || null, notes || null]
    );
    const shift = await db.get('SELECT * FROM staff_shifts WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ shift });
  } catch (err) {
    return next(err);
  }
});

router.get('/leaves', authenticate, authorize('hr', 'read'), async (_req, res, next) => {
  try {
    const leaves = await db.all(
      `SELECT l.*, s.staff_code, s.first_name || ' ' || s.last_name AS staff_name, s.designation
       FROM staff_leaves l JOIN staff s ON s.id = l.staff_id ORDER BY l.id DESC`
    );
    return res.json({ leaves });
  } catch (err) {
    return next(err);
  }
});

router.post('/leaves', authenticate, authorize('hr', 'write'), async (req, res, next) => {
  try {
    const { staffId, leaveType, startDate, endDate, reason } = req.body;
    if (!staffId || !leaveType || !startDate || !endDate || !reason) {
      return res.status(400).json({ error: 'All leave fields are required' });
    }
    const days = Math.max(
      1,
      Math.round((new Date(endDate) - new Date(startDate)) / (1000 * 60 * 60 * 24)) + 1
    );
    const r = await db.run(
      `INSERT INTO staff_leaves (staff_id, leave_type, start_date, end_date, days_count, reason, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Pending')`,
      [staffId, leaveType, startDate, endDate, days, reason]
    );
    const leave = await db.get('SELECT * FROM staff_leaves WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ leave });
  } catch (err) {
    return next(err);
  }
});

router.patch('/leaves/:id/decision', authenticate, authorize('hr', 'write'), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['Approved', 'Rejected'].includes(status)) return res.status(400).json({ error: 'Invalid decision' });
    await db.run('UPDATE staff_leaves SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?', [
      status,
      req.user.id,
      nowISO(),
      req.params.id,
    ]);
    return res.json({ message: `Leave request ${status}` });
  } catch (err) {
    return next(err);
  }
});

router.get('/payroll', authenticate, authorize('hr', 'read'), async (_req, res, next) => {
  try {
    const payroll = await db.all(
      `SELECT pr.*, s.staff_code, s.first_name || ' ' || s.last_name AS staff_name, s.designation
       FROM payroll pr JOIN staff s ON s.id = pr.staff_id ORDER BY pr.id DESC`
    );
    return res.json({ payroll });
  } catch (err) {
    return next(err);
  }
});

router.post('/payroll', authenticate, authorize('hr', 'write'), async (req, res, next) => {
  try {
    const { staffId, payMonth, payYear, allowances = 0, overtimePay = 0, deductions = 0 } = req.body;
    const member = await db.get('SELECT * FROM staff WHERE id = ?', [staffId]);
    if (!member) return res.status(404).json({ error: 'Staff member not found' });

    const code = await generateCode('PAYRL', 'payroll', 'payroll_code');
    const base = Number(member.base_salary);
    const net = Number((base + Number(allowances) + Number(overtimePay) - Number(deductions)).toFixed(2));
    const r = await db.run(
      `INSERT INTO payroll (payroll_code, staff_id, pay_month, pay_year, base_salary, allowances, overtime_pay, deductions, net_salary, payment_status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`,
      [code, staffId, Number(payMonth), Number(payYear), base, Number(allowances), Number(overtimePay), Number(deductions), net, req.user.id]
    );
    const row = await db.get('SELECT * FROM payroll WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ payroll: row });
  } catch (err) {
    return next(err);
  }
});

router.post('/payroll/:id/pay', authenticate, authorize('hr', 'write'), async (req, res, next) => {
  try {
    const pr = await db.get(
      `SELECT pr.*, s.first_name || ' ' || s.last_name AS staff_name
       FROM payroll pr JOIN staff s ON s.id = pr.staff_id WHERE pr.id = ?`,
      [req.params.id]
    );
    if (!pr) return res.status(404).json({ error: 'Payroll record not found' });
    if (pr.payment_status === 'Paid') return res.status(400).json({ error: 'Payroll already paid' });

    const today = todayISO();
    const finCode = await generateCode('FIN', 'financial_transactions', 'transaction_code');

    await db.transaction(async (tx) => {
      await tx.run("UPDATE payroll SET payment_status = 'Paid', payment_date = ? WHERE id = ?", [today, pr.id]);
      await tx.run(
        `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, reference_type, reference_id, created_by)
         VALUES (?, 'Expense', 'Staff Payroll', ?, ?, ?, 'Bank Transfer', 'payroll', ?, ?)`,
        [finCode, `Salary ${pr.payroll_code} - ${pr.staff_name} (${pr.pay_month}/${pr.pay_year})`, pr.net_salary, today, pr.id, req.user.id]
      );
    });
    return res.json({ message: 'Payroll disbursed and logged to finance' });
  } catch (err) {
    return next(err);
  }
});

export default router;
