import express from 'express';
import PDFDocument from 'pdfkit';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, nowISO, todayISO } from '../utils/codes.js';
import { createNotification } from '../utils/notify.js';

const router = express.Router();

router.get('/invoices', authenticate, authorize('billing', 'read'), async (req, res, next) => {
  try {
    const { status, billingType, search } = req.query;
    const conditions = [];
    const params = [];

    if (req.user.roleSlug === 'patient' && req.user.patientId) {
      conditions.push('i.patient_id = ?');
      params.push(req.user.patientId);
    }
    if (status && status !== 'all') {
      conditions.push('i.status = ?');
      params.push(status);
    }
    if (billingType && billingType !== 'all') {
      conditions.push('i.billing_type = ?');
      params.push(billingType);
    }
    if (search) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(LOWER(i.invoice_number) LIKE LOWER(?) OR LOWER(p.first_name) LIKE LOWER(?) OR LOWER(p.last_name) LIKE LOWER(?) OR LOWER(p.patient_code) LIKE LOWER(?))'
      );
      params.push(q, q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const invoices = await db.all(
      `SELECT i.*, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name, p.phone AS patient_phone
       FROM invoices i
       JOIN patients p ON p.id = i.patient_id
       ${where}
       ORDER BY i.id DESC`,
      params
    );

    const items = await db.all('SELECT * FROM invoice_items');
    const payments = await db.all('SELECT * FROM payments ORDER BY id DESC');

    const itemMap = new Map();
    for (const it of items) {
      if (!itemMap.has(it.invoice_id)) itemMap.set(it.invoice_id, []);
      itemMap.get(it.invoice_id).push(it);
    }
    const payMap = new Map();
    for (const py of payments) {
      if (!payMap.has(py.invoice_id)) payMap.set(py.invoice_id, []);
      payMap.get(py.invoice_id).push(py);
    }

    return res.json({
      invoices: invoices.map((inv) => ({
        ...inv,
        items: itemMap.get(inv.id) || [],
        payments: payMap.get(inv.id) || [],
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices', authenticate, authorize('billing', 'write'), async (req, res, next) => {
  try {
    const { patientId, billingType = 'Consolidated', items, discountAmount = 0, taxRate = 5, dueDate, notes } = req.body;
    if (!patientId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Patient and at least one invoice line item are required' });
    }

    const invoiceNum = await generateCode('INV', 'invoices', 'invoice_number');
    const today = todayISO();

    const invoiceId = await db.transaction(async (tx) => {
      let subtotal = 0;
      const cleanItems = items.map((it) => {
        const qty = Math.max(1, Number(it.quantity || 1));
        const unitPrice = Math.max(0, Number(it.unitPrice || 0));
        const totalPrice = Number((qty * unitPrice).toFixed(2));
        subtotal += totalPrice;
        return {
          itemType: it.itemType || 'Other',
          description: it.description || 'Hospital Service',
          qty,
          unitPrice,
          totalPrice,
        };
      });

      const discount = Math.min(subtotal, Math.max(0, Number(discountAmount || 0)));
      const taxable = Math.max(0, subtotal - discount);
      const tRate = Math.max(0, Number(taxRate ?? 5));
      const taxAmount = Number(((taxable * tRate) / 100).toFixed(2));
      const totalAmount = Number((taxable + taxAmount).toFixed(2));

      const r = await tx.run(
        `INSERT INTO invoices (invoice_number, patient_id, billing_type, issue_date, due_date, subtotal, discount_amount, tax_rate, tax_amount, total_amount, paid_amount, balance_due, status, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'Unpaid', ?, ?)`,
        [invoiceNum, Number(patientId), billingType, today, dueDate || today, subtotal, discount, tRate, taxAmount, totalAmount, totalAmount, notes || null, req.user.id]
      );
      for (const ci of cleanItems) {
        await tx.run(
          `INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [r.lastInsertRowid, ci.itemType, ci.description, ci.qty, ci.unitPrice, ci.totalPrice]
        );
      }
      return r.lastInsertRowid;
    });

    await recordAuditLog(req, {
      action: 'CREATE_INVOICE',
      module: 'billing',
      entityType: 'invoice',
      entityId: invoiceId,
      details: { invoiceNum },
    });
    const invoice = await db.get('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
    return res.status(201).json({ invoice });
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices/:id/payments', authenticate, authorize('billing', 'write'), async (req, res, next) => {
  try {
    const inv = await db.get('SELECT * FROM invoices WHERE id = ?', [req.params.id]);
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const amount = Number(req.body.amount || 0);
    const paymentMethod = req.body.paymentMethod || 'Cash';
    const transactionRef = req.body.transactionRef || null;
    const notes = req.body.notes || null;

    if (amount <= 0) return res.status(400).json({ error: 'Payment amount must be greater than 0' });
    if (amount > Number(inv.balance_due) + 0.01) {
      return res.status(400).json({ error: `Payment exceeds balance due ($${inv.balance_due})` });
    }

    const payCode = await generateCode('PAY', 'payments', 'payment_code');
    const finCode = await generateCode('FIN', 'financial_transactions', 'transaction_code');
    const now = nowISO();
    const today = todayISO();

    const updatedInv = await db.transaction(async (tx) => {
      const payRes = await tx.run(
        `INSERT INTO payments (payment_code, invoice_id, patient_id, amount, payment_method, transaction_ref, payment_type, payment_date, notes, received_by)
         VALUES (?, ?, ?, ?, ?, ?, 'Payment', ?, ?, ?)`,
        [payCode, inv.id, inv.patient_id, amount, paymentMethod, transactionRef, now, notes, req.user.id]
      );

      const newPaid = Number((Number(inv.paid_amount) + amount).toFixed(2));
      const newBalance = Math.max(0, Number((Number(inv.total_amount) - newPaid).toFixed(2)));
      const newStatus = newBalance <= 0.01 ? 'Paid' : 'Partially Paid';

      await tx.run(
        `UPDATE invoices SET paid_amount = ?, balance_due = ?, status = ?, updated_at = ? WHERE id = ?`,
        [newPaid, newBalance, newStatus, now, inv.id]
      );

      await tx.run(
        `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, reference_type, reference_id, created_by)
         VALUES (?, 'Income', ?, ?, ?, ?, ?, 'payment', ?, ?)`,
        [finCode, `${inv.billing_type} Billing`, `Payment ${payCode} for ${inv.invoice_number}`, amount, today, paymentMethod, payRes.lastInsertRowid, req.user.id]
      );

      return tx.get('SELECT * FROM invoices WHERE id = ?', [inv.id]);
    });

    await recordAuditLog(req, {
      action: 'RECORD_PAYMENT',
      module: 'billing',
      entityType: 'invoice',
      entityId: inv.id,
      details: { payCode, amount, paymentMethod },
    });

    return res.json({ invoice: updatedInv, paymentCode: payCode });
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices/:id/refund', authenticate, authorize('billing', 'write'), async (req, res, next) => {
  try {
    const inv = await db.get('SELECT * FROM invoices WHERE id = ?', [req.params.id]);
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const amount = Number(req.body.amount || 0);
    const paymentMethod = req.body.paymentMethod || 'Bank Transfer';
    const notes = req.body.notes || 'Patient billing refund';

    if (amount <= 0 || amount > Number(inv.paid_amount)) {
      return res.status(400).json({ error: 'Refund amount must be between 0 and paid amount' });
    }

    const payCode = await generateCode('RFD', 'payments', 'payment_code');
    const finCode = await generateCode('FIN', 'financial_transactions', 'transaction_code');
    const now = nowISO();
    const today = todayISO();

    await db.transaction(async (tx) => {
      const payRes = await tx.run(
        `INSERT INTO payments (payment_code, invoice_id, patient_id, amount, payment_method, payment_type, payment_date, notes, received_by)
         VALUES (?, ?, ?, ?, ?, 'Refund', ?, ?, ?)`,
        [payCode, inv.id, inv.patient_id, amount, paymentMethod, now, notes, req.user.id]
      );

      const newPaid = Number((Number(inv.paid_amount) - amount).toFixed(2));
      const newBalance = Number((Number(inv.total_amount) - newPaid).toFixed(2));
      const newStatus = newPaid <= 0 ? 'Refunded' : 'Partially Paid';

      await tx.run(`UPDATE invoices SET paid_amount = ?, balance_due = ?, status = ?, updated_at = ? WHERE id = ?`, [
        newPaid,
        newBalance,
        newStatus,
        now,
        inv.id,
      ]);

      await tx.run(
        `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, reference_type, reference_id, created_by)
         VALUES (?, 'Expense', 'Billing Refunds', ?, ?, ?, ?, 'refund', ?, ?)`,
        [finCode, `Refund ${payCode} for ${inv.invoice_number}: ${notes}`, amount, today, paymentMethod, payRes.lastInsertRowid, req.user.id]
      );
    });

    await recordAuditLog(req, {
      action: 'ISSUE_REFUND',
      module: 'billing',
      entityType: 'invoice',
      entityId: inv.id,
      details: { payCode, amount },
    });

    return res.json({ message: 'Refund processed successfully', refundCode: payCode });
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices/:id/remind', authenticate, authorize('billing', 'write'), async (req, res, next) => {
  try {
    const inv = await db.get(
      `SELECT i.*, p.first_name || ' ' || p.last_name AS patient_name, p.user_id AS patient_user_id
       FROM invoices i JOIN patients p ON p.id = i.patient_id WHERE i.id = ?`,
      [req.params.id]
    );
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    await createNotification({
      userId: inv.patient_user_id || null,
      targetRole: 'accountant',
      type: 'Payment',
      title: `Payment Reminder: ${inv.invoice_number}`,
      message: `Reminder sent to ${inv.patient_name} for outstanding balance $${Number(inv.balance_due).toFixed(2)}.`,
      link: '/billing',
    });
    return res.json({ message: 'Payment reminder notification sent' });
  } catch (err) {
    return next(err);
  }
});

router.get('/payments', authenticate, authorize('billing', 'read'), async (_req, res, next) => {
  try {
    const payments = await db.all(
      `SELECT py.*, i.invoice_number, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              u.full_name AS received_by_name
       FROM payments py
       JOIN invoices i ON i.id = py.invoice_id
       JOIN patients p ON p.id = py.patient_id
       LEFT JOIN users u ON u.id = py.received_by
       ORDER BY py.id DESC`
    );
    return res.json({ payments });
  } catch (err) {
    return next(err);
  }
});

router.get('/invoices/:id/pdf', authenticate, authorize('billing', 'read'), async (req, res, next) => {
  try {
    const inv = await db.get(
      `SELECT i.*, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name, p.phone, p.address, p.city
       FROM invoices i JOIN patients p ON p.id = i.patient_id WHERE i.id = ?`,
      [req.params.id]
    );
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });
    const items = await db.all('SELECT * FROM invoice_items WHERE invoice_id = ?', [inv.id]);
    const settings = await db.get('SELECT * FROM hospital_settings LIMIT 1');
    const sym = settings?.currency_symbol || '$';

    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${inv.invoice_number}.pdf"`);
    doc.pipe(res);

    doc.fillColor('#0284c7').fontSize(20).text(settings?.hospital_name || 'MedCore Hospital');
    doc.fillColor('#475569').fontSize(10).text(`${settings?.address || ''} | ${settings?.phone || ''} | ${settings?.email || ''}`);
    doc.moveDown(1);

    doc.fillColor('#0f172a').fontSize(16).text(`INVOICE: ${inv.invoice_number}`, { align: 'right' });
    doc.fontSize(10).text(`Issue Date: ${inv.issue_date}   |   Due Date: ${inv.due_date}   |   Status: ${inv.status}`, { align: 'right' });
    doc.moveDown(0.8);

    doc.font('Helvetica-Bold').text('Bill To:');
    doc.font('Helvetica').text(`${inv.patient_name} (${inv.patient_code})`);
    doc.text(`Phone: ${inv.phone} | ${inv.address || ''}, ${inv.city || ''}`);
    doc.moveDown(1);

    doc.rect(45, doc.y, 505, 22).fill('#0284c7');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9.5);
    doc.text('Description', 52, doc.y - 16, { width: 260 });
    doc.text('Type', 315, doc.y - 12, { width: 70 });
    doc.text('Qty', 390, doc.y - 12, { width: 40 });
    doc.text('Unit', 435, doc.y - 12, { width: 50 });
    doc.text('Total', 490, doc.y - 12, { width: 55 });
    doc.moveDown(1);

    doc.font('Helvetica').fillColor('#0f172a').fontSize(9.5);
    for (const it of items) {
      const y = doc.y;
      doc.text(it.description, 52, y, { width: 258 });
      doc.text(it.item_type, 315, y, { width: 70 });
      doc.text(String(it.quantity), 390, y, { width: 40 });
      doc.text(`${sym}${Number(it.unit_price).toFixed(2)}`, 435, y, { width: 50 });
      doc.text(`${sym}${Number(it.total_price).toFixed(2)}`, 490, y, { width: 55 });
      doc.moveDown(0.7);
    }

    doc.moveDown(1);
    doc.moveTo(320, doc.y).lineTo(550, doc.y).stroke('#cbd5e1');
    doc.moveDown(0.5);
    doc.text(`Subtotal: ${sym}${Number(inv.subtotal).toFixed(2)}`, { align: 'right' });
    doc.text(`Discount: -${sym}${Number(inv.discount_amount).toFixed(2)}`, { align: 'right' });
    doc.text(`Tax (${inv.tax_rate}%): ${sym}${Number(inv.tax_amount).toFixed(2)}`, { align: 'right' });
    doc.font('Helvetica-Bold').fontSize(12).text(`Total: ${sym}${Number(inv.total_amount).toFixed(2)}`, { align: 'right' });
    doc.font('Helvetica').fontSize(10).text(`Paid: ${sym}${Number(inv.paid_amount).toFixed(2)}`, { align: 'right' });
    doc.fillColor('#dc2626').font('Helvetica-Bold').text(`Balance Due: ${sym}${Number(inv.balance_due).toFixed(2)}`, { align: 'right' });

    doc.end();
  } catch (err) {
    return next(err);
  }
});

export default router;
