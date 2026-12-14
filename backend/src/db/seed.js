import bcrypt from 'bcryptjs';
import db, { initDb } from './index.js';
import { runMigrations } from './migrate.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../config/permissions.js';
import { encryptSensitive } from '../utils/crypto.js';

function addDaysISO(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export async function seedDatabase({ force = false } = {}) {
  await initDb();
  await runMigrations();

  const existingRoles = await db.get('SELECT COUNT(*) AS cnt FROM roles');
  if (!force && Number(existingRoles?.cnt || 0) > 0) {
    return { seeded: false, message: 'Database already seeded.' };
  }

  // 1. Hospital Settings
  const existingSettings = await db.get('SELECT id FROM hospital_settings LIMIT 1');
  if (!existingSettings) {
    await db.run(
      `INSERT INTO hospital_settings
       (hospital_name, tagline, address, city, country, phone, email, website, currency_code, currency_symbol, timezone, tax_rate_default, appointment_slot_minutes, session_timeout_minutes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'MedCore General & Specialty Hospital',
        'Compassionate Clinical Excellence & Modern Healthcare',
        '450 Medical Center Blvd, Suite 100',
        'Boston, MA',
        'United States',
        '+1 (555) 234-8900',
        'care@medcorehospital.org',
        'https://medcorehospital.org',
        'USD',
        '$',
        'America/New_York',
        5.0,
        30,
        480,
      ]
    );
  }

  // 2. Roles (10 required roles)
  const rolesData = [
    { name: 'Super Admin', slug: 'super-admin', desc: 'Full unrestricted system access' },
    { name: 'Hospital Admin', slug: 'hospital-admin', desc: 'Hospital operations and user management' },
    { name: 'Doctor', slug: 'doctor', desc: 'Clinical consultations, OPD/IPD, orders & prescriptions' },
    { name: 'Nurse', slug: 'nurse', desc: 'Ward care, vitals, bed status, IPD progress notes' },
    { name: 'Receptionist', slug: 'receptionist', desc: 'Patient registration, appointments, OPD queue & billing' },
    { name: 'Pharmacist', slug: 'pharmacist', desc: 'Pharmacy inventory, dispensing, POs & sales' },
    { name: 'Laboratory Technician', slug: 'lab-technician', desc: 'Sample tracking, lab processing & result uploads' },
    { name: 'Accountant', slug: 'accountant', desc: 'Billing, payments, refunds, finance & P&L reports' },
    { name: 'HR Manager', slug: 'hr-manager', desc: 'Staff directory, attendance, shifts, leaves & payroll' },
    { name: 'Patient', slug: 'patient', desc: 'Patient portal for appointments, records & bills' },
  ];

  const roleIds = {};
  for (const r of rolesData) {
    await db.run(
      `INSERT INTO roles (name, slug, description, permissions_json, is_system) VALUES (?, ?, ?, ?, 1)`,
      [r.name, r.slug, r.desc, JSON.stringify(DEFAULT_ROLE_PERMISSIONS[r.slug] || [])]
    );
    const row = await db.get('SELECT id FROM roles WHERE slug = ?', [r.slug]);
    roleIds[r.slug] = row.id;
  }

  // 3. Departments (10 required departments)
  const depts = [
    { code: 'CARD', name: 'Cardiology', desc: 'Heart and vascular care', phone: 'Ext. 101', loc: 'Building A, Floor 2' },
    { code: 'NEUR', name: 'Neurology', desc: 'Brain, spine, and nervous system disorders', phone: 'Ext. 102', loc: 'Building A, Floor 3' },
    { code: 'PEDI', name: 'Pediatrics', desc: 'Infants, children, and adolescent care', phone: 'Ext. 103', loc: 'Building B, Floor 1' },
    { code: 'GMED', name: 'General Medicine', desc: 'Primary internal medicine & chronic care', phone: 'Ext. 104', loc: 'Building A, Floor 1' },
    { code: 'SURG', name: 'Surgery', desc: 'General and minimally invasive surgery', phone: 'Ext. 105', loc: 'Building A, Floor 4' },
    { code: 'ORTH', name: 'Orthopedics', desc: 'Bones, joints, trauma & rehabilitation', phone: 'Ext. 106', loc: 'Building B, Floor 2' },
    { code: 'GYNE', name: 'Gynecology', desc: 'Women health, obstetrics & maternity', phone: 'Ext. 107', loc: 'Building B, Floor 3' },
    { code: 'EMER', name: 'Emergency', desc: '24/7 Trauma & acute emergency medicine', phone: 'Ext. 911', loc: 'Building A, Ground' },
    { code: 'RADI', name: 'Radiology', desc: 'CT, MRI, Ultrasound & X-Ray imaging', phone: 'Ext. 109', loc: 'Building A, Ground' },
    { code: 'DERM', name: 'Dermatology', desc: 'Skin, hair, and nail diagnostics', phone: 'Ext. 110', loc: 'Building B, Floor 1' },
  ];
  const deptIds = {};
  for (const d of depts) {
    const res = await db.run(
      `INSERT INTO departments (code, name, description, phone, location, is_active) VALUES (?, ?, ?, ?, ?, 1)`,
      [d.code, d.name, d.desc, d.phone, d.loc]
    );
    deptIds[d.code] = res.lastInsertRowid;
  }

  // 4. Users (One demo account for every role + extra doctors/nurses)
  const passwordHash = await bcrypt.hash('Admin@123', 10);
  const demoUsers = [
    { role: 'super-admin', emp: 'EMP-0001', email: 'superadmin@medcore.com', name: 'Dr. Alexander Vance', phone: '+1-555-0101' },
    { role: 'hospital-admin', emp: 'EMP-0002', email: 'admin@medcore.com', name: 'Claire Bennett', phone: '+1-555-0102' },
    { role: 'doctor', emp: 'DOC-0001', email: 'doctor@medcore.com', name: 'Dr. Sarah Jenkins', phone: '+1-555-0103' },
    { role: 'doctor', emp: 'DOC-0002', email: 'marcus.chen@medcore.com', name: 'Dr. Marcus Chen', phone: '+1-555-0104' },
    { role: 'doctor', emp: 'DOC-0003', email: 'priya.nair@medcore.com', name: 'Dr. Priya Nair', phone: '+1-555-0105' },
    { role: 'doctor', emp: 'DOC-0004', email: 'david.okafor@medcore.com', name: 'Dr. David Okafor', phone: '+1-555-0106' },
    { role: 'nurse', emp: 'NUR-0001', email: 'nurse@medcore.com', name: 'Emily Rodriguez, RN', phone: '+1-555-0107' },
    { role: 'receptionist', emp: 'REC-0001', email: 'receptionist@medcore.com', name: 'Hannah Brooks', phone: '+1-555-0108' },
    { role: 'pharmacist', emp: 'PHM-0001', email: 'pharmacist@medcore.com', name: 'Daniel Kim, PharmD', phone: '+1-555-0109' },
    { role: 'lab-technician', emp: 'LAB-0001', email: 'lab@medcore.com', name: 'Sophia Patel, MLS', phone: '+1-555-0110' },
    { role: 'accountant', emp: 'ACC-0001', email: 'accountant@medcore.com', name: 'Michael Foster, CPA', phone: '+1-555-0111' },
    { role: 'hr-manager', emp: 'HRM-0001', email: 'hr@medcore.com', name: 'Rachel Alvarez', phone: '+1-555-0112' },
    { role: 'patient', emp: 'PAT-USER-1', email: 'patient@medcore.com', name: 'John Mercer', phone: '+1-555-0201' },
  ];

  const userIds = {};
  for (const u of demoUsers) {
    const res = await db.run(
      `INSERT INTO users (role_id, employee_id, email, password_hash, full_name, phone, status) VALUES (?, ?, ?, ?, ?, ?, 'Active')`,
      [roleIds[u.role], u.emp, u.email, passwordHash, u.name, u.phone]
    );
    userIds[u.email] = res.lastInsertRowid;
  }

  // 5. Doctors & Schedules
  const doctorsSeed = [
    {
      email: 'doctor@medcore.com',
      code: 'DOC-2026-0001',
      dept: 'CARD',
      spec: 'Interventional Cardiology',
      qual: 'MD, FACC, Board Certified Cardiologist',
      lic: 'MED-CARD-8841',
      exp: 14,
      fee: 180,
      bio: 'Senior interventional cardiologist specializing in coronary care and preventive cardiology.',
    },
    {
      email: 'marcus.chen@medcore.com',
      code: 'DOC-2026-0002',
      dept: 'NEUR',
      spec: 'Clinical Neurology',
      qual: 'MD, PhD, FAAN',
      lic: 'MED-NEUR-7732',
      exp: 11,
      fee: 200,
      bio: 'Neurologist focused on stroke rehabilitation, epilepsy, and movement disorders.',
    },
    {
      email: 'priya.nair@medcore.com',
      code: 'DOC-2026-0003',
      dept: 'PEDI',
      spec: 'General Pediatrics',
      qual: 'MD, FAAP',
      lic: 'MED-PEDI-6619',
      exp: 9,
      fee: 130,
      bio: 'Pediatrician providing newborn, childhood wellness, and acute pediatric care.',
    },
    {
      email: 'david.okafor@medcore.com',
      code: 'DOC-2026-0004',
      dept: 'EMER',
      spec: 'Emergency & Trauma Medicine',
      qual: 'MD, FACEP',
      lic: 'MED-EMER-5504',
      exp: 12,
      fee: 160,
      bio: 'Lead emergency physician managing acute trauma, resuscitation, and critical triage.',
    },
  ];

  const doctorIds = [];
  for (const d of doctorsSeed) {
    const res = await db.run(
      `INSERT INTO doctors (user_id, doctor_code, department_id, specialization, qualification, license_number, experience_years, consultation_fee, availability_status, bio, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, 'Active')`,
      [userIds[d.email], d.code, deptIds[d.dept], d.spec, d.qual, d.lic, d.exp, d.fee, d.bio]
    );
    const docId = res.lastInsertRowid;
    doctorIds.push(docId);
    await db.run('UPDATE departments SET head_doctor_id = ? WHERE id = ?', [docId, deptIds[d.dept]]);

    // Mon-Sat schedules (day_of_week 1..6)
    for (let dow = 1; dow <= 6; dow += 1) {
      await db.run(
        `INSERT INTO doctor_schedules (doctor_id, day_of_week, start_time, end_time, slot_duration_minutes, max_patients, is_active)
         VALUES (?, ?, '09:00', '17:00', 30, 16, 1)`,
        [docId, dow]
      );
    }
  }

  // 6. Patients
  const patientsSeed = [
    {
      code: 'PAT-2026-0001',
      userId: userIds['patient@medcore.com'],
      first: 'John',
      last: 'Mercer',
      dob: '1984-05-14',
      gender: 'Male',
      blood: 'O+',
      phone: '+1-555-0201',
      email: 'patient@medcore.com',
      addr: '742 Evergreen Terrace',
      city: 'Boston',
      ecName: 'Laura Mercer',
      ecPhone: '+1-555-0202',
      ecRel: 'Spouse',
      ins: 'BlueCross BlueShield',
      pol: 'BCBS-9938472',
      nid: 'SSN-882-11-4920',
      allergies: 'Penicillin',
      chronic: 'Mild Hypertension',
      history: 'Diagnosed with stage 1 hypertension in 2022; managed on Lisinopril 10mg daily.',
    },
    {
      code: 'PAT-2026-0002',
      userId: null,
      first: 'Aisha',
      last: 'Rahman',
      dob: '1991-11-03',
      gender: 'Female',
      blood: 'A+',
      phone: '+1-555-0211',
      email: 'aisha.rahman@example.com',
      addr: '118 Beacon Street',
      city: 'Cambridge',
      ecName: 'Tariq Rahman',
      ecPhone: '+1-555-0212',
      ecRel: 'Brother',
      ins: 'Aetna Health',
      pol: 'AET-4401928',
      nid: 'SSN-441-29-1033',
      allergies: 'Sulfa drugs',
      chronic: 'Asthma',
      history: 'Intermittent bronchial asthma; uses Albuterol rescue inhaler PRN.',
    },
    {
      code: 'PAT-2026-0003',
      userId: null,
      first: 'Robert',
      last: 'Kowalski',
      dob: '1958-02-22',
      gender: 'Male',
      blood: 'B+',
      phone: '+1-555-0221',
      email: 'r.kowalski@example.com',
      addr: '89 Harbor View Rd',
      city: 'Quincy',
      ecName: 'Martha Kowalski',
      ecPhone: '+1-555-0222',
      ecRel: 'Spouse',
      ins: 'Medicare Plus',
      pol: 'MCR-7731002',
      nid: 'SSN-209-44-7712',
      allergies: 'None known',
      chronic: 'Type 2 Diabetes, Coronary Artery Disease',
      history: 'Previous stent placement (2023). Regular cardiology and endocrine follow-up.',
    },
    {
      code: 'PAT-2026-0004',
      userId: null,
      first: 'Sophia',
      last: 'Martinez',
      dob: '2018-07-19',
      gender: 'Female',
      blood: 'AB+',
      phone: '+1-555-0231',
      email: 'carlos.martinez@example.com',
      addr: '305 Oakwood Ave',
      city: 'Somerville',
      ecName: 'Carlos Martinez',
      ecPhone: '+1-555-0231',
      ecRel: 'Father',
      ins: 'UnitedHealthcare',
      pol: 'UHC-5520911',
      nid: 'PID-9920193',
      allergies: 'Peanuts',
      chronic: 'None',
      history: 'Up to date on routine childhood immunizations.',
    },
    {
      code: 'PAT-2026-0005',
      userId: null,
      first: 'Eleanor',
      last: 'Whitmore',
      dob: '1970-09-08',
      gender: 'Female',
      blood: 'O-',
      phone: '+1-555-0241',
      email: 'e.whitmore@example.com',
      addr: '14 Commonwealth Ave',
      city: 'Boston',
      ecName: 'Grace Whitmore',
      ecPhone: '+1-555-0242',
      ecRel: 'Daughter',
      ins: 'Cigna Care',
      pol: 'CIG-1182734',
      nid: 'SSN-663-12-9081',
      allergies: 'Latex, Aspirin',
      chronic: 'Migraine',
      history: 'Chronic migraines evaluated by Neurology.',
    },
  ];

  const patientIds = [];
  for (const p of patientsSeed) {
    const res = await db.run(
      `INSERT INTO patients
       (patient_code, user_id, first_name, last_name, date_of_birth, gender, blood_group, phone, email, address, city,
        emergency_contact_name, emergency_contact_phone, emergency_contact_relation, insurance_provider,
        insurance_policy_encrypted, national_id_encrypted, allergies, chronic_conditions, medical_history, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      [
        p.code,
        p.userId,
        p.first,
        p.last,
        p.dob,
        p.gender,
        p.blood,
        p.phone,
        p.email,
        p.addr,
        p.city,
        p.ecName,
        p.ecPhone,
        p.ecRel,
        p.ins,
        encryptSensitive(p.pol),
        encryptSensitive(p.nid),
        p.allergies,
        p.chronic,
        p.history,
      ]
    );
    patientIds.push(res.lastInsertRowid);
  }

  // 7. Buildings, Floors, Wards, Rooms, Beds
  const bMain = await db.run(
    `INSERT INTO buildings (name, code, floors_count, description) VALUES ('Main Clinical Tower', 'BLD-A', 4, 'Primary inpatient, ICU, surgical & emergency tower')`
  );
  const bWest = await db.run(
    `INSERT INTO buildings (name, code, floors_count, description) VALUES ('West Specialty Pavilion', 'BLD-B', 3, 'Pediatrics, Orthopedics & Maternity wings')`
  );

  const fA1 = await db.run(`INSERT INTO floors (building_id, floor_number, name) VALUES (?, 1, 'Ground & Emergency Floor')`, [bMain.lastInsertRowid]);
  const fA2 = await db.run(`INSERT INTO floors (building_id, floor_number, name) VALUES (?, 2, 'Cardiology & ICU Floor')`, [bMain.lastInsertRowid]);
  const fB1 = await db.run(`INSERT INTO floors (building_id, floor_number, name) VALUES (?, 1, 'Pediatrics & General Ward')`, [bWest.lastInsertRowid]);

  const wEmer = await db.run(
    `INSERT INTO wards (floor_id, department_id, name, code, ward_type, daily_rate, capacity) VALUES (?, ?, 'Emergency Trauma Bay', 'WRD-EMER', 'Emergency', 350, 4)`,
    [fA1.lastInsertRowid, deptIds.EMER]
  );
  const wIcu = await db.run(
    `INSERT INTO wards (floor_id, department_id, name, code, ward_type, daily_rate, capacity) VALUES (?, ?, 'Cardiac Intensive Care (ICU)', 'WRD-ICU', 'ICU', 650, 4)`,
    [fA2.lastInsertRowid, deptIds.CARD]
  );
  const wGen = await db.run(
    `INSERT INTO wards (floor_id, department_id, name, code, ward_type, daily_rate, capacity) VALUES (?, ?, 'General Medical Ward', 'WRD-GEN', 'General', 180, 6)`,
    [fB1.lastInsertRowid, deptIds.GMED]
  );
  const wPvt = await db.run(
    `INSERT INTO wards (floor_id, department_id, name, code, ward_type, daily_rate, capacity) VALUES (?, ?, 'Private Suite Wing', 'WRD-PVT', 'Private', 420, 4)`,
    [fB1.lastInsertRowid, deptIds.PEDI]
  );

  const rEmer = await db.run(`INSERT INTO rooms (ward_id, room_number, room_type, daily_rate) VALUES (?, 'ER-101', 'Trauma Bay', 350)`, [wEmer.lastInsertRowid]);
  const rIcu = await db.run(`INSERT INTO rooms (ward_id, room_number, room_type, daily_rate) VALUES (?, 'ICU-201', 'ICU Suite', 650)`, [wIcu.lastInsertRowid]);
  const rGen = await db.run(`INSERT INTO rooms (ward_id, room_number, room_type, daily_rate) VALUES (?, 'GW-301', 'Shared Room', 180)`, [wGen.lastInsertRowid]);
  const rPvt = await db.run(`INSERT INTO rooms (ward_id, room_number, room_type, daily_rate) VALUES (?, 'PV-305', 'Private Suite', 420)`, [wPvt.lastInsertRowid]);

  const bedSpecs = [
    { ward: wEmer.lastInsertRowid, room: rEmer.lastInsertRowid, num: 'ER-B01', type: 'Trauma', rate: 350, status: 'Occupied', pat: patientIds[4] },
    { ward: wEmer.lastInsertRowid, room: rEmer.lastInsertRowid, num: 'ER-B02', type: 'Trauma', rate: 350, status: 'Available', pat: null },
    { ward: wIcu.lastInsertRowid, room: rIcu.lastInsertRowid, num: 'ICU-B01', type: 'ICU Ventilator', rate: 650, status: 'Occupied', pat: patientIds[2] },
    { ward: wIcu.lastInsertRowid, room: rIcu.lastInsertRowid, num: 'ICU-B02', type: 'ICU Ventilator', rate: 650, status: 'Available', pat: null },
    { ward: wIcu.lastInsertRowid, room: rIcu.lastInsertRowid, num: 'ICU-B03', type: 'ICU Standard', rate: 600, status: 'Cleaning', pat: null },
    { ward: wGen.lastInsertRowid, room: rGen.lastInsertRowid, num: 'GW-B01', type: 'Standard', rate: 180, status: 'Occupied', pat: patientIds[1] },
    { ward: wGen.lastInsertRowid, room: rGen.lastInsertRowid, num: 'GW-B02', type: 'Standard', rate: 180, status: 'Available', pat: null },
    { ward: wGen.lastInsertRowid, room: rGen.lastInsertRowid, num: 'GW-B03', type: 'Standard', rate: 180, status: 'Available', pat: null },
    { ward: wGen.lastInsertRowid, room: rGen.lastInsertRowid, num: 'GW-B04', type: 'Standard', rate: 180, status: 'Maintenance', pat: null },
    { ward: wPvt.lastInsertRowid, room: rPvt.lastInsertRowid, num: 'PV-B01', type: 'Private Electric', rate: 420, status: 'Available', pat: null },
    { ward: wPvt.lastInsertRowid, room: rPvt.lastInsertRowid, num: 'PV-B02', type: 'Private Electric', rate: 420, status: 'Available', pat: null },
  ];

  const bedIds = {};
  for (const b of bedSpecs) {
    const res = await db.run(
      `INSERT INTO beds (ward_id, room_id, bed_number, bed_type, daily_rate, status, current_patient_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [b.ward, b.room, b.num, b.type, b.rate, b.status, b.pat]
    );
    bedIds[b.num] = res.lastInsertRowid;
  }

  // 8. IPD Admissions & Progress Notes
  const adm1 = await db.run(
    `INSERT INTO ipd_admissions (admission_code, patient_id, doctor_id, department_id, ward_id, bed_id, admission_date, admission_type, admission_reason, initial_diagnosis, status, created_by)
     VALUES ('ADM-2026-0001', ?, ?, ?, ?, ?, ?, 'Emergency', 'Acute chest pain and elevated troponin', 'Unstable Angina / Post-PCI monitoring', 'Admitted', ?)`,
    [patientIds[2], doctorIds[0], deptIds.CARD, wIcu.lastInsertRowid, bedIds['ICU-B01'], `${addDaysISO(-3)} 14:20:00`, userIds['doctor@medcore.com']]
  );
  await db.run('UPDATE beds SET current_admission_id = ? WHERE id = ?', [adm1.lastInsertRowid, bedIds['ICU-B01']]);
  await db.run(
    `INSERT INTO bed_allocations (bed_id, patient_id, admission_id, allocated_by, notes) VALUES (?, ?, ?, ?, 'Admitted to Cardiac ICU')`,
    [bedIds['ICU-B01'], patientIds[2], adm1.lastInsertRowid, userIds['nurse@medcore.com']]
  );
  await db.run(
    `INSERT INTO ipd_progress_notes (admission_id, recorded_by, note_type, vitals_json, clinical_note, treatment_given)
     VALUES (?, ?, 'Progress', ?, 'Patient hemodynamically stable, chest pain resolved overnight.', 'Dual antiplatelet therapy + Heparin drip tapered')`,
    [adm1.lastInsertRowid, userIds['doctor@medcore.com'], JSON.stringify({ bp: '126/78', hr: 72, temp: '98.4 F', spo2: '98%' })]
  );

  const adm2 = await db.run(
    `INSERT INTO ipd_admissions (admission_code, patient_id, doctor_id, department_id, ward_id, bed_id, admission_date, admission_type, admission_reason, initial_diagnosis, status, created_by)
     VALUES ('ADM-2026-0002', ?, ?, ?, ?, ?, ?, 'Planned', 'Severe asthma exacerbation requiring nebulization', 'Acute Bronchial Asthma Exacerbation', 'Admitted', ?)`,
    [patientIds[1], doctorIds[1], deptIds.GMED, wGen.lastInsertRowid, bedIds['GW-B01'], `${addDaysISO(-1)} 09:45:00`, userIds['nurse@medcore.com']]
  );
  await db.run('UPDATE beds SET current_admission_id = ? WHERE id = ?', [adm2.lastInsertRowid, bedIds['GW-B01']]);
  await db.run(
    `INSERT INTO bed_allocations (bed_id, patient_id, admission_id, allocated_by, notes) VALUES (?, ?, ?, ?, 'Admitted to General Medical Ward')`,
    [bedIds['GW-B01'], patientIds[1], adm2.lastInsertRowid, userIds['nurse@medcore.com']]
  );

  // 9. Emergency Case
  await db.run(
    `INSERT INTO emergency_cases (emergency_code, patient_id, triage_level, priority_score, chief_complaint, vitals_json, assigned_doctor_id, bed_id, disposition, treatment_record, status, created_by)
     VALUES ('EMR-2026-0001', ?, 'Level 2 - Emergent', 2, 'Sudden severe migraine with visual aura and nausea', ?, ?, ?, 'Under Treatment', 'IV Sumatriptan + Ondansetron 4mg administered; neuro observation ongoing', 'Active', ?)`,
    [
      patientIds[4],
      JSON.stringify({ bp: '138/86', hr: 88, temp: '98.6 F', spo2: '99%' }),
      doctorIds[3],
      bedIds['ER-B01'],
      userIds['nurse@medcore.com'],
    ]
  );

  // 10. Appointments & OPD Visits
  const today = addDaysISO(0);
  const tomorrow = addDaysISO(1);
  const app1 = await db.run(
    `INSERT INTO appointments (appointment_code, patient_id, doctor_id, department_id, appointment_date, start_time, end_time, type, status, reason, notification_sent, created_by)
     VALUES ('APT-2026-0001', ?, ?, ?, ?, '09:30', '10:00', 'OPD', 'Completed', 'Routine blood pressure & ECG review', 1, ?)`,
    [patientIds[0], doctorIds[0], deptIds.CARD, today, userIds['receptionist@medcore.com']]
  );
  await db.run(
    `INSERT INTO appointments (appointment_code, patient_id, doctor_id, department_id, appointment_date, start_time, end_time, type, status, reason, notification_sent, created_by)
     VALUES ('APT-2026-0002', ?, ?, ?, ?, '10:30', '11:00', 'OPD', 'Confirmed', 'Pediatric fever & earache evaluation', 1, ?)`,
    [patientIds[3], doctorIds[2], deptIds.PEDI, today, userIds['receptionist@medcore.com']]
  );
  await db.run(
    `INSERT INTO appointments (appointment_code, patient_id, doctor_id, department_id, appointment_date, start_time, end_time, type, status, reason, notification_sent, created_by)
     VALUES ('APT-2026-0003', ?, ?, ?, ?, '11:00', '11:30', 'Follow-up', 'Scheduled', 'Post-discharge cardiology follow-up', 1, ?)`,
    [patientIds[0], doctorIds[0], deptIds.CARD, tomorrow, userIds['receptionist@medcore.com']]
  );

  const opd1 = await db.run(
    `INSERT INTO opd_visits (visit_code, token_number, visit_date, patient_id, doctor_id, department_id, appointment_id, vitals_json, chief_complaint, symptoms, diagnosis, clinical_notes, follow_up_date, consultation_fee, status, billed)
     VALUES ('OPD-2026-0001', 1, ?, ?, ?, ?, ?, ?, 'Periodic BP checkup', 'Occasional morning headache', 'Essential Hypertension - Controlled', 'Continue Lisinopril 10mg OD. Low sodium diet advised.', ?, 180, 'Completed', 1)`,
    [today, patientIds[0], doctorIds[0], deptIds.CARD, app1.lastInsertRowid, JSON.stringify({ bp: '128/82', hr: 74, weight: '79 kg', temp: '98.2 F' }), addDaysISO(30)]
  );
  await db.run(
    `INSERT INTO opd_visits (visit_code, token_number, visit_date, patient_id, doctor_id, department_id, vitals_json, chief_complaint, symptoms, consultation_fee, status, billed)
     VALUES ('OPD-2026-0002', 2, ?, ?, ?, ?, ?, 'Mild fever and cough since 2 days', 'Fever 100.8 F, sore throat', 130, 'Waiting', 0)`,
    [today, patientIds[3], doctorIds[2], deptIds.PEDI, JSON.stringify({ bp: '100/66', hr: 96, weight: '24 kg', temp: '100.8 F' })]
  );

  // 11. Pharmacy Categories, Suppliers, Medicines, Prescriptions & Sales
  const medCats = ['Cardiovascular', 'Antibiotics', 'Analgesics & Antipyretics', 'Respiratory', 'Endocrine & Diabetes'];
  const medCatIds = {};
  for (const name of medCats) {
    const r = await db.run(`INSERT INTO medicine_categories (name, description) VALUES (?, ?)`, [name, `${name} formulations`]);
    medCatIds[name] = r.lastInsertRowid;
  }

  const sup1 = await db.run(
    `INSERT INTO suppliers (name, contact_person, phone, email, address, tax_id, category) VALUES ('McKesson MedSupply Co.', 'Gregory Lane', '+1-800-555-0190', 'orders@mckesson-demo.com', '200 Pharma Logistics Way, NJ', 'TAX-MCK-8821', 'Pharmacy')`
  );
  const sup2 = await db.run(
    `INSERT INTO suppliers (name, contact_person, phone, email, address, tax_id, category) VALUES ('Medline Surgical & Equipment', 'Sandra Wu', '+1-800-555-0195', 'supply@medline-demo.com', '950 Healthcare Pkwy, IL', 'TAX-MDL-4410', 'Both')`
  );

  const medicinesSeed = [
    { sku: 'MED-001', name: 'Lisinopril 10mg', gen: 'Lisinopril', cat: 'Cardiovascular', sup: sup1.lastInsertRowid, mfg: 'Pfizer', form: 'Tablet', str: '10mg', cost: 0.4, sell: 1.5, qty: 420, reorder: 50, batch: 'BCH-2026-A1', exp: addDaysISO(365), loc: 'Rack A-1' },
    { sku: 'MED-002', name: 'Atorvastatin 20mg', gen: 'Atorvastatin Calcium', cat: 'Cardiovascular', sup: sup1.lastInsertRowid, mfg: 'Viatris', form: 'Tablet', str: '20mg', cost: 0.6, sell: 2.2, qty: 280, reorder: 40, batch: 'BCH-2026-A2', exp: addDaysISO(280), loc: 'Rack A-2' },
    { sku: 'MED-003', name: 'Amoxicillin 500mg', gen: 'Amoxicillin', cat: 'Antibiotics', sup: sup1.lastInsertRowid, mfg: 'Sandoz', form: 'Capsule', str: '500mg', cost: 0.5, sell: 1.8, qty: 18, reorder: 50, batch: 'BCH-2025-B9', exp: addDaysISO(20), loc: 'Rack B-1' }, // Low stock + expiring soon!
    { sku: 'MED-004', name: 'Paracetamol 500mg', gen: 'Acetaminophen', cat: 'Analgesics & Antipyretics', sup: sup2.lastInsertRowid, mfg: 'GSK', form: 'Tablet', str: '500mg', cost: 0.1, sell: 0.5, qty: 950, reorder: 100, batch: 'BCH-2026-C4', exp: addDaysISO(500), loc: 'Rack C-1' },
    { sku: 'MED-005', name: 'Albuterol Inhaler 90mcg', gen: 'Salbutamol', cat: 'Respiratory', sup: sup1.lastInsertRowid, mfg: 'Teva', form: 'Inhaler', str: '90mcg/act', cost: 14, sell: 28, qty: 35, reorder: 15, batch: 'BCH-2026-D1', exp: addDaysISO(210), loc: 'Rack D-3' },
    { sku: 'MED-006', name: 'Metformin 850mg', gen: 'Metformin HCl', cat: 'Endocrine & Diabetes', sup: sup1.lastInsertRowid, mfg: 'Merck', form: 'Tablet', str: '850mg', cost: 0.3, sell: 1.2, qty: 12, reorder: 40, batch: 'BCH-2024-E7', exp: addDaysISO(-10), loc: 'Quarantine Bin' }, // Expired + low stock!
  ];

  const medIds = {};
  for (const m of medicinesSeed) {
    const r = await db.run(
      `INSERT INTO medicines (sku, name, generic_name, category_id, supplier_id, manufacturer, dosage_form, strength, unit_price, selling_price, stock_quantity, reorder_level, batch_number, expiry_date, storage_location, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
      [m.sku, m.name, m.gen, medCatIds[m.cat], m.sup, m.mfg, m.form, m.str, m.cost, m.sell, m.qty, m.reorder, m.batch, m.exp, m.loc]
    );
    medIds[m.sku] = r.lastInsertRowid;
  }

  // Prescription from OPD visit 1
  const rx1 = await db.run(
    `INSERT INTO prescriptions (prescription_code, patient_id, doctor_id, opd_visit_id, notes, status)
     VALUES ('RX-2026-0001', ?, ?, ?, 'Take after breakfast with water', 'Dispensed')`,
    [patientIds[0], doctorIds[0], opd1.lastInsertRowid]
  );
  await db.run(
    `INSERT INTO prescription_items (prescription_id, medicine_id, medicine_name, dosage, frequency, duration_days, quantity, instructions, dispensed_qty)
     VALUES (?, ?, 'Lisinopril 10mg', '10mg', 'Once Daily', 30, 30, 'Morning', 30)`,
    [rx1.lastInsertRowid, medIds['MED-001']]
  );

  // Pending prescription for IPD patient
  const rx2 = await db.run(
    `INSERT INTO prescriptions (prescription_code, patient_id, doctor_id, ipd_admission_id, notes, status)
     VALUES ('RX-2026-0002', ?, ?, ?, 'Inpatient respiratory protocol', 'Pending')`,
    [patientIds[1], doctorIds[1], adm2.lastInsertRowid]
  );
  await db.run(
    `INSERT INTO prescription_items (prescription_id, medicine_id, medicine_name, dosage, frequency, duration_days, quantity, instructions, dispensed_qty)
     VALUES (?, ?, 'Albuterol Inhaler 90mcg', '2 puffs', 'Every 6 hours PRN', 10, 1, 'Use spacer if needed', 0)`,
    [rx2.lastInsertRowid, medIds['MED-005']]
  );

  // 12. Laboratory Categories, Tests & Orders
  const labCats = ['Hematology', 'Biochemistry', 'Microbiology', 'Cardiac Markers', 'Radiology & Imaging'];
  const labCatIds = {};
  for (const c of labCats) {
    const r = await db.run(`INSERT INTO lab_test_categories (name, description) VALUES (?, ?)`, [c, `${c} diagnostic tests`]);
    labCatIds[c] = r.lastInsertRowid;
  }

  const testsSeed = [
    { code: 'LAB-CBC', name: 'Complete Blood Count (CBC)', cat: 'Hematology', price: 35, range: 'WBC 4.5-11.0 x10^9/L', unit: 'x10^9/L', tat: 4, sample: 'Whole Blood (EDTA)' },
    { code: 'LAB-LIPID', name: 'Lipid Panel', cat: 'Biochemistry', price: 55, range: 'Total Chol < 200 mg/dL', unit: 'mg/dL', tat: 6, sample: 'Serum' },
    { code: 'LAB-TROP', name: 'Troponin-I High Sensitivity', cat: 'Cardiac Markers', price: 85, range: '< 0.04 ng/mL', unit: 'ng/mL', tat: 2, sample: 'Plasma' },
    { code: 'LAB-HBA1C', name: 'HbA1c (Glycated Hemoglobin)', cat: 'Biochemistry', price: 45, range: '4.0 - 5.6 %', unit: '%', tat: 12, sample: 'Whole Blood' },
    { code: 'LAB-CULT', name: 'Blood Culture & Sensitivity', cat: 'Microbiology', price: 95, range: 'No growth', unit: 'Qualitative', tat: 48, sample: 'Blood Culture Bottle' },
  ];
  const labTestIds = {};
  for (const t of testsSeed) {
    const r = await db.run(
      `INSERT INTO lab_tests (test_code, name, category_id, price, normal_range, unit, turnaround_hours, sample_type, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [t.code, t.name, labCatIds[t.cat], t.price, t.range, t.unit, t.tat, t.sample]
    );
    labTestIds[t.code] = r.lastInsertRowid;
  }

  await db.run(
    `INSERT INTO lab_orders (order_code, patient_id, doctor_id, lab_test_id, opd_visit_id, sample_id, sample_collected_by, sample_collected_at, processed_by, processed_at, result_value, result_notes, is_abnormal, reviewed_by_doctor_id, reviewed_at, doctor_review_notes, status, billed)
     VALUES ('LBO-2026-0001', ?, ?, ?, ?, 'SMP-8801', ?, ?, ?, ?, '184 mg/dL', 'Total cholesterol within desirable limits; LDL 102 mg/dL', 0, ?, ?, 'Reviewed and discussed with patient.', 'Reviewed', 1)`,
    [patientIds[0], doctorIds[0], labTestIds['LAB-LIPID'], opd1.lastInsertRowid, userIds['lab@medcore.com'], `${today} 09:50:00`, userIds['lab@medcore.com'], `${today} 10:40:00`, doctorIds[0], `${today} 11:00:00`]
  );
  await db.run(
    `INSERT INTO lab_orders (order_code, patient_id, doctor_id, lab_test_id, ipd_admission_id, sample_id, sample_collected_by, sample_collected_at, status, billed)
     VALUES ('LBO-2026-0002', ?, ?, ?, ?, 'SMP-8802', ?, ?, 'Sample Collected', 0)`,
    [patientIds[2], doctorIds[0], labTestIds['LAB-TROP'], adm1.lastInsertRowid, userIds['lab@medcore.com'], `${today} 08:30:00`]
  );
  await db.run(
    `INSERT INTO lab_orders (order_code, patient_id, doctor_id, lab_test_id, status, billed)
     VALUES ('LBO-2026-0003', ?, ?, ?, 'Ordered', 0)`,
    [patientIds[1], doctorIds[1], labTestIds['LAB-CBC']]
  );

  // 13. Billing, Invoices, Payments & Finance
  const inv1 = await db.run(
    `INSERT INTO invoices (invoice_number, patient_id, billing_type, reference_id, issue_date, due_date, subtotal, discount_amount, tax_rate, tax_amount, total_amount, paid_amount, balance_due, status, notes, created_by)
     VALUES ('INV-2026-0001', ?, 'OPD', ?, ?, ?, 280.00, 0, 5, 14.00, 294.00, 294.00, 0.00, 'Paid', 'OPD Consultation + Lipid Panel + Lisinopril', ?)`,
    [patientIds[0], opd1.lastInsertRowid, today, today, userIds['receptionist@medcore.com']]
  );
  await db.run(`INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price) VALUES (?, 'Consultation', 'Cardiology OPD Consultation - Dr. Sarah Jenkins', 1, 180, 180)`, [inv1.lastInsertRowid]);
  await db.run(`INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price) VALUES (?, 'Laboratory', 'Lipid Panel Test', 1, 55, 55)`, [inv1.lastInsertRowid]);
  await db.run(`INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price) VALUES (?, 'Pharmacy', 'Lisinopril 10mg x30', 30, 1.5, 45)`, [inv1.lastInsertRowid]);

  const pay1 = await db.run(
    `INSERT INTO payments (payment_code, invoice_id, patient_id, amount, payment_method, transaction_ref, payment_type, payment_date, notes, received_by)
     VALUES ('PAY-2026-0001', ?, ?, 294.00, 'Card', 'TXN-VISA-9021', 'Payment', ?, 'Full payment at reception', ?)`,
    [inv1.lastInsertRowid, patientIds[0], `${today} 10:15:00`, userIds['receptionist@medcore.com']]
  );

  // Pending / Partial IPD Invoice
  const inv2 = await db.run(
    `INSERT INTO invoices (invoice_number, patient_id, billing_type, reference_id, issue_date, due_date, subtotal, discount_amount, tax_rate, tax_amount, total_amount, paid_amount, balance_due, status, notes, created_by)
     VALUES ('INV-2026-0002', ?, 'IPD', ?, ?, ?, 2250.00, 100.00, 5, 107.50, 2257.50, 1000.00, 1257.50, 'Partially Paid', 'Cardiac ICU 3-day interim bill + cardiac workup', ?)`,
    [patientIds[2], adm1.lastInsertRowid, today, addDaysISO(7), userIds['accountant@medcore.com']]
  );
  await db.run(`INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price) VALUES (?, 'Bed', 'Cardiac ICU Bed (ICU-B01) - 3 Days', 3, 650, 1950)`, [inv2.lastInsertRowid]);
  await db.run(`INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, total_price) VALUES (?, 'Treatment', 'Acute Coronary Care & Monitoring', 1, 300, 300)`, [inv2.lastInsertRowid]);

  await db.run(
    `INSERT INTO payments (payment_code, invoice_id, patient_id, amount, payment_method, transaction_ref, payment_type, payment_date, notes, received_by)
     VALUES ('PAY-2026-0002', ?, ?, 1000.00, 'Bank Transfer', 'WIRE-77412', 'Payment', ?, 'Interim deposit', ?)`,
    [inv2.lastInsertRowid, patientIds[2], `${addDaysISO(-2)} 16:00:00`, userIds['accountant@medcore.com']]
  );

  // Pharmacy sale linked to inv1
  const sale1 = await db.run(
    `INSERT INTO pharmacy_sales (sale_code, patient_id, prescription_id, sold_by, sale_date, subtotal, discount, tax, total_amount, payment_method, payment_status, invoice_id)
     VALUES ('SAL-2026-0001', ?, ?, ?, ?, 45.00, 0, 2.25, 47.25, 'Card', 'Paid', ?)`,
    [patientIds[0], rx1.lastInsertRowid, userIds['pharmacist@medcore.com'], `${today} 10:12:00`, inv1.lastInsertRowid]
  );
  await db.run(
    `INSERT INTO pharmacy_sale_items (sale_id, medicine_id, quantity, unit_price, total_price) VALUES (?, ?, 30, 1.50, 45.00)`,
    [sale1.lastInsertRowid, medIds['MED-001']]
  );

  // Financial transactions for rich dashboard charts (last several days/months)
  const finEntries = [
    { code: 'FIN-2026-0001', type: 'Income', cat: 'Patient Billing', desc: 'Invoice INV-2026-0001 Payment', amt: 294.00, dt: today, method: 'Card', rType: 'payment', rId: pay1.lastInsertRowid },
    { code: 'FIN-2026-0002', type: 'Income', cat: 'IPD Deposit', desc: 'Invoice INV-2026-0002 Interim Deposit', amt: 1000.00, dt: addDaysISO(-2), method: 'Bank Transfer', rType: 'payment', rId: null },
    { code: 'FIN-2026-0003', type: 'Income', cat: 'Outpatient Services', desc: 'Weekly Outpatient Consultations Settlement', amt: 8450.00, dt: addDaysISO(-5), method: 'Bank Transfer', rType: null, rId: null },
    { code: 'FIN-2026-0004', type: 'Income', cat: 'Laboratory & Diagnostics', desc: 'Diagnostic Imaging & Lab Revenue', amt: 4200.00, dt: addDaysISO(-10), method: 'Insurance', rType: null, rId: null },
    { code: 'FIN-2026-0005', type: 'Expense', cat: 'Medical Supplies', desc: 'McKesson Pharmacy Restock PO', amt: 3150.00, dt: addDaysISO(-4), method: 'Bank Transfer', rType: null, rId: null },
    { code: 'FIN-2026-0006', type: 'Expense', cat: 'Utilities & Maintenance', desc: 'Hospital HVAC & Oxygen Plant Maintenance', amt: 1850.00, dt: addDaysISO(-8), method: 'Bank Transfer', rType: null, rId: null },
    { code: 'FIN-2026-0007', type: 'Expense', cat: 'Staff Payroll', desc: 'Monthly Clinical & Admin Payroll', amt: 14500.00, dt: addDaysISO(-15), method: 'Bank Transfer', rType: null, rId: null },
    { code: 'FIN-2026-0008', type: 'Income', cat: 'Insurance Claims', desc: 'BlueCross Insurance Batch Settlement', amt: 16200.00, dt: addDaysISO(-18), method: 'Insurance', rType: null, rId: null },
  ];
  for (const f of finEntries) {
    await db.run(
      `INSERT INTO financial_transactions (transaction_code, type, category, description, amount, transaction_date, payment_method, reference_type, reference_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [f.code, f.type, f.cat, f.desc, f.amt, f.dt, f.method, f.rType, f.rId, userIds['accountant@medcore.com']]
    );
  }

  // 14. General Inventory & Purchase Orders
  const invItems = [
    { code: 'EQP-001', name: 'Nitrile Examination Gloves (Box/100)', cat: 'Medical Supplies', sup: sup2.lastInsertRowid, qty: 140, unit: 'Boxes', min: 40, cost: 9.5, loc: 'Central Store A1', cond: 'Operational' },
    { code: 'EQP-002', name: 'Digital Multiparameter Patient Monitor', cat: 'Diagnostic Equipment', sup: sup2.lastInsertRowid, qty: 6, unit: 'Units', min: 2, cost: 2400, loc: 'ICU & ER', cond: 'Operational' },
    { code: 'EQP-003', name: 'Sterile IV Cannula 20G', cat: 'Consumables', sup: sup2.lastInsertRowid, qty: 25, unit: 'Packs', min: 50, cost: 18, loc: 'Central Store B2', cond: 'Operational' }, // Low stock!
    { code: 'EQP-004', name: 'Portable Defibrillator AED Pro', cat: 'Surgical Equipment', sup: sup2.lastInsertRowid, qty: 4, unit: 'Units', min: 2, cost: 3200, loc: 'Emergency Crash Cart', cond: 'Maintenance Required' },
  ];
  for (const item of invItems) {
    await db.run(
      `INSERT INTO inventory_items (item_code, name, category, supplier_id, quantity, unit, min_stock_level, unit_cost, location, condition_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [item.code, item.name, item.cat, item.sup, item.qty, item.unit, item.min, item.cost, item.loc, item.cond]
    );
  }

  const po1 = await db.run(
    `INSERT INTO purchase_orders (po_number, supplier_id, order_type, order_date, expected_date, total_amount, status, notes, created_by)
     VALUES ('PO-2026-0001', ?, 'Pharmacy', ?, ?, 500.00, 'Ordered', 'Urgent Amoxicillin 500mg restock', ?)`,
    [sup1.lastInsertRowid, today, addDaysISO(3), userIds['pharmacist@medcore.com']]
  );
  await db.run(
    `INSERT INTO purchase_order_items (purchase_order_id, item_type, medicine_id, item_name, quantity, unit_cost, batch_number, expiry_date, total_cost)
     VALUES (?, 'medicine', ?, 'Amoxicillin 500mg', 1000, 0.50, 'BCH-2026-NEW1', ?, 500.00)`,
    [po1.lastInsertRowid, medIds['MED-003'], addDaysISO(540)]
  );

  // 15. Staff & HR
  const staffSeed = [
    { code: 'STF-2026-0001', uid: userIds['doctor@medcore.com'], first: 'Sarah', last: 'Jenkins', email: 'doctor@medcore.com', phone: '+1-555-0103', dept: deptIds.CARD, desig: 'Senior Cardiologist', empType: 'Full-Time', join: '2020-03-15', sal: 18500 },
    { code: 'STF-2026-0002', uid: userIds['nurse@medcore.com'], first: 'Emily', last: 'Rodriguez', email: 'nurse@medcore.com', phone: '+1-555-0107', dept: deptIds.EMER, desig: 'Head Emergency Nurse', empType: 'Full-Time', join: '2021-06-01', sal: 6800 },
    { code: 'STF-2026-0003', uid: userIds['pharmacist@medcore.com'], first: 'Daniel', last: 'Kim', email: 'pharmacist@medcore.com', phone: '+1-555-0109', dept: deptIds.GMED, desig: 'Chief Pharmacist', empType: 'Full-Time', join: '2019-11-10', sal: 9200 },
    { code: 'STF-2026-0004', uid: userIds['lab@medcore.com'], first: 'Sophia', last: 'Patel', email: 'lab@medcore.com', phone: '+1-555-0110', dept: deptIds.RADI, desig: 'Lead Lab Technologist', empType: 'Full-Time', join: '2022-01-20', sal: 6100 },
    { code: 'STF-2026-0005', uid: userIds['receptionist@medcore.com'], first: 'Hannah', last: 'Brooks', email: 'receptionist@medcore.com', phone: '+1-555-0108', dept: deptIds.GMED, desig: 'Front Desk Coordinator', empType: 'Full-Time', join: '2023-04-05', sal: 4200 },
  ];

  const staffIds = [];
  for (const s of staffSeed) {
    const r = await db.run(
      `INSERT INTO staff (staff_code, user_id, first_name, last_name, email, phone, department_id, designation, employment_type, join_date, base_salary, bank_account_encrypted, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
      [s.code, s.uid, s.first, s.last, s.email, s.phone, s.dept, s.desig, s.empType, s.join, s.sal, encryptSensitive(`ACCT-${s.code}-8812`)]
    );
    staffIds.push(r.lastInsertRowid);
  }

  for (const sid of staffIds) {
    await db.run(
      `INSERT INTO staff_attendance (staff_id, attendance_date, check_in, check_out, status, marked_by) VALUES (?, ?, '08:45', '17:15', 'Present', ?)`,
      [sid, today, userIds['hr@medcore.com']]
    );
    await db.run(
      `INSERT INTO staff_shifts (staff_id, shift_name, shift_date, start_time, end_time, ward_or_dept) VALUES (?, 'Morning', ?, '08:00', '16:00', 'Main Clinical Tower')`,
      [sid, today]
    );
  }

  await db.run(
    `INSERT INTO staff_leaves (staff_id, leave_type, start_date, end_date, days_count, reason, status)
     VALUES (?, 'Annual', ?, ?, 3, 'Family travel', 'Pending')`,
    [staffIds[4], addDaysISO(10), addDaysISO(12)]
  );

  const curMonth = new Date().getMonth() + 1;
  const curYear = new Date().getFullYear();
  await db.run(
    `INSERT INTO payroll (payroll_code, staff_id, pay_month, pay_year, base_salary, allowances, overtime_pay, deductions, net_salary, payment_status, payment_date, created_by)
     VALUES ('PAYRL-2026-0001', ?, ?, ?, 6800, 500, 350, 950, 6700, 'Paid', ?, ?)`,
    [staffIds[1], curMonth, curYear, today, userIds['hr@medcore.com']]
  );

  // 16. Notifications
  const notifSeed = [
    { role: 'pharmacist', type: 'Low Stock', title: 'Low Stock: Amoxicillin 500mg', msg: 'Stock is at 18 units (reorder level: 50).', link: '/pharmacy' },
    { role: 'pharmacist', type: 'Medicine Expiry', title: 'Expired Medicine: Metformin 850mg', msg: 'Batch BCH-2024-E7 has expired and requires quarantine disposal.', link: '/pharmacy' },
    { role: 'doctor', type: 'Lab Result', title: 'Lab Order Ready for Review', msg: 'Lipid Panel (LBO-2026-0001) completed for John Mercer.', link: '/laboratory' },
    { role: 'accountant', type: 'Payment', title: 'Partial Payment Received', msg: 'INV-2026-0002 has an outstanding balance of $1,257.50.', link: '/billing' },
    { role: 'super-admin', type: 'Admission', title: 'Emergency Case Active', msg: 'EMR-2026-0001 (Eleanor Whitmore) triaged Level 2 in ER-B01.', link: '/emergency' },
  ];
  for (const n of notifSeed) {
    await db.run(
      `INSERT INTO notifications (target_role, type, title, message, link, is_read) VALUES (?, ?, ?, ?, ?, 0)`,
      [n.role, n.type, n.title, n.msg, n.link]
    );
  }

  // 17. Initial Audit Log
  await db.run(
    `INSERT INTO audit_logs (user_id, user_email, user_role, action, module, entity_type, details_json, ip_address)
     VALUES (?, 'superadmin@medcore.com', 'Super Admin', 'SYSTEM_SEED', 'settings', 'database', '{"message":"Initial demo hospital data seeded"}', '127.0.0.1')`,
    [userIds['superadmin@medcore.com']]
  );

  return { seeded: true, message: 'Database seeded with full demo hospital dataset.' };
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('seed.js')) {
  seedDatabase({ force: process.argv.includes('--force') })
    .then((res) => {
      console.log(res.message);
      return db.closeDb();
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
