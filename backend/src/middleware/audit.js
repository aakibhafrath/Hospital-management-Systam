import db from '../db/index.js';

export async function recordAuditLog(req, { action, module, entityType = null, entityId = null, details = null }) {
  try {
    await db.run(
      `INSERT INTO audit_logs (user_id, user_email, user_role, action, module, entity_type, entity_id, details_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req?.user?.id || null,
        req?.user?.email || 'system',
        req?.user?.roleName || 'System',
        action,
        module,
        entityType,
        entityId !== null && entityId !== undefined ? String(entityId) : null,
        details ? JSON.stringify(details) : null,
        req?.ip || req?.socket?.remoteAddress || '127.0.0.1',
      ]
    );
  } catch (err) {
    console.error('Failed to record audit log:', err.message);
  }
}
