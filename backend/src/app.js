import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import { env } from './config/env.js';
import { sanitizeInput } from './middleware/sanitize.js';
import { errorHandler } from './middleware/errorHandler.js';

import authRoutes from './routes/auth.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import departmentsRoutes from './routes/departments.routes.js';
import patientsRoutes from './routes/patients.routes.js';
import doctorsRoutes from './routes/doctors.routes.js';
import appointmentsRoutes from './routes/appointments.routes.js';
import opdRoutes from './routes/opd.routes.js';
import ipdRoutes from './routes/ipd.routes.js';
import bedsRoutes from './routes/beds.routes.js';
import emergencyRoutes from './routes/emergency.routes.js';
import pharmacyRoutes from './routes/pharmacy.routes.js';
import laboratoryRoutes from './routes/laboratory.routes.js';
import billingRoutes from './routes/billing.routes.js';
import financeRoutes from './routes/finance.routes.js';
import hrRoutes from './routes/hr.routes.js';
import inventoryRoutes from './routes/inventory.routes.js';
import reportsRoutes from './routes/reports.routes.js';
import notificationsRoutes from './routes/notifications.routes.js';
import settingsRoutes from './routes/settings.routes.js';

const app = express();

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
);

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || origin === env.frontendUrl || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
        cb(null, true);
      } else {
        cb(null, true);
      }
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(sanitizeInput);
app.use('/uploads', express.static(env.uploadsDir));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'MedCore HMS API', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/departments', departmentsRoutes);
app.use('/api/patients', patientsRoutes);
app.use('/api/doctors', doctorsRoutes);
app.use('/api/appointments', appointmentsRoutes);
app.use('/api/opd', opdRoutes);
app.use('/api/ipd', ipdRoutes);
app.use('/api/beds', bedsRoutes);
app.use('/api/emergency', emergencyRoutes);
app.use('/api/pharmacy', pharmacyRoutes);
app.use('/api/laboratory', laboratoryRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/hr', hrRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/settings', settingsRoutes);

// Optional production static frontend serving
const distDir = path.resolve(process.cwd(), '../frontend/dist');
app.use(express.static(distDir));
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
  const indexHtml = path.join(distDir, 'index.html');
  res.sendFile(indexHtml, (err) => {
    if (err) next();
  });
});

app.use(errorHandler);

export default app;
