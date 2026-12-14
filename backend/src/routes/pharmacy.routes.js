import express from 'express';
import { z } from 'zod';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, nowISO, todayISO } from '../utils/codes.js';
import { createNotification } from '../utils/notify.js';

const router = express.Router();

const medicineSchema = z.object({
  sku: z.string().min(2),
  name: z.string().min(2),
  genericName: z.string().optional().nullable(),
  categoryId: z.coerce.number().int().positive(),
  supplierId: z.coerce.number().int().positive().optional().nullable(),
  manufacturer: z.string().optional().nullable(),
  dosageForm: z.string().min(2),
  strength: z.string().optional().nullable(),
  unitPrice: z.coerce.number().min(0),
  sellingPrice: z.coerce.number().min(0),
  stockQuantity: z.coerce.number().int().min(0),
  reorderLevel: z.coerce.number().int().min(0).default(20),
  batchNumber: z.string().min(1),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  storageLocation: z.string().optional().nullable(),
});

router.get('/medicines', authenticate, authorize('pharmacy', 'read'), async (req, res, next) => {
  try {
    const { search, categoryId, alert } = req.query;
    const today = todayISO();
    const soonDate = new Date();
    soonDate.setDate(soonDate.getDate() + 30);
    const soon = soonDate.toISOString().slice(0, 10);

    const conditions = [];
    const params = [];

    if (categoryId) {
      conditions.push('m.category_id = ?');
      params.push(categoryId);
    }
    if (search) {
      const q = `%${search.trim()}%`;
      conditions.push(
        '(LOWER(m.name) LIKE LOWER(?) OR LOWER(COALESCE(m.generic_name, \'\')) LIKE LOWER(?) OR LOWER(m.sku) LIKE LOWER(?) OR LOWER(m.batch_number) LIKE LOWER(?))'
      );
      params.push(q, q, q, q);
    }
    if (alert === 'low_stock') {
      conditions.push('m.stock_quantity <= m.reorder_level');
    } else if (alert === 'expired') {
      conditions.push('m.expiry_date <= ?');
      params.push(today);
    } else if (alert === 'expiring_soon') {
      conditions.push('m.expiry_date > ? AND m.expiry_date <= ?');
      params.push(today, soon);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const medicines = await db.all(
      `SELECT m.*, mc.name AS category_name, s.name AS supplier_name
       FROM medicines m
       JOIN medicine_categories mc ON mc.id = m.category_id
       LEFT JOIN suppliers s ON s.id = m.supplier_id
       ${where}
       ORDER BY m.name ASC`,
      params
    );

    const categories = await db.all('SELECT * FROM medicine_categories ORDER BY name ASC');
    const suppliers = await db.all("SELECT * FROM suppliers WHERE category IN ('Pharmacy', 'Both') ORDER BY name ASC");

    const alerts = {
      lowStock: medicines.filter((m) => m.stock_quantity <= m.reorder_level).length,
      expired: medicines.filter((m) => m.expiry_date <= today).length,
      expiringSoon: medicines.filter((m) => m.expiry_date > today && m.expiry_date <= soon).length,
    };

    return res.json({ medicines, categories, suppliers, alerts });
  } catch (err) {
    return next(err);
  }
});

router.post('/medicines', authenticate, authorize('pharmacy', 'write'), validateBody(medicineSchema), async (req, res, next) => {
  try {
    const b = req.body;
    const dup = await db.get('SELECT id FROM medicines WHERE sku = ?', [b.sku]);
    if (dup) return res.status(409).json({ error: 'Medicine SKU already exists' });

    const r = await db.run(
      `INSERT INTO medicines
       (sku, name, generic_name, category_id, supplier_id, manufacturer, dosage_form, strength, unit_price, selling_price, stock_quantity, reorder_level, batch_number, expiry_date, storage_location, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
      [
        b.sku.toUpperCase(),
        b.name,
        b.genericName || null,
        b.categoryId,
        b.supplierId || null,
        b.manufacturer || null,
        b.dosageForm,
        b.strength || null,
        b.unitPrice,
        b.sellingPrice,
        b.stockQuantity,
        b.reorderLevel,
        b.batchNumber,
        b.expiryDate,
        b.storageLocation || null,
      ]
    );
    await recordAuditLog(req, {
      action: 'CREATE_MEDICINE',
      module: 'pharmacy',
      entityType: 'medicine',
      entityId: r.lastInsertRowid,
      details: { sku: b.sku, name: b.name },
    });
    const med = await db.get('SELECT * FROM medicines WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ medicine: med });
  } catch (err) {
    return next(err);
  }
});

router.put('/medicines/:id', authenticate, authorize('pharmacy', 'write'), validateBody(medicineSchema.partial()), async (req, res, next) => {
  try {
    const ex = await db.get('SELECT * FROM medicines WHERE id = ?', [req.params.id]);
    if (!ex) return res.status(404).json({ error: 'Medicine not found' });
    const b = req.body;
    await db.run(
      `UPDATE medicines
       SET name = ?, generic_name = ?, category_id = ?, supplier_id = ?, manufacturer = ?, dosage_form = ?,
           strength = ?, unit_price = ?, selling_price = ?, stock_quantity = ?, reorder_level = ?,
           batch_number = ?, expiry_date = ?, storage_location = ?, updated_at = ?
       WHERE id = ?`,
      [
        b.name ?? ex.name,
        b.genericName !== undefined ? b.genericName : ex.generic_name,
        b.categoryId ?? ex.category_id,
        b.supplierId !== undefined ? b.supplierId : ex.supplier_id,
        b.manufacturer !== undefined ? b.manufacturer : ex.manufacturer,
        b.dosageForm ?? ex.dosage_form,
        b.strength !== undefined ? b.strength : ex.strength,
        b.unitPrice !== undefined ? b.unitPrice : ex.unit_price,
        b.sellingPrice !== undefined ? b.sellingPrice : ex.selling_price,
        b.stockQuantity !== undefined ? b.stockQuantity : ex.stock_quantity,
        b.reorderLevel !== undefined ? b.reorderLevel : ex.reorder_level,
        b.batchNumber ?? ex.batch_number,
        b.expiryDate ?? ex.expiry_date,
        b.storageLocation !== undefined ? b.storageLocation : ex.storage_location,
        nowISO(),
        ex.id,
      ]
    );
    const updated = await db.get('SELECT * FROM medicines WHERE id = ?', [ex.id]);
    return res.json({ medicine: updated });
  } catch (err) {
    return next(err);
  }
});

router.post('/categories', authenticate, authorize('pharmacy', 'write'), async (req, res, next) => {
  try {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: 'Category name is required' });
    const r = await db.run('INSERT INTO medicine_categories (name, description) VALUES (?, ?)', [name, description || null]);
    const category = await db.get('SELECT * FROM medicine_categories WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ category });
  } catch (err) {
    return next(err);
  }
});

router.get('/prescriptions', authenticate, authorize('pharmacy', 'read'), async (req, res, next) => {
  try {
    const params = [];
    let where = '';
    if (req.user.roleSlug === 'patient' && req.user.patientId) {
      where = 'WHERE rx.patient_id = ?';
      params.push(req.user.patientId);
    }
    const prescriptions = await db.all(
      `SELECT rx.*, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              u.full_name AS doctor_name
       FROM prescriptions rx
       JOIN patients p ON p.id = rx.patient_id
       JOIN doctors doc ON doc.id = rx.doctor_id
       JOIN users u ON u.id = doc.user_id
       ${where}
       ORDER BY rx.id DESC`,
      params
    );
    const items = await db.all('SELECT * FROM prescription_items');
    const itemMap = new Map();
    for (const it of items) {
      if (!itemMap.has(it.prescription_id)) itemMap.set(it.prescription_id, []);
      itemMap.get(it.prescription_id).push(it);
    }
    return res.json({
      prescriptions: prescriptions.map((rx) => ({ ...rx, items: itemMap.get(rx.id) || [] })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/prescriptions/:id/dispense', authenticate, authorize('pharmacy', 'write'), async (req, res, next) => {
  try {
    const rx = await db.get('SELECT * FROM prescriptions WHERE id = ?', [req.params.id]);
    if (!rx) return res.status(404).json({ error: 'Prescription not found' });
    if (rx.status === 'Dispensed') return res.status(400).json({ error: 'Prescription already dispensed' });

    const paymentMethod = req.body.paymentMethod || 'Cash';
    const items = await db.all('SELECT * FROM prescription_items WHERE prescription_id = ?', [rx.id]);
    const saleCode = await generateCode('SAL', 'pharmacy_sales', 'sale_code');
    const invNum = await generateCode('INV', 'invoices', 'invoice_number');
    const payCode = await generateCode('PAY', 'payments', 'payment_code');
    const finCode = await generateCode('FIN', 'financial_transactions', 'transaction_code');
    const now = nowISO();
    const today = todayISO();

    const result = await db.transaction(async (tx) => {
      let subtotal = 0;
      const saleItems = [];

      for (const item of items) {
        const qtyToDispense = Number(item.quantity - item.dispensed_qty);
        if (qtyToDispense <= 0) continue;

        let unitPrice = 5;
        if (item.medicine_id) {
          const med = await tx.get('SELECT * FROM medicines WHERE id = ?', [item.medicine_id]);
          if (!med) continue;
          if (med.stock_quantity < qtyToDispense) {
            const e = new Error(`Insufficient stock for ${med.name} (Available: ${med.stock_quantity})`);
            e.status = 400;
            throw e;
          }
          if (med.expiry_date <= today) {
            const e = new Error(`Cannot dispense expired medicine: ${med.name} (Expired ${med.expiry_date})`);
            e.status = 400;
            throw e;
          }
          unitPrice = Number(med.selling_price);
          const newQty = med.stock_quantity - qtyToDispense;
          await tx.run('UPDATE medicines SET stock_quantity = ?, updated_at = ? WHERE id = ?', [newQty, now, med.id]);
          if (newQty <= med.reorder_level) {
            await tx.run(
              `INSERT INTO notifications (target_role, type, title, message, link, is_read)
               VALUES ('pharmacist', 'Low Stock', ?, ?, '/pharmacy', 0)`,
              [`Low Stock: ${med.name}`, `Remaining stock is ${newQty} (reorder level ${med.reorder_level}).`]
            );
          }
        }
        const lineTotal = Number((unitPrice * qtyToDispense).toFixed(2));
        subtotal += lineTotal;
        saleItems.push({ medicineId: item.medicine_id, name: item.medicine_name, qty: qtyToDispense, unitPrice, lineTotal });
        await tx.run('UPDATE prescription_items SET dispensed_qty = quantity WHERE id = ?', [item.id]);
      }

      const settings = await tx.get('SELECT tax_rate_default FROM hospital_settings LIMIT 1');
      const taxRate = Number(settings?.tax_rate_default || 5);
      const tax = Number(((subtotal * taxRate) / 100).toFixed(2));
      const total = Number((subtotal + tax).toFixed(2));

      const invRes = await tx.run(
        `INSERT INTO invoices (invoice_number, patient_id, billing_type, reference_id, issue_date, due_date, subtotal, discount_amount, tax_rate, tax_amount, total_amount, paid_amount, balance_due, status, notes, created_by)
         VALUES (?, ?, 'Pharmacy', ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, 'Paid', ?, ?)`,
        [invNum, rx.patient_id, rx.id, today, today, subtotal, taxRate, tax, total, total, `Pharmacy Dispensing ${rx.prescription_code}`, req.user.id]
      );
      for (const si of saleItems) {
        await tx.run(
          `INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price)
           VALUES (?, 'Pharmacy', ?, ?, ?, ?)`,
          [invRes.lastInsertRowid, si.name, si.qty, si.unitPrice, si.lineTotal]
        );
      }

      const saleRes = await tx.run(
        `INSERT INTO pharmacy_sales (sale_code, patient_id, prescription_id, sold_by, sale_date, subtotal, discount, tax, total_amount, payment_method, payment_status, invoice_id)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'Paid', ?)`,
        [saleCode, rx.patient_id, rx.id, req.user.id, now, subtotal, tax, total, paymentMethod, invRes.lastInsertRowid]
      );
      for (const si of saleItems) {
        if (si.medicineId) {
          await tx.run(
            `INSERT INTO pharmacy_sale_items (sale_id, medicine_id, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?)`,
            [saleRes.lastInsertRowid, si.medicineId, si.qty, si.unitPrice, si.lineTotal]
          );
        }
      }

      const payRes = await tx.run(
        `INSERT INTO payments (payment_code, invoice_id, patient_id, amount, payment_method, payment_type, payment_date, notes, received_by)
         VALUES (?, ?, ?, ?, ?, 'Payment', ?, ?, ?)`,
        [payCode, invRes.lastInsertRowid, rx.patient_id, total, paymentMethod, now, `Pharmacy Sale ${saleCode}`, req.user.id]
      );

      await tx.run(
        `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, reference_type, reference_id, created_by)
         VALUES (?, 'Income', 'Pharmacy Sales', ?, ?, ?, ?, 'payment', ?, ?)`,
        [finCode, `Pharmacy Sale ${saleCode} (${rx.prescription_code})`, total, today, paymentMethod, payRes.lastInsertRowid, req.user.id]
      );

      await tx.run("UPDATE prescriptions SET status = 'Dispensed' WHERE id = ?", [rx.id]);
      return { saleCode, invoiceNumber: invNum, total };
    });

    await recordAuditLog(req, {
      action: 'DISPENSE_PRESCRIPTION',
      module: 'pharmacy',
      entityType: 'prescription',
      entityId: rx.id,
      details: result,
    });
    return res.json({ message: 'Prescription dispensed & billed', ...result });
  } catch (err) {
    return next(err);
  }
});

router.get('/sales', authenticate, authorize('pharmacy', 'read'), async (_req, res, next) => {
  try {
    const sales = await db.all(
      `SELECT ps.*, p.first_name || ' ' || p.last_name AS patient_name, u.full_name AS sold_by_name
       FROM pharmacy_sales ps
       LEFT JOIN patients p ON p.id = ps.patient_id
       LEFT JOIN users u ON u.id = ps.sold_by
       ORDER BY ps.id DESC`
    );
    return res.json({ sales });
  } catch (err) {
    return next(err);
  }
});

router.post('/sales', authenticate, authorize('pharmacy', 'write'), async (req, res, next) => {
  try {
    const { patientId, items, discount = 0, paymentMethod = 'Cash' } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one medicine item is required' });
    }
    const saleCode = await generateCode('SAL', 'pharmacy_sales', 'sale_code');
    const finCode = await generateCode('FIN', 'financial_transactions', 'transaction_code');
    const today = todayISO();
    const now = nowISO();

    const saleId = await db.transaction(async (tx) => {
      let subtotal = 0;
      const resolved = [];
      for (const item of items) {
        const med = await tx.get('SELECT * FROM medicines WHERE id = ?', [item.medicineId]);
        if (!med) {
          const e = new Error(`Medicine #${item.medicineId} not found`);
          e.status = 404;
          throw e;
        }
        const qty = Number(item.quantity);
        if (qty <= 0 || med.stock_quantity < qty) {
          const e = new Error(`Insufficient stock for ${med.name}`);
          e.status = 400;
          throw e;
        }
        if (med.expiry_date <= today) {
          const e = new Error(`Cannot sell expired medicine ${med.name}`);
          e.status = 400;
          throw e;
        }
        const lineTotal = Number((Number(med.selling_price) * qty).toFixed(2));
        subtotal += lineTotal;
        resolved.push({ med, qty, unitPrice: Number(med.selling_price), lineTotal });
        await tx.run('UPDATE medicines SET stock_quantity = stock_quantity - ?, updated_at = ? WHERE id = ?', [
          qty,
          now,
          med.id,
        ]);
      }

      const disc = Number(discount || 0);
      const taxable = Math.max(0, subtotal - disc);
      const tax = Number((taxable * 0.05).toFixed(2));
      const total = Number((taxable + tax).toFixed(2));

      const sRes = await tx.run(
        `INSERT INTO pharmacy_sales (sale_code, patient_id, sold_by, sale_date, subtotal, discount, tax, total_amount, payment_method, payment_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Paid')`,
        [saleCode, patientId || null, req.user.id, now, subtotal, disc, tax, total, paymentMethod]
      );
      for (const r of resolved) {
        await tx.run(
          `INSERT INTO pharmacy_sale_items (sale_id, medicine_id, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?)`,
          [sRes.lastInsertRowid, r.med.id, r.qty, r.unitPrice, r.lineTotal]
        );
      }

      await tx.run(
        `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, reference_type, reference_id, created_by)
         VALUES (?, 'Income', 'Pharmacy Sales', ?, ?, ?, ?, 'pharmacy_sale', ?, ?)`,
        [finCode, `Direct Pharmacy Sale ${saleCode}`, total, today, paymentMethod, sRes.lastInsertRowid, req.user.id]
      );
      return sRes.lastInsertRowid;
    });

    const sale = await db.get('SELECT * FROM pharmacy_sales WHERE id = ?', [saleId]);
    return res.status(201).json({ sale });
  } catch (err) {
    return next(err);
  }
});

