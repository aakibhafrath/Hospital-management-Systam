import express from 'express';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { recordAuditLog } from '../middleware/audit.js';
import { nowISO } from '../utils/codes.js';

const router = express.Router();

router.get('/hierarchy', authenticate, authorize('beds', 'read'), async (_req, res, next) => {
  try {
    const [buildings, floors, wards, rooms, beds] = await Promise.all([
      db.all('SELECT * FROM buildings ORDER BY name ASC'),
      db.all('SELECT * FROM floors ORDER BY building_id ASC, floor_number ASC'),
      db.all(
        `SELECT w.*, d.name AS department_name, f.name AS floor_name, b.name AS building_name
         FROM wards w
         JOIN floors f ON f.id = w.floor_id
         JOIN buildings b ON b.id = f.building_id
         LEFT JOIN departments d ON d.id = w.department_id
         ORDER BY w.name ASC`
      ),
      db.all('SELECT * FROM rooms ORDER BY room_number ASC'),
      db.all(
        `SELECT bd.*, w.name AS ward_name, w.ward_type, r.room_number,
                p.patient_code, p.first_name || ' ' || p.last_name AS patient_name
         FROM beds bd
         JOIN wards w ON w.id = bd.ward_id
         LEFT JOIN rooms r ON r.id = bd.room_id
         LEFT JOIN patients p ON p.id = bd.current_patient_id
         ORDER BY bd.bed_number ASC`
      ),
    ]);

    const summary = {
      total: beds.length,
      available: beds.filter((b) => b.status === 'Available').length,
      occupied: beds.filter((b) => b.status === 'Occupied').length,
      cleaning: beds.filter((b) => b.status === 'Cleaning').length,
      maintenance: beds.filter((b) => b.status === 'Maintenance').length,
    };

    return res.json({ buildings, floors, wards, rooms, beds, summary });
  } catch (err) {
    return next(err);
  }
});

router.get('/allocations', authenticate, authorize('beds', 'read'), async (_req, res, next) => {
  try {
    const allocations = await db.all(
      `SELECT ba.*, b.bed_number, w.name AS ward_name,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              u.full_name AS allocated_by_name
       FROM bed_allocations ba
       JOIN beds b ON b.id = ba.bed_id
       JOIN wards w ON w.id = b.ward_id
       JOIN patients p ON p.id = ba.patient_id
       LEFT JOIN users u ON u.id = ba.allocated_by
       ORDER BY ba.id DESC
       LIMIT 100`
    );
    return res.json({ allocations });
  } catch (err) {
    return next(err);
  }
});

router.post('/buildings', authenticate, authorize('beds', 'write'), async (req, res, next) => {
  try {
    const { name, code, floorsCount = 1, description } = req.body;
    if (!name || !code) return res.status(400).json({ error: 'Name and code are required' });
    const r = await db.run(
      'INSERT INTO buildings (name, code, floors_count, description) VALUES (?, ?, ?, ?)',
      [name, code.toUpperCase(), Number(floorsCount), description || null]
    );
    const building = await db.get('SELECT * FROM buildings WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ building });
  } catch (err) {
    return next(err);
  }
});

router.post('/floors', authenticate, authorize('beds', 'write'), async (req, res, next) => {
  try {
    const { buildingId, floorNumber, name } = req.body;
    if (!buildingId || floorNumber === undefined || !name) {
      return res.status(400).json({ error: 'buildingId, floorNumber and name are required' });
    }
    const r = await db.run('INSERT INTO floors (building_id, floor_number, name) VALUES (?, ?, ?)', [
      Number(buildingId),
      Number(floorNumber),
      name,
    ]);
    const floor = await db.get('SELECT * FROM floors WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ floor });
  } catch (err) {
    return next(err);
  }
});

router.post('/wards', authenticate, authorize('beds', 'write'), async (req, res, next) => {
  try {
    const { floorId, departmentId, name, code, wardType = 'General', dailyRate = 150, capacity = 10 } = req.body;
    if (!floorId || !name || !code) return res.status(400).json({ error: 'floorId, name, and code are required' });
    const r = await db.run(
      `INSERT INTO wards (floor_id, department_id, name, code, ward_type, daily_rate, capacity) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [Number(floorId), departmentId ? Number(departmentId) : null, name, code.toUpperCase(), wardType, Number(dailyRate), Number(capacity)]
    );
    const ward = await db.get('SELECT * FROM wards WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ ward });
  } catch (err) {
    return next(err);
  }
});

router.post('/rooms', authenticate, authorize('beds', 'write'), async (req, res, next) => {
  try {
    const { wardId, roomNumber, roomType = 'Standard', dailyRate = 150 } = req.body;
    if (!wardId || !roomNumber) return res.status(400).json({ error: 'wardId and roomNumber are required' });
    const r = await db.run('INSERT INTO rooms (ward_id, room_number, room_type, daily_rate) VALUES (?, ?, ?, ?)', [
      Number(wardId),
      roomNumber,
      roomType,
      Number(dailyRate),
    ]);
    const room = await db.get('SELECT * FROM rooms WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ room });
  } catch (err) {
    return next(err);
  }
});

router.post('/beds', authenticate, authorize('beds', 'write'), async (req, res, next) => {
  try {
    const { wardId, roomId, bedNumber, bedType = 'Standard', dailyRate = 150 } = req.body;
    if (!wardId || !bedNumber) return res.status(400).json({ error: 'wardId and bedNumber are required' });
    const r = await db.run(
      `INSERT INTO beds (ward_id, room_id, bed_number, bed_type, daily_rate, status) VALUES (?, ?, ?, ?, ?, 'Available')`,
      [Number(wardId), roomId ? Number(roomId) : null, bedNumber.toUpperCase(), bedType, Number(dailyRate)]
    );
    await recordAuditLog(req, {
      action: 'CREATE_BED',
      module: 'beds',
      entityType: 'bed',
      entityId: r.lastInsertRowid,
      details: { bedNumber },
    });
    const bed = await db.get('SELECT * FROM beds WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ bed });
  } catch (err) {
    return next(err);
  }
});

router.patch('/beds/:id/status', authenticate, authorize('beds', 'write'), async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowed = ['Available', 'Occupied', 'Cleaning', 'Maintenance', 'Reserved'];
    if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid bed status' });

    const bed = await db.get('SELECT * FROM beds WHERE id = ?', [req.params.id]);
    if (!bed) return res.status(404).json({ error: 'Bed not found' });
    if (bed.status === 'Occupied' && bed.current_admission_id && status === 'Available') {
      return res.status(400).json({ error: 'Bed has an active IPD admission. Discharge patient first.' });
    }

    await db.run(
      `UPDATE beds SET status = ?, current_patient_id = ?, current_admission_id = ?, updated_at = ? WHERE id = ?`,
      [
        status,
        status === 'Available' || status === 'Cleaning' || status === 'Maintenance' ? null : bed.current_patient_id,
        status === 'Available' || status === 'Cleaning' || status === 'Maintenance' ? null : bed.current_admission_id,
        nowISO(),
        bed.id,
      ]
    );
    await recordAuditLog(req, {
      action: `BED_STATUS_${status.toUpperCase()}`,
      module: 'beds',
      entityType: 'bed',
      entityId: bed.id,
    });
    return res.json({ message: `Bed ${bed.bed_number} updated to ${status}`, status });
  } catch (err) {
    return next(err);
  }
});

export default router;
