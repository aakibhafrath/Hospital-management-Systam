import express from 'express';
import db from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import { recordAuditLog } from '../middleware/audit.js';
import { generateCode, nowISO, todayISO } from '../utils/codes.js';

const router = express.Router();

router.get('/items', authenticate, authorize('inventory', 'read'), async (req, res, next) => {
  try {
    const { search, category, lowStockOnly } = req.query;
    const conditions = [];
    const params = [];

    if (category && category !== 'all') {
      conditions.push('i.category = ?');
      params.push(category);
    }
    if (lowStockOnly === 'true') {
      conditions.push('i.quantity <= i.min_stock_level');
    }
    if (search) {
      const q = `%${search.trim()}%`;
      conditions.push('(LOWER(i.name) LIKE LOWER(?) OR LOWER(i.item_code) LIKE LOWER(?) OR LOWER(COALESCE(i.location, \'\')) LIKE LOWER(?))');
      params.push(q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const items = await db.all(
      `SELECT i.*, s.name AS supplier_name
       FROM inventory_items i
       LEFT JOIN suppliers s ON s.id = i.supplier_id
       ${where}
       ORDER BY i.name ASC`,
      params
    );
    const suppliers = await db.all('SELECT * FROM suppliers ORDER BY name ASC');
    const adjustments = await db.all(
      `SELECT ia.*, ii.name AS item_name, u.full_name AS adjusted_by_name
       FROM inventory_adjustments ia
       JOIN inventory_items ii ON ii.id = ia.item_id
       LEFT JOIN users u ON u.id = ia.adjusted_by
       ORDER BY ia.id DESC LIMIT 40`
    );
    return res.json({ items, suppliers, adjustments });
  } catch (err) {
    return next(err);
  }
});

router.post('/items', authenticate, authorize('inventory', 'write'), async (req, res, next) => {
  try {
    const { itemCode, name, category, supplierId, quantity = 0, unit = 'Units', minStockLevel = 10, unitCost = 0, location, serialNumber, warrantyExpiry, maintenanceDue, conditionStatus = 'Operational' } = req.body;
    if (!name || !category) return res.status(400).json({ error: 'Item name and category are required' });
    const code = itemCode || (await generateCode('EQP', 'inventory_items', 'item_code'));
    const r = await db.run(
      `INSERT INTO inventory_items (item_code, name, category, supplier_id, quantity, unit, min_stock_level, unit_cost, location, serial_number, warranty_expiry, maintenance_due, condition_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [code.toUpperCase(), name, category, supplierId || null, Number(quantity), unit, Number(minStockLevel), Number(unitCost), location || null, serialNumber || null, warrantyExpiry || null, maintenanceDue || null, conditionStatus]
    );
    const item = await db.get('SELECT * FROM inventory_items WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ item });
  } catch (err) {
    return next(err);
  }
});

router.put('/items/:id', authenticate, authorize('inventory', 'write'), async (req, res, next) => {
  try {
    const ex = await db.get('SELECT * FROM inventory_items WHERE id = ?', [req.params.id]);
    if (!ex) return res.status(404).json({ error: 'Inventory item not found' });
    const b = req.body;
    await db.run(
      `UPDATE inventory_items
       SET name = ?, category = ?, supplier_id = ?, unit = ?, min_stock_level = ?, unit_cost = ?, location = ?,
           serial_number = ?, warranty_expiry = ?, maintenance_due = ?, condition_status = ?, updated_at = ?
       WHERE id = ?`,
      [
        b.name ?? ex.name,
        b.category ?? ex.category,
        b.supplierId !== undefined ? b.supplierId : ex.supplier_id,
        b.unit ?? ex.unit,
        b.minStockLevel !== undefined ? Number(b.minStockLevel) : ex.min_stock_level,
        b.unitCost !== undefined ? Number(b.unitCost) : ex.unit_cost,
        b.location !== undefined ? b.location : ex.location,
        b.serialNumber !== undefined ? b.serialNumber : ex.serial_number,
        b.warrantyExpiry !== undefined ? b.warrantyExpiry : ex.warranty_expiry,
        b.maintenanceDue !== undefined ? b.maintenanceDue : ex.maintenance_due,
        b.conditionStatus ?? ex.condition_status,
        nowISO(),
        ex.id,
      ]
    );
    const updated = await db.get('SELECT * FROM inventory_items WHERE id = ?', [ex.id]);
    return res.json({ item: updated });
  } catch (err) {
    return next(err);
  }
});

router.post('/items/:id/adjust', authenticate, authorize('inventory', 'write'), async (req, res, next) => {
  try {
    const item = await db.get('SELECT * FROM inventory_items WHERE id = ?', [req.params.id]);
    if (!item) return res.status(404).json({ error: 'Item not found' });

    const { adjustmentType, quantityChange, reason } = req.body;
    const delta = Number(quantityChange || 0);
    if (!delta) return res.status(400).json({ error: 'Non-zero quantityChange is required' });

    const signedDelta = ['Stock Out', 'Damaged', 'Expired'].includes(adjustmentType) ? -Math.abs(delta) : delta;
    const nextQty = item.quantity + signedDelta;
    if (nextQty < 0) return res.status(400).json({ error: 'Resulting stock cannot be negative' });

    await db.transaction(async (tx) => {
      await tx.run('UPDATE inventory_items SET quantity = ?, updated_at = ? WHERE id = ?', [nextQty, nowISO(), item.id]);
      await tx.run(
        `INSERT INTO inventory_adjustments (item_id, adjustment_type, quantity_change, reason, adjusted_by)
         VALUES (?, ?, ?, ?, ?)`,
        [item.id, adjustmentType || 'Stock In', signedDelta, reason || null, req.user.id]
      );
      if (nextQty <= item.min_stock_level) {
        await tx.run(
          `INSERT INTO notifications (target_role, type, title, message, link, is_read)
           VALUES ('hospital-admin', 'Low Stock', ?, ?, '/inventory', 0)`,
          [`Low Inventory: ${item.name}`, `${item.name} dropped to ${nextQty} ${item.unit} (min ${item.min_stock_level}).`]
        );
      }
    });

    await recordAuditLog(req, {
      action: 'INVENTORY_ADJUST',
      module: 'inventory',
      entityType: 'inventory_item',
      entityId: item.id,
      details: { adjustmentType, signedDelta, nextQty },
    });

    return res.json({ message: 'Stock adjusted', quantity: nextQty });
  } catch (err) {
    return next(err);
  }
});

router.post('/suppliers', authenticate, authorize('inventory', 'write'), async (req, res, next) => {
  try {
    const { name, contactPerson, phone, email, address, taxId, category = 'Both' } = req.body;
    if (!name || !phone) return res.status(400).json({ error: 'Supplier name and phone are required' });
    const r = await db.run(
      `INSERT INTO suppliers (name, contact_person, phone, email, address, tax_id, category) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, contactPerson || null, phone, email || null, address || null, taxId || null, category]
    );
    const supplier = await db.get('SELECT * FROM suppliers WHERE id = ?', [r.lastInsertRowid]);
    return res.status(201).json({ supplier });
  } catch (err) {
    return next(err);
  }
});

router.get('/purchase-orders', authenticate, authorize('inventory', 'read'), async (_req, res, next) => {
  try {
    const orders = await db.all(
      `SELECT po.*, s.name AS supplier_name
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.order_type = 'Inventory'
       ORDER BY po.id DESC`
    );
    return res.json({ orders });
  } catch (err) {
    return next(err);
  }
});

router.post('/purchase-orders', authenticate, authorize('inventory', 'write'), async (req, res, next) => {
  try {
    const { supplierId, expectedDate, notes, items } = req.body;
    if (!supplierId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Supplier and items are required' });
    }
    const poNum = await generateCode('PO', 'purchase_orders', 'po_number');
    const today = todayISO();

    const poId = await db.transaction(async (tx) => {
      let total = 0;
      for (const it of items) {
        total += Number(it.quantity) * Number(it.unitCost);
      }
      const r = await tx.run(
        `INSERT INTO purchase_orders (po_number, supplier_id, order_type, order_date, expected_date, total_amount, status, notes, created_by)
         VALUES (?, ?, 'Inventory', ?, ?, ?, 'Ordered', ?, ?)`,
        [poNum, supplierId, today, expectedDate || null, Number(total.toFixed(2)), notes || null, req.user.id]
      );
      for (const it of items) {
        const invItem = it.inventoryItemId
          ? await tx.get('SELECT name FROM inventory_items WHERE id = ?', [it.inventoryItemId])
          : null;
        await tx.run(
          `INSERT INTO purchase_order_items (purchase_order_id, item_type, inventory_item_id, item_name, quantity, unit_cost, total_cost)
           VALUES (?, 'inventory', ?, ?, ?, ?, ?)`,
          [
            r.lastInsertRowid,
            it.inventoryItemId || null,
            invItem?.name || it.itemName || 'Supply Item',
            Number(it.quantity),
            Number(it.unitCost),
            Number((Number(it.quantity) * Number(it.unitCost)).toFixed(2)),
          ]
        );
      }
      return r.lastInsertRowid;
    });
    const order = await db.get('SELECT * FROM purchase_orders WHERE id = ?', [poId]);
    return res.status(201).json({ order });
  } catch (err) {
    return next(err);
  }
});

router.post('/purchase-orders/:id/receive', authenticate, authorize('inventory', 'write'), async (req, res, next) => {
  try {
    const po = await db.get('SELECT * FROM purchase_orders WHERE id = ?', [req.params.id]);
    if (!po) return res.status(404).json({ error: 'PO not found' });
    if (po.status === 'Received') return res.status(400).json({ error: 'Already received' });

    const items = await db.all('SELECT * FROM purchase_order_items WHERE purchase_order_id = ?', [po.id]);
    const today = todayISO();
    const finCode = await generateCode('FIN', 'financial_transactions', 'transaction_code');

    await db.transaction(async (tx) => {
      for (const it of items) {
        if (it.inventory_item_id) {
          await tx.run('UPDATE inventory_items SET quantity = quantity + ?, updated_at = ? WHERE id = ?', [
            it.quantity,
            nowISO(),
            it.inventory_item_id,
          ]);
        }
      }
      await tx.run("UPDATE purchase_orders SET status = 'Received', received_date = ? WHERE id = ?", [today, po.id]);
      await tx.run(
        `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, reference_type, reference_id, created_by)
         VALUES (?, 'Expense', 'Medical Equipment & Supplies', ?, ?, ?, 'Bank Transfer', 'purchase_order', ?, ?)`,
        [finCode, `Received Inventory PO ${po.po_number}`, po.total_amount, today, po.id, req.user.id]
      );
    });
    return res.json({ message: 'Inventory purchase order received' });
  } catch (err) {
    return next(err);
  }
});

export default router;