router.get('/purchase-orders', authenticate, authorize('pharmacy', 'read'), async (_req, res, next) => {
  try {
    const orders = await db.all(
      `SELECT po.*, s.name AS supplier_name, u.full_name AS created_by_name
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN users u ON u.id = po.created_by
       WHERE po.order_type = 'Pharmacy'
       ORDER BY po.id DESC`
    );
    const items = await db.all("SELECT * FROM purchase_order_items WHERE item_type = 'medicine'");
    const map = new Map();
    for (const it of items) {
      if (!map.has(it.purchase_order_id)) map.set(it.purchase_order_id, []);
      map.get(it.purchase_order_id).push(it);
    }
    return res.json({ orders: orders.map((o) => ({ ...o, items: map.get(o.id) || [] })) });
  } catch (err) {
    return next(err);
  }
});

router.post('/purchase-orders', authenticate, authorize('pharmacy', 'write'), async (req, res, next) => {
  try {
    const { supplierId, expectedDate, notes, items } = req.body;
    if (!supplierId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Supplier and at least one item are required' });
    }
    const poNum = await generateCode('PO', 'purchase_orders', 'po_number');
    const today = todayISO();

    const poId = await db.transaction(async (tx) => {
      let total = 0;
      const lines = [];
      for (const it of items) {
        const qty = Number(it.quantity);
        const cost = Number(it.unitCost);
        const lineTotal = Number((qty * cost).toFixed(2));
        total += lineTotal;
        const med = it.medicineId ? await tx.get('SELECT name FROM medicines WHERE id = ?', [it.medicineId]) : null;
        lines.push({ ...it, qty, cost, lineTotal, itemName: med?.name || it.itemName || 'Medicine' });
      }
      const r = await tx.run(
        `INSERT INTO purchase_orders (po_number, supplier_id, order_type, order_date, expected_date, total_amount, status, notes, created_by)
         VALUES (?, ?, 'Pharmacy', ?, ?, ?, 'Ordered', ?, ?)`,
        [poNum, supplierId, today, expectedDate || null, total, notes || null, req.user.id]
      );
      for (const l of lines) {
        await tx.run(
          `INSERT INTO purchase_order_items (purchase_order_id, item_type, medicine_id, item_name, quantity, unit_cost, batch_number, expiry_date, total_cost)
           VALUES (?, 'medicine', ?, ?, ?, ?, ?, ?, ?)`,
          [r.lastInsertRowid, l.medicineId || null, l.itemName, l.qty, l.cost, l.batchNumber || null, l.expiryDate || null, l.lineTotal]
        );
      }
      return r.lastInsertRowid;
    });

    const po = await db.get('SELECT * FROM purchase_orders WHERE id = ?', [poId]);
    return res.status(201).json({ order: po });
  } catch (err) {
    return next(err);
  }
});

