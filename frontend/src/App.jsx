import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { SettingsProvider } from './context/SettingsContext';
import AppLayout from './components/layout/AppLayout';
import LoadingSpinner from './components/ui/LoadingSpinner';

import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import PatientsPage from './pages/PatientsPage';
import PatientProfilePage from './pages/PatientProfilePage';
import DoctorsPage from './pages/DoctorsPage';
import AppointmentsPage from './pages/AppointmentsPage';
import OpdPage from './pages/OpdPage';
import IpdPage from './pages/IpdPage';
import BedsPage from './pages/BedsPage';
import EmergencyPage from './pages/EmergencyPage';
import PharmacyPage from './pages/PharmacyPage';
import LaboratoryPage from './pages/LaboratoryPage';
import BillingPage from './pages/BillingPage';
import FinancePage from './pages/FinancePage';
import HrStaffPage from './pages/HrStaffPage';
import InventoryPage from './pages/InventoryPage';
import DepartmentsPage from './pages/DepartmentsPage';
import ReportsPage from './pages/ReportsPage';
import NotificationsPage from './pages/NotificationsPage';
import SettingsPage from './pages/SettingsPage';

function ProtectedRoute({ moduleName, children }) {
  const { user, loading, can } = useAuth();
  if (loading) return <LoadingSpinner label="Verifying hospital session..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (moduleName && !can(moduleName, 'read')) {
    return (
      <div className="card p-10 text-center max-w-lg mx-auto mt-12">
        <h2 className="text-xl font-bold text-rose-600">Access Restricted</h2>
        <p className="mt-2 text-sm text-slate-500">
          Your role ({user.roleName}) does not have permission to access the {moduleName} module.
        </p>
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <SettingsProvider>
          <AuthProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route
                  element={
                    <ProtectedRoute>
                      <AppLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<ProtectedRoute moduleName="dashboard"><DashboardPage /></ProtectedRoute>} />
                  <Route path="/patients" element={<ProtectedRoute moduleName="patients"><PatientsPage /></ProtectedRoute>} />
                  <Route path="/patients/:id" element={<ProtectedRoute moduleName="patients"><PatientProfilePage /></ProtectedRoute>} />
                  <Route path="/doctors" element={<ProtectedRoute moduleName="doctors"><DoctorsPage /></ProtectedRoute>} />
                  <Route path="/appointments" element={<ProtectedRoute moduleName="appointments"><AppointmentsPage /></ProtectedRoute>} />
                  <Route path="/opd" element={<ProtectedRoute moduleName="opd"><OpdPage /></ProtectedRoute>} />
                  <Route path="/ipd" element={<ProtectedRoute moduleName="ipd"><IpdPage /></ProtectedRoute>} />
                  <Route path="/beds" element={<ProtectedRoute moduleName="beds"><BedsPage /></ProtectedRoute>} />
                  <Route path="/emergency" element={<ProtectedRoute moduleName="emergency"><EmergencyPage /></ProtectedRoute>} />
                  <Route path="/pharmacy" element={<ProtectedRoute moduleName="pharmacy"><PharmacyPage /></ProtectedRoute>} />
                  <Route path="/laboratory" element={<ProtectedRoute moduleName="laboratory"><LaboratoryPage /></ProtectedRoute>} />
                  <Route path="/billing" element={<ProtectedRoute moduleName="billing"><BillingPage /></ProtectedRoute>} />
                  <Route path="/finance" element={<ProtectedRoute moduleName="finance"><FinancePage /></ProtectedRoute>} />
                  <Route path="/hr" element={<ProtectedRoute moduleName="hr"><HrStaffPage /></ProtectedRoute>} />
                  <Route path="/inventory" element={<ProtectedRoute moduleName="inventory"><InventoryPage /></ProtectedRoute>} />
                  <Route path="/departments" element={<ProtectedRoute moduleName="departments"><DepartmentsPage /></ProtectedRoute>} />
                  <Route path="/reports" element={<ProtectedRoute moduleName="reports"><ReportsPage /></ProtectedRoute>} />
                  <Route path="/notifications" element={<ProtectedRoute moduleName="notifications"><NotificationsPage /></ProtectedRoute>} />
                  <Route path="/settings" element={<ProtectedRoute moduleName="settings"><SettingsPage /></ProtectedRoute>} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </AuthProvider>
        </SettingsProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
