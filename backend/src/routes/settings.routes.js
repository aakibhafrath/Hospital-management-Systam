import express from 'express';
import bcrypt from 'bcryptjs';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { recordAuditLog } from '../middleware/audit.js';
import { upload } from '../middleware/upload.js';
import { nowISO } from '../utils/codes.js';

const router = express.Router();

router.get('/hospital', async (_req, res, next) => {
  try {
    const settings = await db.get('SELECT * FROM hospital_settings LIMIT 1');
    return res.json({ settings });
  } catch (err) {
    return next(err);
  }
});

router.put('/hospital', authenticate, authorize('settings', 'write'), async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM hospital_settings LIMIT 1');
    const b = req.body;
    await db.run(
      `UPDATE hospital_settings
       SET hospital_name = ?, tagline = ?, address = ?, city = ?, country = ?, phone = ?, email = ?, website = ?,
           currency_code = ?, currency_symbol = ?, timezone = ?, tax_rate_default = ?, appointment_slot_minutes = ?,
           session_timeout_minutes = ?, updated_at = ?
       WHERE id = ?`,
      [
        b.hospitalName ?? existing.hospital_name,
        b.tagline !== undefined ? b.tagline : existing.tagline,
        b.address !== undefined ? b.address : existing.address,
        b.city !== undefined ? b.city : existing.city,
        b.country !== undefined ? b.country : existing.country,
        b.phone !== undefined ? b.phone : existing.phone,
        b.email !== undefined ? b.email : existing.email,
        b.website !== undefined ? b.website : existing.website,
        b.currencyCode ?? existing.currency_code,
        b.currencySymbol ?? existing.currency_symbol,
        b.timezone ?? existing.timezone,
        b.taxRateDefault !== undefined ? Number(b.taxRateDefault) : existing.tax_rate_default,
        b.appointmentSlotMinutes !== undefined ? Number(b.appointmentSlotMinutes) : existing.appointment_slot_minutes,
        b.sessionTimeoutMinutes !== undefined ? Number(b.sessionTimeoutMinutes) : existing.session_timeout_minutes,
        nowISO(),
        existing.id,
      ]
    );
    await recordAuditLog(req, { action: 'UPDATE_HOSPITAL_SETTINGS', module: 'settings', entityType: 'hospital_settings', entityId: existing.id });
    const updated = await db.get('SELECT * FROM hospital_settings LIMIT 1');
    return res.json({ settings: updated });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/hospital/logo',
  authenticate,
  authorize('settings', 'write'),
  (req, _res, next) => {
    req.uploadSubdir = 'logos';
    next();
  },
  upload.single('logo'),
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'Logo image required' });
      const url = `/uploads/logos/${req.file.filename}`;
      await db.run('UPDATE hospital_settings SET logo_url = ?, updated_at = ?', [url, nowISO()]);
      return res.json({ logoUrl: url });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/users', authenticate, authorize('settings', 'read'), async (_req, res, next) => {
  try {
    const [users, roles] = await Promise.all([
      db.all(
        `SELECT u.id, u.employee_id, u.email, u.full_name, u.phone, u.status, u.last_login, u.role_id,
                r.name AS role_name, r.slug AS role_slug
         FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.id ASC`
      ),
      db.all('SELECT * FROM roles ORDER BY id ASC'),
    ]);
    return res.json({ users, roles });
  } catch (err) {
    return next(err);
  }
});

router.post('/users', authenticate, authorize('settings', 'write'), async (req, res, next) => {
  try {
    const { fullName, email, phone, password, roleId, employeeId } = req.body;
    if (!fullName || !email || !roleId) return res.status(400).json({ error: 'fullName, email, and roleId are required' });
    const dup = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email]);
    if (dup) return res.status(409).json({ error: 'Email already exists' });

    const hash = await bcrypt.hash(password || 'MedCore@123', 10);
    const r = await db.run(
      `INSERT INTO users (role_id, employee_id, email, password_hash, full_name, phone, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Active')`,
      [Number(roleId), employeeId || null, email, hash, fullName, phone || null]
    );
    await recordAuditLog(req, { action: 'CREATE_USER', module: 'settings', entityType: 'user', entityId: r.lastInsertRowid, details: { email } });
    const user = await db.get('SELECT id, employee_id, email, full_name, phone, status, role_id FROM users WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ user });
  } catch (err) {
    return next(err);
  }
});

