import express from 'express';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { todayISO } from '../utils/codes.js';

const router = express.Router();

router.get('/', authenticate, authorize('dashboard', 'read'), async (req, res, next) => {
  try {
    const today = todayISO();
    const monthPrefix = today.slice(0, 7);

    const [
      patientsRow,
      doctorsRow,
      staffRow,
      appointmentsRow,
      todayAptRow,
      availableBedsRow,
      occupiedBedsRow,
      totalBedsRow,
      todayRevRow,
      monthRevRow,
      pendingBillsRow,
      emergencyRow,
    ] = await Promise.all([
      db.get("SELECT COUNT(*) AS cnt FROM patients WHERE status = 'active'"),
      db.get("SELECT COUNT(*) AS cnt FROM doctors WHERE status = 'Active'"),
      db.get("SELECT COUNT(*) AS cnt FROM staff WHERE status = 'Active'"),
      db.get('SELECT COUNT(*) AS cnt FROM appointments'),
      db.get('SELECT COUNT(*) AS cnt FROM appointments WHERE appointment_date = ?', [today]),
      db.get("SELECT COUNT(*) AS cnt FROM beds WHERE status = 'Available'"),
      db.get("SELECT COUNT(*) AS cnt FROM beds WHERE status = 'Occupied'"),
      db.get('SELECT COUNT(*) AS cnt FROM beds'),
      db.get(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM financial_transactions WHERE type = 'Income' AND transaction_date = ?`,
        [today]
      ),
      db.get(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM financial_transactions WHERE type = 'Income' AND transaction_date LIKE ?`,
        [`${monthPrefix}%`]
      ),
      db.get(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(balance_due), 0) AS amount FROM invoices WHERE status IN ('Unpaid', 'Partially Paid')`
      ),
      db.get("SELECT COUNT(*) AS cnt FROM emergency_cases WHERE status = 'Active'"),
    ]);

    const revenueSeries = await db.all(
      `SELECT transaction_date AS date,
              SUM(CASE WHEN type = 'Income' THEN amount ELSE 0 END) AS income,
              SUM(CASE WHEN type = 'Expense' THEN amount ELSE 0 END) AS expense
       FROM financial_transactions
       GROUP BY transaction_date
       ORDER BY transaction_date ASC
       LIMIT 14`
    );

    const departmentDistribution = await db.all(
      `SELECT d.name,
              COUNT(DISTINCT a.id) AS appointments,
              COUNT(DISTINCT ipd.id) AS admissions
       FROM departments d
       LEFT JOIN appointments a ON a.department_id = d.id
       LEFT JOIN ipd_admissions ipd ON ipd.department_id = d.id AND ipd.status = 'Admitted'
       WHERE d.is_active = 1
       GROUP BY d.id, d.name
       ORDER BY appointments DESC, d.name ASC`
    );

    const bedBreakdown = await db.all(
      `SELECT status, COUNT(*) AS count FROM beds GROUP BY status`
    );

    const appointmentBreakdown = await db.all(
      `SELECT status, COUNT(*) AS count FROM appointments GROUP BY status`
    );

    const recentActivities = await db.all(
      `SELECT id, user_email, user_role, action, module, entity_type, entity_id, created_at
       FROM audit_logs
       ORDER BY id DESC
       LIMIT 10`
    );

    const upcomingAppointments = await db.all(
      `SELECT a.id, a.appointment_code, a.appointment_date, a.start_time, a.status, a.type,
              p.first_name || ' ' || p.last_name AS patient_name,
              u.full_name AS doctor_name,
              d.name AS department_name
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       JOIN doctors doc ON doc.id = a.doctor_id
       JOIN users u ON u.id = doc.user_id
       JOIN departments d ON d.id = a.department_id
       ${req.user.roleSlug === 'patient' && req.user.patientId ? 'WHERE a.patient_id = ?' : ''}
       ORDER BY a.appointment_date DESC, a.start_time ASC
       LIMIT 6`,
      req.user.roleSlug === 'patient' && req.user.patientId ? [req.user.patientId] : []
    );

    const notifications = await db.all(
      `SELECT * FROM notifications
       WHERE (user_id = ? OR target_role = ? OR (user_id IS NULL AND target_role IS NULL))
       ORDER BY id DESC LIMIT 8`,
      [req.user.id, req.user.roleSlug]
    );

    const lowStockCount = await db.get(
      `SELECT COUNT(*) AS cnt FROM medicines WHERE stock_quantity <= reorder_level`
    );
    const expiredMedCount = await db.get(
      `SELECT COUNT(*) AS cnt FROM medicines WHERE expiry_date <= ?`,
      [today]
    );

    return res.json({
      kpis: {
        totalPatients: Number(patientsRow?.cnt || 0),
        totalDoctors: Number(doctorsRow?.cnt || 0),
        totalStaff: Number(staffRow?.cnt || 0),
        totalAppointments: Number(appointmentsRow?.cnt || 0),
        todayAppointments: Number(todayAptRow?.cnt || 0),
        availableBeds: Number(availableBedsRow?.cnt || 0),
        occupiedBeds: Number(occupiedBedsRow?.cnt || 0),
        totalBeds: Number(totalBedsRow?.cnt || 0),
        todayRevenue: Number(todayRevRow?.total || 0),
        monthlyRevenue: Number(monthRevRow?.total || 0),
        pendingBillsCount: Number(pendingBillsRow?.cnt || 0),
        pendingBillsAmount: Number(pendingBillsRow?.amount || 0),
        emergencyPatients: Number(emergencyRow?.cnt || 0),
        lowStockMedicines: Number(lowStockCount?.cnt || 0),
        expiredMedicines: Number(expiredMedCount?.cnt || 0),
      },
      charts: {
        revenueSeries,
        departmentDistribution,
        bedBreakdown,
        appointmentBreakdown,
      },
      recentActivities,
      upcomingAppointments,
      notifications,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
