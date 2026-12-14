import { useCallback, useEffect, useState } from 'react';
import { Pill, Plus, Edit, ShoppingCart, PackageCheck, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function PharmacyPage() {
  const [tab, setTab] = useState('inventory');
  const [medicines, setMedicines] = useState([]);
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [alerts, setAlerts] = useState({ lowStock: 0, expired: 0, expiringSoon: 0 });
  const [prescriptions, setPrescriptions] = useState([]);
  const [sales, setSales] = useState([]);
  const [orders, setOrders] = useState([]);
  const [patients, setPatients] = useState([]);
  const [alertFilter, setAlertFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [medModal, setMedModal] = useState(false);
  const [editingMed, setEditingMed] = useState(null);
  const [medForm, setMedForm] = useState({});
  const [saleModal, setSaleModal] = useState(false);
  const [saleForm, setSaleForm] = useState({ patientId: '', medicineId: '', quantity: 1, paymentMethod: 'Cash' });
  const [poModal, setPoModal] = useState(false);
  const [poForm, setPoForm] = useState({ supplierId: '', medicineId: '', quantity: 100, unitCost: 1.0, batchNumber: 'BCH-NEW-01', expiryDate: '2028-01-01' });

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, rxRes, sRes, poRes, pRes] = await Promise.all([
        api.get('/pharmacy/medicines', { params: { alert: alertFilter || undefined } }).catch(() => ({ data: {} })),
        api.get('/pharmacy/prescriptions'),
        api.get('/pharmacy/sales').catch(() => ({ data: {} })),
        api.get('/pharmacy/purchase-orders').catch(() => ({ data: {} })),
        can('patients', 'read') ? api.get('/patients', { params: { limit: 100 } }).catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
      ]);
      setMedicines(mRes.data.medicines || []);
      setCategories(mRes.data.categories || []);
      setSuppliers(mRes.data.suppliers || []);
      setAlerts(mRes.data.alerts || { lowStock: 0, expired: 0, expiringSoon: 0 });
      setPrescriptions(rxRes.data.prescriptions || []);
      setSales(sRes.data.sales || []);
      setOrders(poRes.data.orders || []);
      setPatients(pRes.data.patients || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load pharmacy data');
    } finally {
      setLoading(false);
    }
  }, [alertFilter, can, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveMed = async (e) => {
    e.preventDefault();
    try {
      if (editingMed) {
        await api.put(`/pharmacy/medicines/${editingMed.id}`, medForm);
        toast.success('Medicine updated');
      } else {
        await api.post('/pharmacy/medicines', medForm);
        toast.success('Medicine added to pharmacy inventory');
      }
      setMedModal(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save medicine');
    }
  };

  const handleDispense = async (rxId) => {
    try {
      const res = await api.post(`/pharmacy/prescriptions/${rxId}/dispense`, { paymentMethod: 'Card' });
      toast.success(`Dispensed! Sale ${res.data.saleCode} & Invoice ${res.data.invoiceNumber}`);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Dispense failed');
    }
  };

  const handleDirectSale = async (e) => {
    e.preventDefault();
    try {
      await api.post('/pharmacy/sales', {
        patientId: saleForm.patientId || null,
        paymentMethod: saleForm.paymentMethod,
        items: [{ medicineId: Number(saleForm.medicineId), quantity: Number(saleForm.quantity) }],
      });
      toast.success('Medicine sale completed');
      setSaleModal(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Sale failed');
    }
  };

  const handleCreatePo = async (e) => {
    e.preventDefault();
    try {
      await api.post('/pharmacy/purchase-orders', {
        supplierId: Number(poForm.supplierId),
        items: [{
          medicineId: Number(poForm.medicineId),
          quantity: Number(poForm.quantity),
          unitCost: Number(poForm.unitCost),
          batchNumber: poForm.batchNumber,
          expiryDate: poForm.expiryDate,
        }],
      });
      toast.success('Purchase Order created');
      setPoModal(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'PO failed');
    }
  };

  const receivePo = async (id) => {
    try {
      await api.post(`/pharmacy/purchase-orders/${id}/receive`);
      toast.success('Purchase Order received & stock updated');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Receive failed');
    }
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Pharmacy Management</h2>
          <p className="text-sm text-slate-500">Medicine stock, batch/expiry tracking, prescription dispensing, sales & purchase orders</p>
        </div>
        {can('pharmacy', 'write') && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setSaleForm({ patientId: '', medicineId: medicines[0]?.id || '', quantity: 1, paymentMethod: 'Cash' }); setSaleModal(true); }} className="btn-teal">
              <ShoppingCart className="w-4 h-4" /> POS Sale
            </button>
            <button onClick={() => { setPoForm({ ...poForm, supplierId: suppliers[0]?.id || '', medicineId: medicines[0]?.id || '' }); setPoModal(true); }} className="btn-secondary">
              <PackageCheck className="w-4 h-4" /> New PO
            </button>
            <button
              onClick={() => {
                setEditingMed(null);
                setMedForm({ sku: `MED-${Date.now().toString().slice(-4)}`, categoryId: categories[0]?.id || '', supplierId: suppliers[0]?.id || '', dosageForm: 'Tablet', unitPrice: 1, sellingPrice: 2.5, stockQuantity: 100, reorderLevel: 25, batchNumber: 'BCH-2026-01', expiryDate: '2028-06-30' });
                setMedModal(true);
              }}
              className="btn-primary"
            >
              <Plus className="w-4 h-4" /> Add Medicine
            </button>
          </div>
        )}
      </div>

      {(alerts.lowStock > 0 || alerts.expired > 0 || alerts.expiringSoon > 0) && (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setAlertFilter(alertFilter === 'low_stock' ? '' : 'low_stock')} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${alertFilter === 'low_stock' ? 'bg-amber-600 text-white border-amber-600' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
            <AlertTriangle className="w-3.5 h-3.5" /> Low Stock ({alerts.lowStock})
          </button>
          <button onClick={() => setAlertFilter(alertFilter === 'expired' ? '' : 'expired')} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${alertFilter === 'expired' ? 'bg-rose-600 text-white border-rose-600' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
            <AlertTriangle className="w-3.5 h-3.5" /> Expired ({alerts.expired})
          </button>
          <button onClick={() => setAlertFilter(alertFilter === 'expiring_soon' ? '' : 'expiring_soon')} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${alertFilter === 'expiring_soon' ? 'bg-sky-600 text-white border-sky-600' : 'bg-sky-50 text-sky-800 border-sky-200'}`}>
            Expiring &lt;30d ({alerts.expiringSoon})
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'inventory', label: `Medicines (${medicines.length})` },
          { id: 'rx', label: `Prescriptions (${prescriptions.length})` },
          { id: 'sales', label: `Sales (${sales.length})` },
          { id: 'pos', label: `Purchase Orders (${orders.length})` },
        ].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={tab === t.id ? 'btn-primary' : 'btn-secondary'}>
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : tab === 'inventory' ? (
        <DataTable
          columns={[
            { key: 'sku', header: 'SKU', render: (r) => <span className="font-mono text-xs">{r.sku}</span> },
            { key: 'name', header: 'Medicine', render: (r) => <div><p className="font-semibold">{r.name}</p><p className="text-xs text-slate-500">{r.generic_name} • {r.dosage_form}</p></div> },
            { key: 'category_name', header: 'Category' },
            { key: 'batch_number', header: 'Batch' },
            { key: 'stock_quantity', header: 'Stock', render: (r) => <Badge variant={r.stock_quantity <= r.reorder_level ? 'red' : 'green'}>{r.stock_quantity} (min {r.reorder_level})</Badge> },
            { key: 'selling_price', header: 'Price', render: (r) => formatMoney(r.selling_price) },
            { key: 'expiry_date', header: 'Expiry', render: (r) => <span className={r.expiry_date <= today ? 'text-rose-600 font-bold' : ''}>{r.expiry_date}</span> },
            {
              key: 'actions',
              header: 'Edit',
              render: (r) =>
                can('pharmacy', 'write') && (
                  <button
                    onClick={() => {
                      setEditingMed(r);
                      setMedForm({
                        sku: r.sku,
                        name: r.name,
                        genericName: r.generic_name,
                        categoryId: r.category_id,
                        supplierId: r.supplier_id || '',
                        dosageForm: r.dosage_form,
                        strength: r.strength,
                        unitPrice: r.unit_price,
                        sellingPrice: r.selling_price,
                        stockQuantity: r.stock_quantity,
                        reorderLevel: r.reorder_level,
                        batchNumber: r.batch_number,
                        expiryDate: r.expiry_date,
                        storageLocation: r.storage_location || '',
                      });
                      setMedModal(true);
                    }}
                    className="btn-secondary px-2 py-1 text-xs"
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </button>
                ),
            },
          ]}
          data={medicines}
          searchPlaceholder="Search medicines, generic name, batch..."
        />
      ) : tab === 'rx' ? (
        <DataTable
          columns={[
            { key: 'prescription_code', header: 'Rx Code', render: (r) => <span className="font-mono text-xs font-semibold">{r.prescription_code}</span> },
            { key: 'patient_name', header: 'Patient' },
            { key: 'doctor_name', header: 'Doctor' },
            { key: 'items', header: 'Items', render: (r) => <span className="text-xs">{r.items.map((i) => `${i.medicine_name} x${i.quantity}`).join(', ')}</span> },
            { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
            {
              key: 'actions',
              header: 'Dispense',
              render: (r) =>
                can('pharmacy', 'write') && r.status !== 'Dispensed' && (
                  <button onClick={() => handleDispense(r.id)} className="btn-teal px-2.5 py-1 text-xs">
                    <Pill className="w-3.5 h-3.5" /> Dispense & Bill
                  </button>
                ),
            },
          ]}
          data={prescriptions}
          searchPlaceholder="Search prescriptions..."
        />
      ) : tab === 'sales' ? (
        <DataTable
          columns={[
            { key: 'sale_code', header: 'Sale Code' },
            { key: 'patient_name', header: 'Patient', render: (r) => r.patient_name || 'Walk-in' },
            { key: 'sale_date', header: 'Date' },
            { key: 'payment_method', header: 'Method' },
            { key: 'total_amount', header: 'Total', render: (r) => formatMoney(r.total_amount) },
            { key: 'payment_status', header: 'Status', render: (r) => <Badge>{r.payment_status}</Badge> },
          ]}
          data={sales}
        />
      ) : (
        <DataTable
          columns={[
            { key: 'po_number', header: 'PO #' },
            { key: 'supplier_name', header: 'Supplier' },
            { key: 'order_date', header: 'Order Date' },
            { key: 'total_amount', header: 'Total', render: (r) => formatMoney(r.total_amount) },
            { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
            {
              key: 'actions',
              header: 'Action',
              render: (r) =>
                can('pharmacy', 'write') && r.status !== 'Received' && (
                  <button onClick={() => receivePo(r.id)} className="btn-teal px-2.5 py-1 text-xs">
                    Receive Stock
                  </button>
                ),
            },
          ]}
          data={orders}
        />
      )}

      {/* Add/Edit Medicine Modal */}
      <Modal open={medModal} onClose={() => setMedModal(false)} title={editingMed ? 'Edit Medicine' : 'Add Medicine'}>
        <form onSubmit={handleSaveMed} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="SKU *" value={medForm.sku || ''} onChange={(e) => setMedForm({ ...medForm, sku: e.target.value })} className="input-field" />
            <input required placeholder="Medicine Name *" value={medForm.name || ''} onChange={(e) => setMedForm({ ...medForm, name: e.target.value })} className="input-field" />
            <input placeholder="Generic Name" value={medForm.genericName || ''} onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })} className="input-field" />
            <select required value={medForm.categoryId || ''} onChange={(e) => setMedForm({ ...medForm, categoryId: e.target.value })} className="input-field">
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input required placeholder="Dosage Form (Tablet/Syrup)" value={medForm.dosageForm || ''} onChange={(e) => setMedForm({ ...medForm, dosageForm: e.target.value })} className="input-field" />
            <input placeholder="Strength (e.g., 500mg)" value={medForm.strength || ''} onChange={(e) => setMedForm({ ...medForm, strength: e.target.value })} className="input-field" />
            <input type="number" step="0.01" required placeholder="Cost Price" value={medForm.unitPrice ?? 0} onChange={(e) => setMedForm({ ...medForm, unitPrice: e.target.value })} className="input-field" />
            <input type="number" step="0.01" required placeholder="Selling Price" value={medForm.sellingPrice ?? 0} onChange={(e) => setMedForm({ ...medForm, sellingPrice: e.target.value })} className="input-field" />
            <input type="number" required placeholder="Stock Qty" value={medForm.stockQuantity ?? 0} onChange={(e) => setMedForm({ ...medForm, stockQuantity: e.target.value })} className="input-field" />
            <input type="number" required placeholder="Reorder Level" value={medForm.reorderLevel ?? 20} onChange={(e) => setMedForm({ ...medForm, reorderLevel: e.target.value })} className="input-field" />
            <input required placeholder="Batch Number" value={medForm.batchNumber || ''} onChange={(e) => setMedForm({ ...medForm, batchNumber: e.target.value })} className="input-field" />
            <input type="date" required value={medForm.expiryDate || ''} onChange={(e) => setMedForm({ ...medForm, expiryDate: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setMedModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save Medicine</button>
          </div>
        </form>
      </Modal>

      {/* POS Sale Modal */}
      <Modal open={saleModal} onClose={() => setSaleModal(false)} title="Pharmacy POS Sale">
        <form onSubmit={handleDirectSale} className="space-y-4">
          <select value={saleForm.patientId} onChange={(e) => setSaleForm({ ...saleForm, patientId: e.target.value })} className="input-field">
            <option value="">Walk-in Customer</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.patient_code} — {p.first_name} {p.last_name}</option>)}
          </select>
          <select required value={saleForm.medicineId} onChange={(e) => setSaleForm({ ...saleForm, medicineId: e.target.value })} className="input-field">
            {medicines.map((m) => <option key={m.id} value={m.id}>{m.name} — {formatMoney(m.selling_price)} (Stock: {m.stock_quantity})</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="number" min="1" required value={saleForm.quantity} onChange={(e) => setSaleForm({ ...saleForm, quantity: e.target.value })} className="input-field" />
            <select value={saleForm.paymentMethod} onChange={(e) => setSaleForm({ ...saleForm, paymentMethod: e.target.value })} className="input-field">
              <option>Cash</option><option>Card</option><option>Bank Transfer</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSaleModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-teal">Complete Sale</button>
          </div>
        </form>
      </Modal>

      {/* PO Modal */}
      <Modal open={poModal} onClose={() => setPoModal(false)} title="Create Pharmacy Purchase Order">
        <form onSubmit={handleCreatePo} className="space-y-4">
          <select required value={poForm.supplierId} onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })} className="input-field">
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select required value={poForm.medicineId} onChange={(e) => setPoForm({ ...poForm, medicineId: e.target.value })} className="input-field">
            {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="number" min="1" required placeholder="Quantity" value={poForm.quantity} onChange={(e) => setPoForm({ ...poForm, quantity: e.target.value })} className="input-field" />
            <input type="number" step="0.01" required placeholder="Unit Cost" value={poForm.unitCost} onChange={(e) => setPoForm({ ...poForm, unitCost: e.target.value })} className="input-field" />
            <input required placeholder="New Batch #" value={poForm.batchNumber} onChange={(e) => setPoForm({ ...poForm, batchNumber: e.target.value })} className="input-field" />
            <input type="date" required value={poForm.expiryDate} onChange={(e) => setPoForm({ ...poForm, expiryDate: e.target.value })} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPoModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Submit Purchase Order</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
