import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

// Temporary password shown once to the person creating the login; must be changed at first sign-in.
export const tempPassword = () => crypto.randomBytes(9).toString('base64').replace(/[+/=]/g, '').slice(0, 10) + '#7';
export const hash = (p) => bcrypt.hash(p, 10);
