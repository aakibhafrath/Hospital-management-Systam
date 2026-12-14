import express from 'express';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';

const router = express.Router();

const deptSchema = z.object({
  code: z.string().min(2).max(20).toUpperCase(),
  name: z.string().min(2).max(120),
  description: z.string().optional().nullable(),
  headDoctorId: z.number().int().positive().optional().nullable(),
  phone: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
});

router.get('/', authenticate, authorize('departments', 'read'), async (req, res, next) => {
  try {
    const search = (req.query.search || '').trim();
    const params = [];
    let where = '';
    if (search) {
      where = 'WHERE LOWER(d.name) LIKE LOWER(?) OR LOWER(d.code) LIKE LOWER(?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    const rows = await db.all(
      `SELECT d.*,
              u.full_name AS head_doctor_name,
              (SELECT COUNT(*) FROM doctors doc WHERE doc.department_id = d.id AND doc.status = 'Active') AS doctor_count,
              (SELECT COUNT(*) FROM staff st WHERE st.department_id = d.id AND st.status = 'Active') AS staff_count,
              (SELECT COUNT(*) FROM wards w WHERE w.department_id = d.id) AS ward_count
       FROM departments d
       LEFT JOIN doctors hd ON hd.id = d.head_doctor_id
       LEFT JOIN users u ON u.id = hd.user_id
       ${where}
       ORDER BY d.name ASC`,
      params
    );
    return res.json({ departments: rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/', authenticate, authorize('departments', 'write'), validateBody(deptSchema), async (req, res, next) => {
  try {
    const { code, name, description, headDoctorId, phone, location, isActive } = req.body;
    const dup = await db.get('SELECT id FROM departments WHERE code = ? OR LOWER(name) = LOWER(?)', [code, name]);
    if (dup) {
      return res.status(409).json({ error: 'Department code or name already exists' });
    }
    const result = await db.run(
      `INSERT INTO departments (code, name, description, head_doctor_id, phone, location, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [code, name, description || null, headDoctorId || null, phone || null, location || null, isActive === false ? 0 : 1]
    );
    await recordAuditLog(req, {
      action: 'CREATE_DEPARTMENT',
      module: 'departments',
      entityType: 'department',
      entityId: result.lastInsertRowid,
      details: { code, name },
    });
    const created = await db.get('SELECT * FROM departments WHERE id = ?', [result.lastInsertRowid]);
    return res.status(201).json({ department: created });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', authenticate, authorize('departments', 'write'), validateBody(deptSchema.partial()), async (req, res, next) => {
  try {
    const existing = await db.get('SELECT * FROM departments WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Department not found' });

    const { code, name, description, headDoctorId, phone, location, isActive } = req.body;
    await db.run(
      `UPDATE departments
       SET code = ?, name = ?, description = ?, head_doctor_id = ?, phone = ?, location = ?, is_active = ?
       WHERE id = ?`,
      [
        code ?? existing.code,
        name ?? existing.name,
        description !== undefined ? description : existing.description,
        headDoctorId !== undefined ? headDoctorId : existing.head_doctor_id,
        phone !== undefined ? phone : existing.phone,
        location !== undefined ? location : existing.location,
        isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active,
        req.params.id,
      ]
    );
    await recordAuditLog(req, {
      action: 'UPDATE_DEPARTMENT',
      module: 'departments',
      entityType: 'department',
      entityId: req.params.id,
    });
    const updated = await db.get('SELECT * FROM departments WHERE id = ?', [req.params.id]);
    return res.json({ department: updated });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', authenticate, authorize('departments', 'write'), async (req, res, next) => {
  try {
    const docCount = await db.get('SELECT COUNT(*) AS cnt FROM doctors WHERE department_id = ?', [req.params.id]);
    if (Number(docCount?.cnt || 0) > 0) {
      return res.status(400).json({ error: 'Cannot delete department with assigned doctors. Reassign doctors first.' });
    }
    await db.run('DELETE FROM departments WHERE id = ?', [req.params.id]);
    await recordAuditLog(req, {
      action: 'DELETE_DEPARTMENT',
      module: 'departments',
      entityType: 'department',
      entityId: req.params.id,
    });
    return res.json({ message: 'Department deleted' });
  } catch (err) {
    return next(err);
  }
});

export default router;
