import { useCallback, useEffect, useState } from 'react';
import { Package, Plus, SlidersHorizontal } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function InventoryPage() {
  const [tab, setTab] = useState('items');
  const [items, setItems] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  const [itemOpen, setItemOpen] = useState(false);
  const [adjItem, setAdjItem] = useState(null);
  const [supOpen, setSupOpen] = useState(false);

  const [itemForm, setItemForm] = useState({ name: '', category: 'Medical Supplies', supplierId: '', quantity: 50, unit: 'Boxes', minStockLevel: 15, unitCost: 25, location: 'Central Store', conditionStatus: 'Operational' });
  const [adjForm, setAdjForm] = useState({ adjustmentType: 'Stock In', quantityChange: 10, reason: '' });
  const [supForm, setSupForm] = useState({ name: '', contactPerson: '', phone: '', email: '', category: 'Both' });

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [iRes, poRes] = await Promise.all([api.get('/inventory/items'), api.get('/inventory/purchase-orders')]);
      setItems(iRes.data.items || []);
      setSuppliers(iRes.data.suppliers || []);
      setAdjustments(iRes.data.adjustments || []);
      setOrders(poRes.data.orders || []);
    } catch {
      toast.error('Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const createItem = async (e) => {
    e.preventDefault();
    try {
      await api.post('/inventory/items', itemForm);
      toast.success('Inventory item added');
      setItemOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed');
    }
  };

  const adjustStock = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/inventory/items/${adjItem.id}/adjust`, adjForm);
      toast.success('Stock adjusted');
      setAdjItem(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Adjustment failed');
    }
  };

  const createSupplier = async (e) => {
    e.preventDefault();
    try {
      await api.post('/inventory/suppliers', supForm);
      toast.success('Supplier added');
      setSupOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Inventory & Equipment</h2>
          <p className="text-sm text-slate-500">Medical supplies, biomedical equipment, suppliers, stock adjustments & alerts</p>
        </div>
        {can('inventory', 'write') && (
          <div className="flex gap-2">
            <button onClick={() => setSupOpen(true)} className="btn-secondary">+ Add Supplier</button>
            <button onClick={() => { setItemForm({ ...itemForm, supplierId: suppliers[0]?.id || '' }); setItemOpen(true); }} className="btn-primary">
              <Plus className="w-4 h-4" /> Add Item / Equipment
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button onClick={() => setTab('items')} className={tab === 'items' ? 'btn-primary' : 'btn-secondary'}>Supplies & Equipment ({items.length})</button>
        <button onClick={() => setTab('adjustments')} className={tab === 'adjustments' ? 'btn-primary' : 'btn-secondary'}>Stock Adjustments ({adjustments.length})</button>
        <button onClick={() => setTab('suppliers')} className={tab === 'suppliers' ? 'btn-primary' : 'btn-secondary'}>Suppliers ({suppliers.length})</button>
        <button onClick={() => setTab('pos')} className={tab === 'pos' ? 'btn-primary' : 'btn-secondary'}>Purchase Orders ({orders.length})</button>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : tab === 'items' ? (
        <DataTable
          columns={[
            { key: 'item_code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.item_code}</span> },
            { key: 'name', header: 'Item / Equipment', render: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-slate-500">{r.location}</p></div> },
            { key: 'category', header: 'Category' },
            { key: 'quantity', header: 'Stock', render: (r) => <Badge variant={r.quantity <= r.min_stock_level ? 'red' : 'green'}>{r.quantity} {r.unit} (min {r.min_stock_level})</Badge> },
            { key: 'unit_cost', header: 'Unit Cost', render: (r) => formatMoney(r.unit_cost) },
            { key: 'condition_status', header: 'Condition', render: (r) => <Badge>{r.condition_status}</Badge> },
            {
              key: 'actions',
              header: 'Adjust',
              render: (r) =>
                can('inventory', 'write') && (
                  <button onClick={() => { setAdjItem(r); setAdjForm({ adjustmentType: 'Stock In', quantityChange: 10, reason: '' }); }} className="btn-secondary px-2 py-1 text-xs">
                    <SlidersHorizontal className="w-3.5 h-3.5" /> Adjust
                  </button>
                ),
            },
          ]}
          data={items}
          searchPlaceholder="Search supplies or equipment..."
        />
      ) : tab === 'adjustments' ? (
        <DataTable
          columns={[
            { key: 'item_name', header: 'Item' },
            { key: 'adjustment_type', header: 'Type', render: (r) => <Badge>{r.adjustment_type}</Badge> },
            { key: 'quantity_change', header: 'Change' },
            { key: 'reason', header: 'Reason' },
            { key: 'adjusted_by_name', header: 'By' },
            { key: 'created_at', header: 'Date' },
          ]}
          data={adjustments}
        />
      ) : tab === 'suppliers' ? (
        <DataTable
          columns={[
            { key: 'name', header: 'Supplier Name' },
            { key: 'contact_person', header: 'Contact Person' },
            { key: 'phone', header: 'Phone' },
            { key: 'email', header: 'Email' },
            { key: 'category', header: 'Category' },
          ]}
          data={suppliers}
        />
      ) : (
        <DataTable
          columns={[
            { key: 'po_number', header: 'PO #' },
            { key: 'supplier_name', header: 'Supplier' },
            { key: 'order_date', header: 'Date' },
            { key: 'total_amount', header: 'Total', render: (r) => formatMoney(r.total_amount) },
            { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
          ]}
          data={orders}
        />
      )}

      <Modal open={itemOpen} onClose={() => setItemOpen(false)} title="Add Supply / Biomedical Equipment">
        <form onSubmit={createItem} className="space-y-3">
          <input required placeholder="Item Name *" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} className="input-field" />
          <div className="grid grid-cols-2 gap-3">
            <select value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} className="input-field">
              <option>Medical Supplies</option><option>Surgical Equipment</option><option>Diagnostic Equipment</option><option>Consumables</option><option>Furniture</option>
            </select>
            <select value={itemForm.supplierId} onChange={(e) => setItemForm({ ...itemForm, supplierId: e.target.value })} className="input-field">
              <option value="">No supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input type="number" placeholder="Initial Qty" value={itemForm.quantity} onChange={(e) => setItemForm({ ...itemForm, quantity: e.target.value })} className="input-field" />
            <input placeholder="Unit (Boxes/Units)" value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} className="input-field" />
            <input type="number" placeholder="Min Stock Alert" value={itemForm.minStockLevel} onChange={(e) => setItemForm({ ...itemForm, minStockLevel: e.target.value })} className="input-field" />
            <input type="number" step="0.01" placeholder="Unit Cost" value={itemForm.unitCost} onChange={(e) => setItemForm({ ...itemForm, unitCost: e.target.value })} className="input-field" />
          </div>
          <input placeholder="Storage Location" value={itemForm.location} onChange={(e) => setItemForm({ ...itemForm, location: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setItemOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save Item</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(adjItem)} onClose={() => setAdjItem(null)} title={`Adjust Stock — ${adjItem?.name}`}>
        <form onSubmit={adjustStock} className="space-y-3">
          <select value={adjForm.adjustmentType} onChange={(e) => setAdjForm({ ...adjForm, adjustmentType: e.target.value })} className="input-field">
            <option>Stock In</option><option>Stock Out</option><option>Damaged</option><option>Expired</option><option>Audit Correction</option>
          </select>
          <input type="number" min="1" required placeholder="Quantity" value={adjForm.quantityChange} onChange={(e) => setAdjForm({ ...adjForm, quantityChange: e.target.value })} className="input-field" />
          <input required placeholder="Reason" value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdjItem(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Apply Adjustment</button>
          </div>
        </form>
      </Modal>

      <Modal open={supOpen} onClose={() => setSupOpen(false)} title="Add Supplier">
        <form onSubmit={createSupplier} className="space-y-3">
          <input required placeholder="Supplier Name *" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="input-field" />
          <input placeholder="Contact Person" value={supForm.contactPerson} onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })} className="input-field" />
          <input required placeholder="Phone *" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="input-field" />
          <input type="email" placeholder="Email" value={supForm.email} onChange={(e) => setSupForm({ ...supForm, email: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSupOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save Supplier</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
