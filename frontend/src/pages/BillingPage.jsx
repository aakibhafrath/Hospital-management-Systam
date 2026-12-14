import { useCallback, useEffect, useState } from 'react';
import { Receipt, Plus, CreditCard, RotateCcw, Printer, Bell, Trash2 } from 'lucide-react';
import api, { openPdfInNewTab } from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function BillingPage() {
  const [tab, setTab] = useState('invoices');
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [payInv, setPayInv] = useState(null);
  const [refundInv, setRefundInv] = useState(null);

  const [invForm, setInvForm] = useState({
    patientId: '',
    billingType: 'Consolidated',
    discountAmount: 0,
    taxRate: 5,
    notes: '',
    items: [{ itemType: 'Consultation', description: 'Specialist Consultation', quantity: 1, unitPrice: 150 }],
  });

  const [payForm, setPayForm] = useState({ amount: 0, paymentMethod: 'Card', transactionRef: '', notes: '' });
  const [refundForm, setRefundForm] = useState({ amount: 0, paymentMethod: 'Bank Transfer', notes: 'Billing adjustment' });

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [iRes, pRes, patRes] = await Promise.all([
        api.get('/billing/invoices'),
        api.get('/billing/payments').catch(() => ({ data: {} })),
        can('patients', 'read') ? api.get('/patients', { params: { limit: 100 } }).catch(() => ({ data: {} })) : Promise.resolve({ data: {} }),
      ]);
      setInvoices(iRes.data.invoices || []);
      setPayments(pRes.data.payments || []);
      setPatients(patRes.data.patients || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load billing records');
    } finally {
      setLoading(false);
    }
  }, [can, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateInvoice = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/billing/invoices', invForm);
      toast.success(`Invoice ${res.data.invoice.invoice_number} created`);
      setCreateOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create invoice');
    }
  };

  const handlePay = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post(`/billing/invoices/${payInv.id}/payments`, payForm);
      toast.success(`Payment ${res.data.paymentCode} recorded`);
      setPayInv(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Payment failed');
    }
  };

  const handleRefund = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post(`/billing/invoices/${refundInv.id}/refund`, refundForm);
      toast.success(`Refund ${res.data.refundCode} processed`);
      setRefundInv(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Refund failed');
    }
  };

  const sendReminder = async (id) => {
    try {
      await api.post(`/billing/invoices/${id}/remind`);
      toast.success('Payment reminder sent');
    } catch {
      toast.error('Failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Billing & Payment Management</h2>
          <p className="text-sm text-slate-500">Invoices, partial payments, tax/discounts, PDF receipts, refunds & reminders</p>
        </div>
        {can('billing', 'write') && (
          <button
            onClick={() => {
              setInvForm({
                patientId: patients[0]?.id || '',
                billingType: 'Consolidated',
                discountAmount: 0,
                taxRate: 5,
                notes: '',
                items: [{ itemType: 'Consultation', description: 'Hospital Service', quantity: 1, unitPrice: 150 }],
              });
              setCreateOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="w-4 h-4" /> Create Invoice
          </button>
        )}
      </div>

      <div className="flex gap-2">
        <button onClick={() => setTab('invoices')} className={tab === 'invoices' ? 'btn-primary' : 'btn-secondary'}>
          <Receipt className="w-4 h-4" /> Invoices ({invoices.length})
        </button>
        <button onClick={() => setTab('payments')} className={tab === 'payments' ? 'btn-primary' : 'btn-secondary'}>
          <CreditCard className="w-4 h-4" /> Payment History ({payments.length})
        </button>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : tab === 'invoices' ? (
        <DataTable
          columns={[
            { key: 'invoice_number', header: 'Invoice #', render: (r) => <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">{r.invoice_number}</span> },
            { key: 'patient_name', header: 'Patient', render: (r) => <div><p className="font-medium">{r.patient_name}</p><p className="text-xs text-slate-500">{r.billing_type} • {r.issue_date}</p></div> },
            { key: 'total_amount', header: 'Total', render: (r) => formatMoney(r.total_amount) },
            { key: 'paid_amount', header: 'Paid', render: (r) => <span className="text-emerald-600 font-medium">{formatMoney(r.paid_amount)}</span> },
            { key: 'balance_due', header: 'Balance Due', render: (r) => <span className={Number(r.balance_due) > 0 ? 'text-rose-600 font-bold' : ''}>{formatMoney(r.balance_due)}</span> },
            { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
            {
              key: 'actions',
              header: 'Actions',
              render: (r) => (
                <div className="flex flex-wrap items-center gap-1">
                  <button onClick={() => openPdfInNewTab(`/billing/invoices/${r.id}/pdf`)} className="btn-secondary px-2 py-1 text-xs" title="PDF Invoice">
                    <Printer className="w-3.5 h-3.5" />
                  </button>
                  {can('billing', 'write') && Number(r.balance_due) > 0 && (
                    <>
                      <button
                        onClick={() => {
                          setPayInv(r);
                          setPayForm({ amount: Number(r.balance_due), paymentMethod: 'Card', transactionRef: '', notes: '' });
                        }}
                        className="btn-teal px-2 py-1 text-xs"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Pay
                      </button>
                      <button onClick={() => sendReminder(r.id)} className="btn-secondary px-2 py-1 text-xs" title="Remind">
                        <Bell className="w-3.5 h-3.5 text-amber-600" />
                      </button>
                    </>
                  )}
                  {can('billing', 'write') && Number(r.paid_amount) > 0 && (
                    <button
                      onClick={() => {
                        setRefundInv(r);
                        setRefundForm({ amount: Number(r.paid_amount), paymentMethod: 'Bank Transfer', notes: 'Refund' });
                      }}
                      className="btn-secondary px-2 py-1 text-xs"
                      title="Refund"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                    </button>
                  )}
                </div>
              ),
            },
          ]}
          data={invoices}
          searchPlaceholder="Search invoices, patient..."
        />
      ) : (
        <DataTable
          columns={[
            { key: 'payment_code', header: 'Receipt #' },
            { key: 'invoice_number', header: 'Invoice #' },
            { key: 'patient_name', header: 'Patient' },
            { key: 'payment_type', header: 'Type', render: (r) => <Badge variant={r.payment_type === 'Refund' ? 'red' : 'green'}>{r.payment_type}</Badge> },
            { key: 'payment_method', header: 'Method' },
            { key: 'amount', header: 'Amount', render: (r) => formatMoney(r.amount) },
            { key: 'payment_date', header: 'Date' },
          ]}
          data={payments}
        />
      )}

      {/* Create Invoice Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Patient Invoice" maxWidth="max-w-3xl">
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select required value={invForm.patientId} onChange={(e) => setInvForm({ ...invForm, patientId: e.target.value })} className="input-field">
              {patients.map((p) => <option key={p.id} value={p.id}>{p.patient_code} — {p.first_name} {p.last_name}</option>)}
            </select>
            <select value={invForm.billingType} onChange={(e) => setInvForm({ ...invForm, billingType: e.target.value })} className="input-field">
              <option>Consolidated</option><option>OPD</option><option>IPD</option><option>Pharmacy</option><option>Laboratory</option><option>Emergency</option>
            </select>
            <input type="number" step="0.01" placeholder="Discount ($)" value={invForm.discountAmount} onChange={(e) => setInvForm({ ...invForm, discountAmount: e.target.value })} className="input-field" />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold uppercase text-slate-500">Line Items</span>
              <button
                type="button"
                onClick={() => setInvForm({ ...invForm, items: [...invForm.items, { itemType: 'Treatment', description: '', quantity: 1, unitPrice: 50 }] })}
                className="btn-secondary text-xs"
              >
                + Add Item
              </button>
            </div>
            {invForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  value={it.itemType}
                  onChange={(e) => {
                    const copy = [...invForm.items]; copy[idx].itemType = e.target.value; setInvForm({ ...invForm, items: copy });
                  }}
                  className="input-field col-span-3 text-xs"
                >
                  <option>Consultation</option><option>Laboratory</option><option>Pharmacy</option><option>Bed</option><option>Treatment</option><option>Emergency</option><option>Other</option>
                </select>
                <input
                  required
                  placeholder="Description"
                  value={it.description}
                  onChange={(e) => {
                    const copy = [...invForm.items]; copy[idx].description = e.target.value; setInvForm({ ...invForm, items: copy });
                  }}
                  className="input-field col-span-4 text-xs"
                />
                <input
                  type="number"
                  min="1"
                  value={it.quantity}
                  onChange={(e) => {
                    const copy = [...invForm.items]; copy[idx].quantity = Number(e.target.value); setInvForm({ ...invForm, items: copy });
                  }}
                  className="input-field col-span-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  value={it.unitPrice}
                  onChange={(e) => {
                    const copy = [...invForm.items]; copy[idx].unitPrice = Number(e.target.value); setInvForm({ ...invForm, items: copy });
                  }}
                  className="input-field col-span-2 text-xs"
                />
                <button type="button" onClick={() => setInvForm({ ...invForm, items: invForm.items.filter((_, i) => i !== idx) })} className="col-span-1 text-rose-600">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Generate Invoice</button>
          </div>
        </form>
      </Modal>

      {/* Payment Modal */}
      <Modal open={Boolean(payInv)} onClose={() => setPayInv(null)} title={`Record Payment — ${payInv?.invoice_number}`}>
        <form onSubmit={handlePay} className="space-y-4">
          <p className="text-sm text-slate-600">Balance Due: <strong>{formatMoney(payInv?.balance_due)}</strong> (Partial payments supported)</p>
          <input type="number" step="0.01" min="0.01" max={payInv?.balance_due} required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="input-field" />
          <select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })} className="input-field">
            <option>Card</option><option>Cash</option><option>Bank Transfer</option><option>Insurance</option>
          </select>
          <input placeholder="Transaction Ref / Auth Code" value={payForm.transactionRef} onChange={(e) => setPayForm({ ...payForm, transactionRef: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayInv(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-teal">Confirm Payment</button>
          </div>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal open={Boolean(refundInv)} onClose={() => setRefundInv(null)} title={`Issue Refund — ${refundInv?.invoice_number}`}>
        <form onSubmit={handleRefund} className="space-y-4">
          <p className="text-sm">Paid Amount: <strong>{formatMoney(refundInv?.paid_amount)}</strong></p>
          <input type="number" step="0.01" min="0.01" max={refundInv?.paid_amount} required value={refundForm.amount} onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })} className="input-field" />
          <select value={refundForm.paymentMethod} onChange={(e) => setRefundForm({ ...refundForm, paymentMethod: e.target.value })} className="input-field">
            <option>Bank Transfer</option><option>Card</option><option>Cash</option>
          </select>
          <input required placeholder="Refund Reason" value={refundForm.notes} onChange={(e) => setRefundForm({ ...refundForm, notes: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRefundInv(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-danger">Process Refund</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
