import jwt from 'jsonwebtoken';
import db from '../db/index.js';
import { env } from '../config/env.js';

export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : req.query.token
        ? String(req.query.token)
        : '';

    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const payload = jwt.verify(token, env.jwtSecret);
    const user = await db.get(
      `SELECT u.id, u.email, u.full_name, u.phone, u.avatar_url, u.status, u.token_version,
              r.id AS role_id, r.name AS role_name, r.slug AS role_slug, r.permissions_json
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`,
      [payload.sub]
    );

    if (!user || user.status !== 'Active') {
      return res.status(401).json({ error: 'User account is inactive or not found' });
    }
    if (Number(user.token_version) !== Number(payload.tv)) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    let permissions = [];
    try {
      permissions = JSON.parse(user.permissions_json || '[]');
    } catch {
      permissions = [];
    }

    const doctor = await db.get('SELECT id, department_id FROM doctors WHERE user_id = ?', [user.id]);
    const patient = await db.get('SELECT id FROM patients WHERE user_id = ?', [user.id]);

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone,
      avatarUrl: user.avatar_url,
      roleId: user.role_id,
      roleName: user.role_name,
      roleSlug: user.role_slug,
      permissions,
      doctorId: doctor?.id || null,
      departmentId: doctor?.department_id || null,
      patientId: patient?.id || null,
    };
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    return res.status(401).json({ error: 'Invalid authentication token' });
  }
}
