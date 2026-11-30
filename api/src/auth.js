import jwt from 'jsonwebtoken';
import { query, tx } from './db.js';
import { effectivePermissions } from './perms.js';
import { HttpError } from './errors.js';

const SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? null : 'dev-secret-change-me');
if (!SECRET) {
  console.error('JWT_SECRET must be set in production');
  process.exit(1);
}

export const sign = (user) => jwt.sign({ uid: user.id }, SECRET, { expiresIn: '12h' });
export const PLATFORM_TYPES = ['super_admin', 'it_support'];

// Loads the signed-in user, their organisation and role, and sets req.ctx
// (the organisation scope for queries) and req.perms.
export async function requireAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Please sign in.'));
  let uid;
  try { uid = jwt.verify(token, SECRET).uid; } catch { return next(new HttpError(401, 'Your session has ended. Please sign in again.')); }

  const user = (await query('SELECT * FROM users WHERE id = $1', [uid])).rows[0];
  if (!user || !user.active) return next(new HttpError(401, 'Your account is not active.'));
  delete user.password_hash;

  // A super admin can open any organisation with the X-Org-Id header.
  let orgId = user.org_id;
  if (user.user_type === 'super_admin' && req.headers['x-org-id']) orgId = parseInt(req.headers['x-org-id'], 10) || null;

  let org = null;
  if (orgId) {
    org = (await query('SELECT * FROM organizations WHERE id = $1', [orgId])).rows[0];
    if (!org) return next(new HttpError(404, 'Organisation not found.'));
    if (!PLATFORM_TYPES.includes(user.user_type)) {
      if (org.status !== 'active') return next(new HttpError(403, 'Your organisation\'s access is suspended. Please contact support.'));
      if (org.valid_until && org.valid_until < new Date().toISOString().slice(0, 10)) {
        return next(new HttpError(403, `Your organisation's subscription ended on ${org.valid_until}. Please contact support.`));
      }
    }
  }
  // Read the role inside the user's own organisation scope.
  const role = user.role_id && user.org_id
    ? await tx({ orgId: user.org_id }, async (c) => (await c.query('SELECT * FROM roles WHERE id = $1 AND org_id = $2', [user.role_id, user.org_id])).rows[0])
    : null;

  req.user = user;
  req.org = org;
  req.role = role;
  req.ctx = { orgId: org?.id ?? null, platform: !org && PLATFORM_TYPES.includes(user.user_type) };
  req.perms = effectivePermissions(user, role, org);
  next();
}

export const requireType = (...types) => (req, _res, next) =>
  types.includes(req.user.user_type) ? next() : next(new HttpError(403, 'Not allowed for your login type.'));

export const requireOrg = (req, _res, next) =>
  req.org ? next() : next(new HttpError(400, 'Open an organisation first.'));

export const requirePerm = (screen, perm) => (req, _res, next) =>
  req.perms[screen]?.includes(perm) ? next() : next(new HttpError(403, 'Your role does not allow this.'));