router.post('/purchase-orders/:id/receive', authenticate, authorize('pharmacy', 'write'), async (req, res, next) => {
  try {
    const po = await db.get('SELECT * FROM purchase_orders WHERE id = ?', [req.params.id]);
    if (!po) return res.status(404).json({ error: 'Purchase order not found' });
    if (po.status === 'Received') return res.status(400).json({ error: 'Purchase order already received' });

    const items = await db.all('SELECT * FROM purchase_order_items WHERE purchase_order_id = ?', [po.id]);
    const finCode = await generateCode('FIN', 'financial_transactions', 'transaction_code');
    const today = todayISO();
    const now = nowISO();

    await db.transaction(async (tx) => {
      for (const it of items) {
        if (it.medicine_id) {
          await tx.run(
            `UPDATE medicines
             SET stock_quantity = stock_quantity + ?,
                 batch_number = COALESCE(?, batch_number),
                 expiry_date = COALESCE(?, expiry_date),
                 updated_at = ?
             WHERE id = ?`,
            [it.quantity, it.batch_number, it.expiry_date, now, it.medicine_id]
          );
        }
      }
      await tx.run("UPDATE purchase_orders SET status = 'Received', received_date = ? WHERE id = ?", [today, po.id]);
      await tx.run(
        `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, reference_type, reference_id, created_by)
         VALUES (?, 'Expense', 'Pharmacy Procurement', ?, ?, ?, 'Bank Transfer', 'purchase_order', ?, ?)`,
        [finCode, `Received Pharmacy PO ${po.po_number}`, po.total_amount, today, po.id, req.user.id]
      );
    });

    await createNotification({
      targetRole: 'pharmacist',
      type: 'System',
      title: `PO ${po.po_number} Received`,
      message: 'Medicine inventory stock quantities have been updated.',
      link: '/pharmacy',
    });

    return res.json({ message: 'Purchase order received and stock updated' });
  } catch (err) {
    return next(err);
  }
});

export default router;
