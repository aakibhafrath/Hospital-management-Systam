import { hasPermission } from '../config/permissions.js';

export function authorize(moduleName, action = 'read') {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!hasPermission(req.user.permissions, moduleName, action)) {
      return res.status(403).json({
        error: `Access denied. Role "${req.user.roleName}" lacks "${moduleName}:${action}" permission.`,
      });
    }
    return next();
  };
}

export function authorizeRoles(...allowedSlugs) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.user.permissions.includes('*') || allowedSlugs.includes(req.user.roleSlug)) {
      return next();
    }
    return res.status(403).json({ error: 'Insufficient role privileges for this operation' });
  };
}
