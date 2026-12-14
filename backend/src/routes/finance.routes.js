import express from 'express';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, todayISO } from '../utils/codes.js';

const router = express.Router();

const txSchema = z.object({
  type: z.enum(['Income', 'Expense']),
  category: z.string().min(2),
  description: z.string().min(2),
  amount: z.coerce.number().positive(),
  transactionDate: z.string().optional(),
  paymentMethod: z.string().default('Bank Transfer'),
});

router.get('/summary', authenticate, authorize('finance', 'read'), async (req, res, next) => {
  try {
    const today = todayISO();
    const monthPrefix = today.slice(0, 7);

    const [totals, todayTotals, monthTotals, byCategory, dailySeries, outstanding] = await Promise.all([
      db.get(
        `SELECT
          COALESCE(SUM(CASE WHEN type = 'Income' THEN amount ELSE 0 END), 0) AS total_income,
          COALESCE(SUM(CASE WHEN type = 'Expense' THEN amount ELSE 0 END), 0) AS total_expense
         FROM financial_transactions`
      ),
      db.get(
        `SELECT
          COALESCE(SUM(CASE WHEN type = 'Income' THEN amount ELSE 0 END), 0) AS income,
          COALESCE(SUM(CASE WHEN type = 'Expense' THEN amount ELSE 0 END), 0) AS expense
         FROM financial_transactions WHERE transaction_date = ?`,
        [today]
      ),
      db.get(
        `SELECT
          COALESCE(SUM(CASE WHEN type = 'Income' THEN amount ELSE 0 END), 0) AS income,
          COALESCE(SUM(CASE WHEN type = 'Expense' THEN amount ELSE 0 END), 0) AS expense
         FROM financial_transactions WHERE transaction_date LIKE ?`,
        [`${monthPrefix}%`]
      ),
      db.all(
        `SELECT type, category, SUM(amount) AS total
         FROM financial_transactions
         GROUP BY type, category
         ORDER BY total DESC`
      ),
      db.all(
        `SELECT transaction_date AS date,
                SUM(CASE WHEN type = 'Income' THEN amount ELSE 0 END) AS income,
                SUM(CASE WHEN type = 'Expense' THEN amount ELSE 0 END) AS expense
         FROM financial_transactions
         GROUP BY transaction_date
         ORDER BY transaction_date ASC`
      ),
      db.get(
        `SELECT COUNT(*) AS count, COALESCE(SUM(balance_due), 0) AS total_due
         FROM invoices WHERE status IN ('Unpaid', 'Partially Paid')`
      ),
    ]);

    const totalIncome = Number(totals?.total_income || 0);
    const totalExpense = Number(totals?.total_expense || 0);

    return res.json({
      pnl: {
        totalIncome,
        totalExpense,
        netProfit: Number((totalIncome - totalExpense).toFixed(2)),
        todayIncome: Number(todayTotals?.income || 0),
        todayExpense: Number(todayTotals?.expense || 0),
        monthIncome: Number(monthTotals?.income || 0),
        monthExpense: Number(monthTotals?.expense || 0),
        monthProfit: Number(((monthTotals?.income || 0) - (monthTotals?.expense || 0)).toFixed(2)),
        outstandingCount: Number(outstanding?.count || 0),
        outstandingAmount: Number(outstanding?.total_due || 0),
      },
      byCategory,
      dailySeries,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/transactions', authenticate, authorize('finance', 'read'), async (req, res, next) => {
  try {
    const { type, from, to, search } = req.query;
    const conditions = [];
    const params = [];

    if (type && type !== 'all') {
      conditions.push('ft.type = ?');
      params.push(type);
    }
    if (from) {
      conditions.push('ft.transaction_date >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('ft.transaction_date <= ?');
      params.push(to);
    }
    if (search) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(LOWER(ft.transaction_code) LIKE LOWER(?) OR LOWER(ft.category) LIKE LOWER(?) OR LOWER(ft.description) LIKE LOWER(?))'
      );
      params.push(q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const transactions = await db.all(
      `SELECT ft.*, u.full_name AS created_by_name
       FROM financial_transactions ft
       LEFT JOIN users u ON u.id = ft.created_by
       ${where}
       ORDER BY ft.transaction_date DESC, ft.id DESC`,
      params
    );
    return res.json({ transactions });
  } catch (err) {
    return next(err);
  }
});

router.post('/transactions', authenticate, authorize('finance', 'write'), validateBody(txSchema), async (req, res, next) => {
  try {
    const b = req.body;
    const code = await generateCode('FIN', 'financial_transactions', 'transaction_code');
    const r = await db.run(
      `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, b.type, b.category, b.description, b.amount, b.transactionDate || todayISO(), b.paymentMethod, req.user.id]
    );
    await recordAuditLog(req, {
      action: `CREATE_FINANCE_${b.type.toUpperCase()}`,
      module: 'finance',
      entityType: 'financial_transaction',
      entityId: r.lastInsertRowid,
      details: { code, amount: b.amount, category: b.category },
    });
    const tx = await db.get('SELECT * FROM financial_transactions WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ transaction: tx });
  } catch (err) {
    return next(err);
  }
});

export default router;
