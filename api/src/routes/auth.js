import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, tx } from '../db.js';
import { sign, requireAuth } from '../auth.js';
import { defaultMenu } from '../../../shared/modules.js';
import { fail } from '../errors.js';

const r = Router();

// Simple in-memory throttle for repeated wrong passwords (per email, 10 per 15 min).
const attempts = new Map();
function throttled(email) {
  const now = Date.now();
  const a = (attempts.get(email) || []).filter((t) => now - t < 15 * 60e3);
  attempts.set(email, a);
  return a.length >= 10;
}

r.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) fail(400, 'Email and password are required');
  if (throttled(email)) fail(429, 'Too many attempts. Please wait 15 minutes and try again.');
  const user = (await query('SELECT * FROM users WHERE lower(email) = $1', [email])).rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    attempts.get(email).push(Date.now());
    fail(401, 'Wrong email or password');
  }
  if (!user.active) fail(401, 'Your account is not active.');
  attempts.delete(email);
  await query('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
  res.json({ token: sign(user), must_change: user.must_change });
});

r.post('/change-password', requireAuth, async (req, res) => {
  const { current, password } = req.body || {};
  if (!password || String(password).length < 8) fail(400, 'New password must be at least 8 characters');
  const row = (await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id])).rows[0];
  if (!(await bcrypt.compare(String(current || ''), row.password_hash))) fail(400, 'Current password is wrong');
  await query('UPDATE users SET password_hash = $1, must_change = false WHERE id = $2', [await bcrypt.hash(String(password), 10), req.user.id]);
  res.json({ ok: true });
});

// Everything the web app needs after sign-in: who I am, my organisation,
// my permissions and the menu to show.
r.get('/me', requireAuth, async (req, res) => {
  let menu = defaultMenu();
  if (req.org) {
    const custom = await tx(req.ctx, async (c) => (await c.query('SELECT items FROM menus WHERE org_id = $1', [req.org.id])).rows[0]);
    if (custom) menu = custom.items;
  }
  res.json({ user: req.user, org: req.org, role: req.role, perms: req.perms, menu });
});

export default r;