router.patch('/users/:id', authenticate, authorize('settings', 'write'), async (req, res, next) => {
  try {
    const ex = await db.get('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!ex) return res.status(404).json({ error: 'User not found' });
    const { roleId, status, fullName, phone, resetPassword } = req.body;
    let hash = ex.password_hash;
    let tv = ex.token_version;
    if (resetPassword) {
      hash = await bcrypt.hash(resetPassword, 10);
      tv += 1;
    }
    if (status && status !== 'Active') tv += 1;

    await db.run(
      `UPDATE users SET role_id = ?, status = ?, full_name = ?, phone = ?, password_hash = ?, token_version = ?, updated_at = ? WHERE id = ?`,
      [roleId ?? ex.role_id, status ?? ex.status, fullName ?? ex.full_name, phone ?? ex.phone, hash, tv, nowISO(), ex.id]
    );
    await recordAuditLog(req, { action: 'UPDATE_USER', module: 'settings', entityType: 'user', entityId: ex.id });
    return res.json({ message: 'User updated' });
  } catch (err) {
    return next(err);
  }
});

router.put('/roles/:id/permissions', authenticate, authorize('settings', 'write'), async (req, res, next) => {
  try {
    const role = await db.get('SELECT * FROM roles WHERE id = ?', [req.params.id]);
    if (!role) return res.status(404).json({ error: 'Role not found' });
    const permissions = Array.isArray(req.body.permissions) ? req.body.permissions : [];
    await db.run('UPDATE roles SET permissions_json = ? WHERE id = ?', [JSON.stringify(permissions), role.id]);
    await recordAuditLog(req, { action: 'UPDATE_ROLE_PERMISSIONS', module: 'settings', entityType: 'role', entityId: role.id });
    return res.json({ message: 'Role permissions updated' });
  } catch (err) {
    return next(err);
  }
});

router.get('/audit-logs', authenticate, authorize('settings', 'read'), async (req, res, next) => {
  try {
    const moduleFilter = req.query.module || '';
    const params = [];
    let where = '';
    if (moduleFilter && moduleFilter !== 'all') {
      where = 'WHERE module = ?';
      params.push(moduleFilter);
    }
    const logs = await db.all(`SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT 150`, params);
    return res.json({ logs });
  } catch (err) {
    return next(err);
  }
});

router.get('/backup', authenticate, authorize('settings', 'read'), async (req, res, next) => {
  try {
    const tables = [
      'hospital_settings',
      'roles',
      'departments',
      'patients',
      'doctors',
      'appointments',
      'opd_visits',
      'wards',
      'beds',
      'ipd_admissions',
      'emergency_cases',
      'medicines',
      'lab_tests',
      'lab_orders',
      'invoices',
      'payments',
      'financial_transactions',
      'staff',
      'inventory_items',
    ];
    const snapshot = { exportedAt: new Date().toISOString(), exportedBy: req.user.email, tables: {} };
    for (const tbl of tables) {
      snapshot.tables[tbl] = await db.all(`SELECT * FROM ${tbl}`);
    }
    await recordAuditLog(req, { action: 'DATABASE_BACKUP_EXPORT', module: 'settings', entityType: 'database' });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="hms-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    return res.send(JSON.stringify(snapshot, null, 2));
  } catch (err) {
    return next(err);
  }
});

router.post('/restore', authenticate, authorize('settings', 'write'), async (req, res, next) => {
  try {
    const { backup } = req.body;
    if (!backup || !backup.tables) {
      return res.status(400).json({ error: 'Invalid backup JSON payload' });
    }
    await recordAuditLog(req, {
      action: 'DATABASE_RESTORE_VALIDATED',
      module: 'settings',
      entityType: 'database',
      details: { tableCount: Object.keys(backup.tables).length },
    });
    return res.json({
      message: 'Backup snapshot validated successfully',
      tablesVerified: Object.keys(backup.tables).length,
      exportedAt: backup.exportedAt,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
