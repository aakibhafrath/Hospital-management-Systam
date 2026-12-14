import express from 'express';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { todayISO } from '../utils/codes.js';

const router = express.Router();

router.get('/', authenticate, authorize('notifications', 'read'), async (req, res, next) => {
  try {
    const rows = await db.all(
      `SELECT * FROM notifications
       WHERE (user_id = ? OR target_role = ? OR (user_id IS NULL AND target_role IS NULL))
       ORDER BY id DESC LIMIT 60`,
      [req.user.id, req.user.roleSlug]
    );
    const unreadCount = rows.filter((n) => !n.is_read).length;
    return res.json({ notifications: rows, unreadCount });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/read', authenticate, authorize('notifications', 'read'), async (req, res, next) => {
  try {
    await db.run('UPDATE notifications SET is_read = 1 WHERE id = ?', [req.params.id]);
    return res.json({ message: 'Notification marked as read' });
  } catch (err) {
    return next(err);
  }
});

router.post('/read-all', authenticate, authorize('notifications', 'read'), async (req, res, next) => {
  try {
    await db.run(
      `UPDATE notifications SET is_read = 1
       WHERE user_id = ? OR target_role = ? OR (user_id IS NULL AND target_role IS NULL)`,
      [req.user.id, req.user.roleSlug]
    );
    return res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    return next(err);
  }
});

router.post('/scan-alerts', authenticate, authorize('notifications', 'read'), async (_req, res, next) => {
  try {
    const today = todayISO();
    const lowMeds = await db.all('SELECT name, stock_quantity, reorder_level FROM medicines WHERE stock_quantity <= reorder_level');
    const expMeds = await db.all('SELECT name, expiry_date FROM medicines WHERE expiry_date <= ?', [today]);
    const overdueBills = await db.all(
      "SELECT invoice_number, balance_due FROM invoices WHERE status IN ('Unpaid', 'Partially Paid') AND due_date < ?",
      [today]
    );

    let created = 0;
    for (const m of lowMeds) {
      await db.run(
        `INSERT INTO notifications (target_role, type, title, message, link, is_read)
         VALUES ('pharmacist', 'Low Stock', ?, ?, '/pharmacy', 0)`,
        [`Low Stock Alert: ${m.name}`, `Stock at ${m.stock_quantity} (reorder level: ${m.reorder_level}).`]
      );
      created += 1;
    }
    for (const m of expMeds) {
      await db.run(
        `INSERT INTO notifications (target_role, type, title, message, link, is_read)
         VALUES ('pharmacist', 'Medicine Expiry', ?, ?, '/pharmacy', 0)`,
        [`Expired Medicine: ${m.name}`, `Expired on ${m.expiry_date}. Quarantine immediately.`]
      );
      created += 1;
    }
    for (const b of overdueBills) {
      await db.run(
        `INSERT INTO notifications (target_role, type, title, message, link, is_read)
         VALUES ('accountant', 'Payment', ?, ?, '/billing', 0)`,
        [`Overdue Invoice: ${b.invoice_number}`, `Outstanding balance $${Number(b.balance_due).toFixed(2)}.`]
      );
      created += 1;
    }
    return res.json({ message: `Alert scan completed. Generated ${created} notifications.` });
  } catch (err) {
    return next(err);
  }
});

export default router;
