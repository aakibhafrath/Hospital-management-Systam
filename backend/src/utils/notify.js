import db from '../db/index.js';

export async function createNotification({
  userId = null,
  targetRole = null,
  type = 'System',
  title,
  message,
  link = null,
}) {
  await db.run(
    `INSERT INTO notifications (user_id, target_role, type, title, message, link, is_read)
     VALUES (?, ?, ?, ?, ?, ?, 0)`,
    [userId, targetRole, type, title, message, link]
  );
}
