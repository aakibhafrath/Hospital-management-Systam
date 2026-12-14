import { useCallback, useEffect, useState } from 'react';
import { Wallet, TrendingUp, TrendingDown, DollarSign, Plus } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import StatCard from '../components/ui/StatCard';
import DataTable from '../components/ui/DataTable';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function FinancePage() {
  const [summary, setSummary] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [typeFilter, setTypeFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ type: 'Expense', category: 'Utilities & Maintenance', description: '', amount: '', paymentMethod: 'Bank Transfer' });

  const toast = useToast();
  const { formatMoney } = useSettings();
  const { can } = useAuth();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, tRes] = await Promise.all([
        api.get('/finance/summary'),
        api.get('/finance/transactions', { params: { type: typeFilter } }),
      ]);
      setSummary(sRes.data);
      setTransactions(tRes.data.transactions || []);
    } catch {
      toast.error('Failed to load finance ledger');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAdd = async (e) => {
    e.preventDefault();
    try {
      await api.post('/finance/transactions', form);
      toast.success(`${form.type} entry recorded`);
      setModalOpen(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save transaction');
    }
  };

  if (loading || !summary) return <LoadingSpinner />;

  const { pnl, dailySeries } = summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Finance & Accounting (P&amp;L)</h2>
          <p className="text-sm text-slate-500">Income, expenses, daily cashflow, outstanding receivables & profit/loss analytics</p>
        </div>
        {can('finance', 'write') && (
          <button onClick={() => setModalOpen(true)} className="btn-primary">
            <Plus className="w-4 h-4" /> Record Transaction
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Income" value={formatMoney(pnl.totalIncome)} icon={TrendingUp} color="emerald" subtitle={`This month: ${formatMoney(pnl.monthIncome)}`} />
        <StatCard title="Total Expenses" value={formatMoney(pnl.totalExpense)} icon={TrendingDown} color="rose" subtitle={`This month: ${formatMoney(pnl.monthExpense)}`} />
        <StatCard title="Net Profit / Loss" value={formatMoney(pnl.netProfit)} icon={Wallet} color={pnl.netProfit >= 0 ? 'teal' : 'rose'} subtitle={`Month P&L: ${formatMoney(pnl.monthProfit)}`} />
        <StatCard title="Outstanding Receivables" value={formatMoney(pnl.outstandingAmount)} icon={DollarSign} color="amber" subtitle={`${pnl.outstandingCount} unpaid/partial bills`} />
      </div>

      <div className="card p-5">
        <h3 className="text-base font-semibold mb-4">Daily Income vs Expense</h3>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dailySeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="income" name="Income" fill="#0d9488" radius={[4, 4, 0, 0]} />
              <Bar dataKey="expense" name="Expense" fill="#e11d48" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <DataTable
        columns={[
          { key: 'transaction_code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.transaction_code}</span> },
          { key: 'transaction_date', header: 'Date' },
          { key: 'type', header: 'Type', render: (r) => <Badge variant={r.type === 'Income' ? 'green' : 'red'}>{r.type}</Badge> },
          { key: 'category', header: 'Category' },
          { key: 'description', header: 'Description' },
          { key: 'payment_method', header: 'Method' },
          { key: 'amount', header: 'Amount', render: (r) => <span className={r.type === 'Income' ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}>{formatMoney(r.amount)}</span> },
        ]}
        data={transactions}
        searchPlaceholder="Search transactions..."
        filters={
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="input-field w-auto">
            <option value="all">All Types</option>
            <option value="Income">Income Only</option>
            <option value="Expense">Expense Only</option>
          </select>
        }
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Record Financial Transaction">
        <form onSubmit={handleAdd} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="input-field">
              <option>Income</option><option>Expense</option>
            </select>
            <select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })} className="input-field">
              <option>Bank Transfer</option><option>Card</option><option>Cash</option><option>Insurance</option>
            </select>
          </div>
          <input required placeholder="Category (e.g., Utilities, Insurance Claims)" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="input-field" />
          <input required placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input-field" />
          <input type="number" step="0.01" min="0.01" required placeholder="Amount ($)" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="input-field" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save Transaction</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
