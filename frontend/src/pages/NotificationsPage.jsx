import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import Badge from '../components/ui/Badge';
import LoadingSpinner from '../components/ui/LoadingSpinner';

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const navigate = useNavigate();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/notifications');
      setNotifications(res.data.notifications || []);
    } catch {
      toast.error('Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const markRead = async (n) => {
    await api.patch(`/notifications/${n.id}/read`);
    if (n.link) navigate(n.link);
    else loadData();
  };

  const markAllRead = async () => {
    await api.post('/notifications/read-all');
    toast.success('All notifications marked as read');
    loadData();
  };

  const scanAlerts = async () => {
    try {
      const res = await api.post('/notifications/scan-alerts');
      toast.success(res.data.message);
      loadData();
    } catch {
      toast.error('Alert scan failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Notifications & Clinical Alerts</h2>
          <p className="text-sm text-slate-500">Appointment reminders, payment alerts, low stock, medicine expiry & lab notifications</p>
        </div>
        <div className="flex gap-2">
          <button onClick={scanAlerts} className="btn-secondary">
            <RefreshCw className="w-4 h-4" /> Scan Live Alerts
          </button>
          <button onClick={markAllRead} className="btn-primary">
            <CheckCheck className="w-4 h-4" /> Mark All Read
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`card p-4 flex items-start justify-between gap-4 ${
                !n.is_read ? 'border-l-4 border-l-sky-600 bg-sky-50/40 dark:bg-sky-950/20' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <Bell className={`w-5 h-5 mt-0.5 ${!n.is_read ? 'text-sky-600' : 'text-slate-400'}`} />
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-semibold text-sm text-slate-900 dark:text-white">{n.title}</h4>
                    <Badge variant={n.type === 'Emergency' || n.type === 'Medicine Expiry' ? 'red' : 'blue'}>{n.type}</Badge>
                    {!n.is_read && <Badge variant="teal">Unread</Badge>}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{n.message}</p>
                  <p className="text-xs text-slate-400 mt-1">{n.created_at}</p>
                </div>
              </div>
              <button onClick={() => markRead(n)} className="btn-secondary text-xs shrink-0">
                {n.link ? 'Open Module' : 'Mark Read'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
