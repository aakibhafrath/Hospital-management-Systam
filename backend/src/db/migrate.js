import db, { getDbClientType, initDb } from './index.js';

function getDialectTokens(client) {
  if (client === 'mysql2') {
    return {
      pk: 'INT AUTO_INCREMENT PRIMARY KEY',
      dt: 'DATETIME',
      tsDefault: 'DATETIME DEFAULT CURRENT_TIMESTAMP',
      text: 'TEXT',
      bool: 'TINYINT(1)',
      dec: 'DECIMAL(12,2)',
      engine: ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    };
  }
  if (client === 'pg') {
    return {
      pk: 'SERIAL PRIMARY KEY',
      dt: 'TIMESTAMP',
      tsDefault: 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
      text: 'TEXT',
      bool: 'BOOLEAN',
      dec: 'NUMERIC(12,2)',
      engine: '',
    };
  }
  return {
    pk: 'INTEGER PRIMARY KEY AUTOINCREMENT',
    dt: 'TEXT',
    tsDefault: "TEXT DEFAULT (datetime('now'))",
    text: 'TEXT',
    bool: 'INTEGER',
    dec: 'REAL',
    engine: '',
  };
}

export function buildSchemaStatements(client = getDbClientType()) {
  const t = getDialectTokens(client);
  const e = t.engine;

  const tables = [
    `CREATE TABLE IF NOT EXISTS roles (
      id ${t.pk},
      name VARCHAR(100) NOT NULL,
      slug VARCHAR(64) NOT NULL UNIQUE,
      description ${t.text},
      permissions_json ${t.text} NOT NULL,
      is_system ${t.bool} NOT NULL DEFAULT 1,
      created_at ${t.tsDefault}
    )${e}`,

    `CREATE TABLE IF NOT EXISTS users (
      id ${t.pk},
      role_id INT NOT NULL,
      employee_id VARCHAR(50),
      email VARCHAR(160) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      full_name VARCHAR(160) NOT NULL,
      phone VARCHAR(40),
      avatar_url VARCHAR(255),
      status VARCHAR(32) NOT NULL DEFAULT 'Active',
      last_login ${t.dt},
      token_version INT NOT NULL DEFAULT 1,
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (role_id) REFERENCES roles(id)
    )${e}`,

    `CREATE TABLE IF NOT EXISTS departments (
      id ${t.pk},
      code VARCHAR(32) NOT NULL UNIQUE,
      name VARCHAR(120) NOT NULL UNIQUE,
      description ${t.text},
      head_doctor_id INT,
      phone VARCHAR(40),
      location VARCHAR(120),
      is_active ${t.bool} NOT NULL DEFAULT 1,
      created_at ${t.tsDefault}
    )${e}`,

    `CREATE TABLE IF NOT EXISTS patients (
      id ${t.pk},
      patient_code VARCHAR(40) NOT NULL UNIQUE,
      user_id INT,
      first_name VARCHAR(100) NOT NULL,
      last_name VARCHAR(100) NOT NULL,
      date_of_birth VARCHAR(20) NOT NULL,
      gender VARCHAR(20) NOT NULL,
      blood_group VARCHAR(10),
      phone VARCHAR(40) NOT NULL,
      email VARCHAR(160),
      address ${t.text},
      city VARCHAR(100),
      emergency_contact_name VARCHAR(120),
      emergency_contact_phone VARCHAR(40),
      emergency_contact_relation VARCHAR(60),
      insurance_provider VARCHAR(120),
      insurance_policy_encrypted ${t.text},
      national_id_encrypted ${t.text},
      allergies ${t.text},
      chronic_conditions ${t.text},
      medical_history ${t.text},
      status VARCHAR(24) NOT NULL DEFAULT 'active',
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS patient_documents (
      id ${t.pk},
      patient_id INT NOT NULL,
      uploaded_by INT,
      title VARCHAR(180) NOT NULL,
      document_type VARCHAR(60) NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(255) NOT NULL,
      mime_type VARCHAR(120),
      file_size INT,
      notes ${t.text},
      created_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS doctors (
      id ${t.pk},
      user_id INT NOT NULL UNIQUE,
      doctor_code VARCHAR(40) NOT NULL UNIQUE,
      department_id INT NOT NULL,
      specialization VARCHAR(160) NOT NULL,
      qualification VARCHAR(255) NOT NULL,
      license_number VARCHAR(80) NOT NULL UNIQUE,
      experience_years INT NOT NULL DEFAULT 0,
      consultation_fee ${t.dec} NOT NULL DEFAULT 0,
      availability_status VARCHAR(32) NOT NULL DEFAULT 'Available',
      bio ${t.text},
      status VARCHAR(24) NOT NULL DEFAULT 'Active',
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (department_id) REFERENCES departments(id)
    )${e}`,

    `CREATE TABLE IF NOT EXISTS doctor_schedules (
      id ${t.pk},
      doctor_id INT NOT NULL,
      day_of_week INT NOT NULL,
      start_time VARCHAR(10) NOT NULL,
      end_time VARCHAR(10) NOT NULL,
      slot_duration_minutes INT NOT NULL DEFAULT 30,
      max_patients INT NOT NULL DEFAULT 16,
      is_active ${t.bool} NOT NULL DEFAULT 1,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE
    )${e}`,

    `CREATE TABLE IF NOT EXISTS appointments (
      id ${t.pk},
      appointment_code VARCHAR(40) NOT NULL UNIQUE,
      patient_id INT NOT NULL,
      doctor_id INT NOT NULL,
      department_id INT NOT NULL,
      appointment_date VARCHAR(20) NOT NULL,
      start_time VARCHAR(10) NOT NULL,
      end_time VARCHAR(10) NOT NULL,
      type VARCHAR(40) NOT NULL DEFAULT 'OPD',
      status VARCHAR(32) NOT NULL DEFAULT 'Scheduled',
      reason ${t.text},
      notes ${t.text},
      notification_sent ${t.bool} NOT NULL DEFAULT 0,
      created_by INT,
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE,
      FOREIGN KEY (department_id) REFERENCES departments(id),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS opd_visits (
      id ${t.pk},
      visit_code VARCHAR(40) NOT NULL UNIQUE,
      token_number INT NOT NULL,
      visit_date VARCHAR(20) NOT NULL,
      patient_id INT NOT NULL,
      doctor_id INT NOT NULL,
      department_id INT NOT NULL,
      appointment_id INT,
      vitals_json ${t.text},
      chief_complaint ${t.text},
      symptoms ${t.text},
      diagnosis ${t.text},
      clinical_notes ${t.text},
      follow_up_date VARCHAR(20),
      consultation_fee ${t.dec} NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'Waiting',
      billed ${t.bool} NOT NULL DEFAULT 0,
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id),
      FOREIGN KEY (department_id) REFERENCES departments(id),
      FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS buildings (
      id ${t.pk},
      name VARCHAR(120) NOT NULL UNIQUE,
      code VARCHAR(32) NOT NULL UNIQUE,
      floors_count INT NOT NULL DEFAULT 1,
      description ${t.text},
      created_at ${t.tsDefault}
    )${e}`,

    `CREATE TABLE IF NOT EXISTS floors (
      id ${t.pk},
      building_id INT NOT NULL,
      floor_number INT NOT NULL,
      name VARCHAR(100) NOT NULL,
      created_at ${t.tsDefault},
      FOREIGN KEY (building_id) REFERENCES buildings(id) ON DELETE CASCADE
    )${e}`,

    `CREATE TABLE IF NOT EXISTS wards (
      id ${t.pk},
      floor_id INT NOT NULL,
      department_id INT,
      name VARCHAR(120) NOT NULL,
      code VARCHAR(32) NOT NULL UNIQUE,
      ward_type VARCHAR(40) NOT NULL,
      daily_rate ${t.dec} NOT NULL DEFAULT 0,
      capacity INT NOT NULL DEFAULT 10,
      status VARCHAR(24) NOT NULL DEFAULT 'Active',
      created_at ${t.tsDefault},
      FOREIGN KEY (floor_id) REFERENCES floors(id) ON DELETE CASCADE,
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS rooms (
      id ${t.pk},
      ward_id INT NOT NULL,
      room_number VARCHAR(32) NOT NULL,
      room_type VARCHAR(40) NOT NULL,
      daily_rate ${t.dec} NOT NULL DEFAULT 0,
      status VARCHAR(24) NOT NULL DEFAULT 'Active',
      created_at ${t.tsDefault},
      FOREIGN KEY (ward_id) REFERENCES wards(id) ON DELETE CASCADE
    )${e}`,

    `CREATE TABLE IF NOT EXISTS beds (
      id ${t.pk},
      ward_id INT NOT NULL,
      room_id INT,
      bed_number VARCHAR(40) NOT NULL UNIQUE,
      bed_type VARCHAR(40) NOT NULL DEFAULT 'Standard',
      daily_rate ${t.dec} NOT NULL DEFAULT 100,
      status VARCHAR(32) NOT NULL DEFAULT 'Available',
      current_patient_id INT,
      current_admission_id INT,
      updated_at ${t.tsDefault},
      FOREIGN KEY (ward_id) REFERENCES wards(id) ON DELETE CASCADE,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL,
      FOREIGN KEY (current_patient_id) REFERENCES patients(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS ipd_admissions (
      id ${t.pk},
      admission_code VARCHAR(40) NOT NULL UNIQUE,
      patient_id INT NOT NULL,
      doctor_id INT NOT NULL,
      department_id INT NOT NULL,
      ward_id INT NOT NULL,
      bed_id INT NOT NULL,
      admission_date ${t.dt} NOT NULL,
      discharge_date ${t.dt},
      admission_type VARCHAR(32) NOT NULL DEFAULT 'Planned',
      admission_reason ${t.text},
      initial_diagnosis ${t.text},
      final_diagnosis ${t.text},
      discharge_summary ${t.text},
      discharge_instructions ${t.text},
      status VARCHAR(32) NOT NULL DEFAULT 'Admitted',
      billed ${t.bool} NOT NULL DEFAULT 0,
      created_by INT,
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id),
      FOREIGN KEY (department_id) REFERENCES departments(id),
      FOREIGN KEY (ward_id) REFERENCES wards(id),
      FOREIGN KEY (bed_id) REFERENCES beds(id),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS bed_allocations (
      id ${t.pk},
      bed_id INT NOT NULL,
      patient_id INT NOT NULL,
      admission_id INT,
      allocated_by INT,
      allocated_at ${t.tsDefault},
      released_at ${t.dt},
      release_reason VARCHAR(120),
      notes ${t.text},
      FOREIGN KEY (bed_id) REFERENCES beds(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (admission_id) REFERENCES ipd_admissions(id) ON DELETE SET NULL,
      FOREIGN KEY (allocated_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS ipd_progress_notes (
      id ${t.pk},
      admission_id INT NOT NULL,
      recorded_by INT,
      note_type VARCHAR(32) NOT NULL DEFAULT 'Progress',
      vitals_json ${t.text},
      clinical_note ${t.text} NOT NULL,
      treatment_given ${t.text},
      created_at ${t.tsDefault},
      FOREIGN KEY (admission_id) REFERENCES ipd_admissions(id) ON DELETE CASCADE,
      FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS emergency_cases (
      id ${t.pk},
      emergency_code VARCHAR(40) NOT NULL UNIQUE,
      patient_id INT,
      temp_patient_name VARCHAR(160),
      temp_patient_phone VARCHAR(40),
      arrival_time ${t.tsDefault},
      triage_level VARCHAR(50) NOT NULL,
      priority_score INT NOT NULL DEFAULT 3,
      chief_complaint ${t.text} NOT NULL,
      vitals_json ${t.text},
      assigned_doctor_id INT,
      bed_id INT,
      disposition VARCHAR(40) NOT NULL DEFAULT 'Under Treatment',
      treatment_record ${t.text},
      status VARCHAR(24) NOT NULL DEFAULT 'Active',
      created_by INT,
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
      FOREIGN KEY (assigned_doctor_id) REFERENCES doctors(id) ON DELETE SET NULL,
      FOREIGN KEY (bed_id) REFERENCES beds(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS medicine_categories (
      id ${t.pk},
      name VARCHAR(100) NOT NULL UNIQUE,
      description ${t.text},
      created_at ${t.tsDefault}
    )${e}`,

    `CREATE TABLE IF NOT EXISTS suppliers (
      id ${t.pk},
      name VARCHAR(160) NOT NULL,
      contact_person VARCHAR(120),
      phone VARCHAR(40) NOT NULL,
      email VARCHAR(160),
      address ${t.text},
      tax_id VARCHAR(60),
      category VARCHAR(40) NOT NULL DEFAULT 'Both',
      status VARCHAR(24) NOT NULL DEFAULT 'Active',
      created_at ${t.tsDefault}
    )${e}`,

    `CREATE TABLE IF NOT EXISTS medicines (
      id ${t.pk},
      sku VARCHAR(50) NOT NULL UNIQUE,
      name VARCHAR(160) NOT NULL,
      generic_name VARCHAR(160),
      category_id INT NOT NULL,
      supplier_id INT,
      manufacturer VARCHAR(140),
      dosage_form VARCHAR(60) NOT NULL,
      strength VARCHAR(60),
      unit_price ${t.dec} NOT NULL DEFAULT 0,
      selling_price ${t.dec} NOT NULL DEFAULT 0,
      stock_quantity INT NOT NULL DEFAULT 0,
      reorder_level INT NOT NULL DEFAULT 20,
      batch_number VARCHAR(80) NOT NULL,
      expiry_date VARCHAR(20) NOT NULL,
      storage_location VARCHAR(100),
      status VARCHAR(24) NOT NULL DEFAULT 'Active',
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (category_id) REFERENCES medicine_categories(id),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS prescriptions (
      id ${t.pk},
      prescription_code VARCHAR(40) NOT NULL UNIQUE,
      patient_id INT NOT NULL,
      doctor_id INT NOT NULL,
      opd_visit_id INT,
      ipd_admission_id INT,
      emergency_case_id INT,
      notes ${t.text},
      status VARCHAR(32) NOT NULL DEFAULT 'Pending',
      created_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id),
      FOREIGN KEY (opd_visit_id) REFERENCES opd_visits(id) ON DELETE SET NULL,
      FOREIGN KEY (ipd_admission_id) REFERENCES ipd_admissions(id) ON DELETE SET NULL,
      FOREIGN KEY (emergency_case_id) REFERENCES emergency_cases(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS prescription_items (
      id ${t.pk},
      prescription_id INT NOT NULL,
      medicine_id INT,
      medicine_name VARCHAR(160) NOT NULL,
      dosage VARCHAR(80) NOT NULL,
      frequency VARCHAR(80) NOT NULL,
      duration_days INT NOT NULL DEFAULT 5,
      quantity INT NOT NULL DEFAULT 1,
      instructions ${t.text},
      dispensed_qty INT NOT NULL DEFAULT 0,
      FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE CASCADE,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS inventory_items (
      id ${t.pk},
      item_code VARCHAR(50) NOT NULL UNIQUE,
      name VARCHAR(160) NOT NULL,
      category VARCHAR(80) NOT NULL,
      supplier_id INT,
      quantity INT NOT NULL DEFAULT 0,
      unit VARCHAR(40) NOT NULL DEFAULT 'Units',
      min_stock_level INT NOT NULL DEFAULT 10,
      unit_cost ${t.dec} NOT NULL DEFAULT 0,
      location VARCHAR(120),
      serial_number VARCHAR(100),
      warranty_expiry VARCHAR(20),
      maintenance_due VARCHAR(20),
      condition_status VARCHAR(40) NOT NULL DEFAULT 'Operational',
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS inventory_adjustments (
      id ${t.pk},
      item_id INT NOT NULL,
      adjustment_type VARCHAR(40) NOT NULL,
      quantity_change INT NOT NULL,
      reason ${t.text},
      adjusted_by INT,
      created_at ${t.tsDefault},
      FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE CASCADE,
      FOREIGN KEY (adjusted_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS purchase_orders (
      id ${t.pk},
      po_number VARCHAR(40) NOT NULL UNIQUE,
      supplier_id INT NOT NULL,
      order_type VARCHAR(32) NOT NULL DEFAULT 'Pharmacy',
      order_date VARCHAR(20) NOT NULL,
      expected_date VARCHAR(20),
      received_date VARCHAR(20),
      total_amount ${t.dec} NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'Ordered',
      notes ${t.text},
      created_by INT,
      created_at ${t.tsDefault},
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS purchase_order_items (
      id ${t.pk},
      purchase_order_id INT NOT NULL,
      item_type VARCHAR(24) NOT NULL,
      medicine_id INT,
      inventory_item_id INT,
      item_name VARCHAR(160) NOT NULL,
      quantity INT NOT NULL,
      unit_cost ${t.dec} NOT NULL,
      batch_number VARCHAR(80),
      expiry_date VARCHAR(20),
      total_cost ${t.dec} NOT NULL,
      FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE CASCADE,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE SET NULL,
      FOREIGN KEY (inventory_item_id) REFERENCES inventory_items(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS invoices (
      id ${t.pk},
      invoice_number VARCHAR(40) NOT NULL UNIQUE,
      patient_id INT NOT NULL,
      billing_type VARCHAR(40) NOT NULL,
      reference_id INT,
      issue_date VARCHAR(20) NOT NULL,
      due_date VARCHAR(20) NOT NULL,
      subtotal ${t.dec} NOT NULL DEFAULT 0,
      discount_amount ${t.dec} NOT NULL DEFAULT 0,
      tax_rate ${t.dec} NOT NULL DEFAULT 0,
      tax_amount ${t.dec} NOT NULL DEFAULT 0,
      total_amount ${t.dec} NOT NULL DEFAULT 0,
      paid_amount ${t.dec} NOT NULL DEFAULT 0,
      balance_due ${t.dec} NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'Unpaid',
      notes ${t.text},
      created_by INT,
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS invoice_items (
      id ${t.pk},
      invoice_id INT NOT NULL,
      item_type VARCHAR(40) NOT NULL,
      description VARCHAR(255) NOT NULL,
      quantity INT NOT NULL DEFAULT 1,
      unit_price ${t.dec} NOT NULL DEFAULT 0,
      total_price ${t.dec} NOT NULL DEFAULT 0,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
    )${e}`,

    `CREATE TABLE IF NOT EXISTS payments (
      id ${t.pk},
      payment_code VARCHAR(40) NOT NULL UNIQUE,
      invoice_id INT NOT NULL,
      patient_id INT NOT NULL,
      amount ${t.dec} NOT NULL,
      payment_method VARCHAR(40) NOT NULL,
      transaction_ref VARCHAR(120),
      payment_type VARCHAR(24) NOT NULL DEFAULT 'Payment',
      payment_date ${t.dt} NOT NULL,
      notes ${t.text},
      received_by INT,
      created_at ${t.tsDefault},
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (received_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS pharmacy_sales (
      id ${t.pk},
      sale_code VARCHAR(40) NOT NULL UNIQUE,
      patient_id INT,
      prescription_id INT,
      sold_by INT,
      sale_date ${t.dt} NOT NULL,
      subtotal ${t.dec} NOT NULL DEFAULT 0,
      discount ${t.dec} NOT NULL DEFAULT 0,
      tax ${t.dec} NOT NULL DEFAULT 0,
      total_amount ${t.dec} NOT NULL DEFAULT 0,
      payment_method VARCHAR(40) NOT NULL DEFAULT 'Cash',
      payment_status VARCHAR(32) NOT NULL DEFAULT 'Paid',
      invoice_id INT,
      created_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
      FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE SET NULL,
      FOREIGN KEY (sold_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS pharmacy_sale_items (
      id ${t.pk},
      sale_id INT NOT NULL,
      medicine_id INT NOT NULL,
      quantity INT NOT NULL,
      unit_price ${t.dec} NOT NULL,
      total_price ${t.dec} NOT NULL,
      FOREIGN KEY (sale_id) REFERENCES pharmacy_sales(id) ON DELETE CASCADE,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id)
    )${e}`,

    `CREATE TABLE IF NOT EXISTS lab_test_categories (
      id ${t.pk},
      name VARCHAR(120) NOT NULL UNIQUE,
      description ${t.text},
      created_at ${t.tsDefault}
    )${e}`,

    `CREATE TABLE IF NOT EXISTS lab_tests (
      id ${t.pk},
      test_code VARCHAR(40) NOT NULL UNIQUE,
      name VARCHAR(160) NOT NULL,
      category_id INT NOT NULL,
      price ${t.dec} NOT NULL DEFAULT 0,
      normal_range VARCHAR(160),
      unit VARCHAR(40),
      turnaround_hours INT NOT NULL DEFAULT 24,
      sample_type VARCHAR(60) NOT NULL DEFAULT 'Blood',
      description ${t.text},
      is_active ${t.bool} NOT NULL DEFAULT 1,
      created_at ${t.tsDefault},
      FOREIGN KEY (category_id) REFERENCES lab_test_categories(id)
    )${e}`,

    `CREATE TABLE IF NOT EXISTS lab_orders (
      id ${t.pk},
      order_code VARCHAR(40) NOT NULL UNIQUE,
      patient_id INT NOT NULL,
      doctor_id INT,
      lab_test_id INT NOT NULL,
      opd_visit_id INT,
      ipd_admission_id INT,
      sample_id VARCHAR(60),
      sample_collected_by INT,
      sample_collected_at ${t.dt},
      processed_by INT,
      processed_at ${t.dt},
      result_value VARCHAR(160),
      result_notes ${t.text},
      is_abnormal ${t.bool} NOT NULL DEFAULT 0,
      report_file_path VARCHAR(255),
      reviewed_by_doctor_id INT,
      reviewed_at ${t.dt},
      doctor_review_notes ${t.text},
      status VARCHAR(32) NOT NULL DEFAULT 'Ordered',
      billed ${t.bool} NOT NULL DEFAULT 0,
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE SET NULL,
      FOREIGN KEY (lab_test_id) REFERENCES lab_tests(id),
      FOREIGN KEY (opd_visit_id) REFERENCES opd_visits(id) ON DELETE SET NULL,
      FOREIGN KEY (ipd_admission_id) REFERENCES ipd_admissions(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS financial_transactions (
      id ${t.pk},
      transaction_code VARCHAR(40) NOT NULL UNIQUE,
      type VARCHAR(20) NOT NULL,
      category VARCHAR(80) NOT NULL,
      description ${t.text} NOT NULL,
      amount ${t.dec} NOT NULL,
      transaction_date VARCHAR(20) NOT NULL,
      payment_method VARCHAR(40) NOT NULL DEFAULT 'Bank Transfer',
      reference_type VARCHAR(40),
      reference_id INT,
      created_by INT,
      created_at ${t.tsDefault},
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS staff (
      id ${t.pk},
      staff_code VARCHAR(40) NOT NULL UNIQUE,
      user_id INT,
      first_name VARCHAR(100) NOT NULL,
      last_name VARCHAR(100) NOT NULL,
      email VARCHAR(160) NOT NULL UNIQUE,
      phone VARCHAR(40) NOT NULL,
      department_id INT,
      designation VARCHAR(120) NOT NULL,
      employment_type VARCHAR(40) NOT NULL DEFAULT 'Full-Time',
      join_date VARCHAR(20) NOT NULL,
      base_salary ${t.dec} NOT NULL DEFAULT 0,
      bank_account_encrypted ${t.text},
      address ${t.text},
      emergency_contact VARCHAR(160),
      status VARCHAR(24) NOT NULL DEFAULT 'Active',
      created_at ${t.tsDefault},
      updated_at ${t.tsDefault},
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS staff_attendance (
      id ${t.pk},
      staff_id INT NOT NULL,
      attendance_date VARCHAR(20) NOT NULL,
      check_in VARCHAR(10),
      check_out VARCHAR(10),
      status VARCHAR(24) NOT NULL DEFAULT 'Present',
      notes ${t.text},
      marked_by INT,
      created_at ${t.tsDefault},
      FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
      FOREIGN KEY (marked_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS staff_shifts (
      id ${t.pk},
      staff_id INT NOT NULL,
      shift_name VARCHAR(40) NOT NULL,
      shift_date VARCHAR(20) NOT NULL,
      start_time VARCHAR(10) NOT NULL,
      end_time VARCHAR(10) NOT NULL,
      ward_or_dept VARCHAR(120),
      notes ${t.text},
      created_at ${t.tsDefault},
      FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
    )${e}`,

    `CREATE TABLE IF NOT EXISTS staff_leaves (
      id ${t.pk},
      staff_id INT NOT NULL,
      leave_type VARCHAR(40) NOT NULL,
      start_date VARCHAR(20) NOT NULL,
      end_date VARCHAR(20) NOT NULL,
      days_count INT NOT NULL DEFAULT 1,
      reason ${t.text} NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'Pending',
      reviewed_by INT,
      reviewed_at ${t.dt},
      created_at ${t.tsDefault},
      FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS payroll (
      id ${t.pk},
      payroll_code VARCHAR(40) NOT NULL UNIQUE,
      staff_id INT NOT NULL,
      pay_month INT NOT NULL,
      pay_year INT NOT NULL,
      base_salary ${t.dec} NOT NULL DEFAULT 0,
      allowances ${t.dec} NOT NULL DEFAULT 0,
      overtime_pay ${t.dec} NOT NULL DEFAULT 0,
      deductions ${t.dec} NOT NULL DEFAULT 0,
      net_salary ${t.dec} NOT NULL DEFAULT 0,
      payment_status VARCHAR(24) NOT NULL DEFAULT 'Pending',
      payment_date VARCHAR(20),
      created_by INT,
      created_at ${t.tsDefault},
      FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,

    `CREATE TABLE IF NOT EXISTS notifications (
      id ${t.pk},
      user_id INT,
      target_role VARCHAR(64),
      type VARCHAR(40) NOT NULL,
      title VARCHAR(180) NOT NULL,
      message ${t.text} NOT NULL,
      link VARCHAR(180),
      is_read ${t.bool} NOT NULL DEFAULT 0,
      created_at ${t.tsDefault},
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )${e}`,

    `CREATE TABLE IF NOT EXISTS hospital_settings (
      id ${t.pk},
      hospital_name VARCHAR(180) NOT NULL,
      tagline VARCHAR(255),
      logo_url VARCHAR(255),
      address ${t.text},
      city VARCHAR(100),
      country VARCHAR(100),
      phone VARCHAR(40),
      email VARCHAR(160),
      website VARCHAR(160),
      currency_code VARCHAR(10) NOT NULL DEFAULT 'USD',
      currency_symbol VARCHAR(10) NOT NULL DEFAULT '$',
      timezone VARCHAR(80) NOT NULL DEFAULT 'UTC',
      tax_rate_default ${t.dec} NOT NULL DEFAULT 5,
      appointment_slot_minutes INT NOT NULL DEFAULT 30,
      session_timeout_minutes INT NOT NULL DEFAULT 480,
      updated_at ${t.tsDefault}
    )${e}`,

    `CREATE TABLE IF NOT EXISTS audit_logs (
      id ${t.pk},
      user_id INT,
      user_email VARCHAR(160),
      user_role VARCHAR(64),
      action VARCHAR(80) NOT NULL,
      module VARCHAR(64) NOT NULL,
      entity_type VARCHAR(64),
      entity_id VARCHAR(64),
      details_json ${t.text},
      ip_address VARCHAR(64),
      created_at ${t.tsDefault},
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    )${e}`,
  ];

  const indexes = [
    'CREATE INDEX idx_patients_status ON patients(status)',
    'CREATE INDEX idx_patients_name ON patients(last_name, first_name)',
    'CREATE INDEX idx_appointments_doctor_date ON appointments(doctor_id, appointment_date)',
    'CREATE INDEX idx_appointments_patient ON appointments(patient_id)',
    'CREATE INDEX idx_opd_visit_date ON opd_visits(visit_date, doctor_id)',
    'CREATE INDEX idx_ipd_status ON ipd_admissions(status, patient_id)',
    'CREATE INDEX idx_beds_status ON beds(status, ward_id)',
    'CREATE INDEX idx_medicines_expiry ON medicines(expiry_date)',
    'CREATE INDEX idx_lab_orders_status ON lab_orders(status, patient_id)',
    'CREATE INDEX idx_invoices_status ON invoices(status, patient_id)',
    'CREATE INDEX idx_finance_date ON financial_transactions(transaction_date, type)',
    'CREATE INDEX idx_notifications_user ON notifications(user_id, is_read)',
    'CREATE INDEX idx_audit_module ON audit_logs(module, created_at)',
  ];

  return { tables, indexes };
}

export async function runMigrations() {
  await initDb();
  const client = getDbClientType();
  const { tables, indexes } = buildSchemaStatements(client);

  for (const sql of tables) {
    await db.exec(sql);
  }
  for (const idxSql of indexes) {
    try {
      await db.exec(idxSql);
    } catch (err) {
      const msg = String(err.message || '').toLowerCase();
      if (!msg.includes('already exists') && !msg.includes('duplicate key name')) {
        throw err;
      }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('migrate.js')) {
  runMigrations()
    .then(() => {
      console.log(`Migrations completed successfully (${getDbClientType()}).`);
      return db.closeDb();
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
