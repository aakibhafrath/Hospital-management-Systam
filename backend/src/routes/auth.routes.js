import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import db from '../db/index.js';
import { env } from '../config/env.js';
import { authenticate } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { nowISO } from '../utils/codes.js';

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes.' },
});

const loginSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z.string().min(4, 'Password is required'),
});

router.post('/login', loginLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await db.get(
      `SELECT u.*, r.name AS role_name, r.slug AS role_slug, r.permissions_json
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE LOWER(u.email) = LOWER(?)`,
      [email]
    );

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (user.status !== 'Active') {
      return res.status(403).json({ error: 'Account is inactive. Contact Hospital Admin.' });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      await recordAuditLog(req, {
        action: 'LOGIN_FAILED',
        module: 'auth',
        entityType: 'user',
        entityId: user.id,
        details: { email },
      });
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    await db.run('UPDATE users SET last_login = ? WHERE id = ?', [nowISO(), user.id]);

    const settings = await db.get('SELECT session_timeout_minutes FROM hospital_settings LIMIT 1');
    const timeoutMin = Number(settings?.session_timeout_minutes || 480);

    const token = jwt.sign(
      {
        sub: user.id,
        role: user.role_slug,
        tv: user.token_version,
      },
      env.jwtSecret,
      { expiresIn: `${timeoutMin}m` }
    );

    let permissions = [];
    try {
      permissions = JSON.parse(user.permissions_json || '[]');
    } catch {
      permissions = [];
    }

    const doctor = await db.get('SELECT id, department_id FROM doctors WHERE user_id = ?', [user.id]);
    const patient = await db.get('SELECT id, patient_code FROM patients WHERE user_id = ?', [user.id]);

    req.user = { id: user.id, email: user.email, roleName: user.role_name };
    await recordAuditLog(req, {
      action: 'LOGIN_SUCCESS',
      module: 'auth',
      entityType: 'user',
      entityId: user.id,
    });

    return res.json({
      token,
      expiresInMinutes: timeoutMin,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        phone: user.phone,
        employeeId: user.employee_id,
        roleId: user.role_id,
        roleName: user.role_name,
        roleSlug: user.role_slug,
        permissions,
        doctorId: doctor?.id || null,
        departmentId: doctor?.department_id || null,
        patientId: patient?.id || null,
        patientCode: patient?.patient_code || null,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    await db.run('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [req.user.id]);
    await recordAuditLog(req, {
      action: 'LOGOUT',
      module: 'auth',
      entityType: 'user',
      entityId: req.user.id,
    });
    return res.json({ message: 'Logged out successfully' });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticate, async (req, res) => {
  return res.json({ user: req.user });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(4),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

router.post('/change-password', authenticate, validateBody(changePasswordSchema), async (req, res, next) => {
  try {
    const user = await db.get('SELECT id, password_hash FROM users WHERE id = ?', [req.user.id]);
    const ok = await bcrypt.compare(req.body.currentPassword, user.password_hash);
    if (!ok) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    const newHash = await bcrypt.hash(req.body.newPassword, 10);
    await db.run(
      'UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?',
      [newHash, nowISO(), req.user.id]
    );
    await recordAuditLog(req, {
      action: 'PASSWORD_CHANGED',
      module: 'auth',
      entityType: 'user',
      entityId: req.user.id,
    });
    return res.json({ message: 'Password updated. Please log in again.' });
  } catch (err) {
    return next(err);
  }
});

router.get('/demo-roles', async (_req, res, next) => {
  try {
    const rows = await db.all(
      `SELECT u.email, u.full_name, r.name AS role_name, r.slug AS role_slug
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.email LIKE '%@medcore.com'
       ORDER BY r.id ASC`
    );
    return res.json({ accounts: rows });
  } catch (err) {
    return next(err);
  }
});

export default router;
