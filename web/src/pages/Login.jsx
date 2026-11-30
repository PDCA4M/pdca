import { useState } from 'react';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';

export function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(email, password); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <form className="login card" onSubmit={submit}>
        <div className="brand-lg"><span className="logo">P</span> PDCA <small>v3</small></div>
        <p className="muted">CRM, quality, regulatory, production and QC in one place.</p>
        <label><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        <label><span>Password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small">Super admin, IT support, admin, manager, employee and customer logins all sign in here.</p>
      </form>
    </div>
  );
}

export function ChangePassword({ onDone, forced }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) { setError('The new passwords do not match'); return; }
    try { await api('/auth/change-password', { method: 'POST', body: { current, password } }); onDone(); } catch (err) { setError(err.message); }
  };

  return (
    <div className={forced ? 'login-wrap' : ''}>
      <form className="login card" onSubmit={submit}>
        <h2>{forced ? 'Set your own password' : 'Change password'}</h2>
        {forced && <p className="muted">You signed in with a temporary password. Choose a new one to continue.</p>}
        <label><span>Current password</span><input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></label>
        <label><span>New password (8+ characters)</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required /></label>
        <label><span>Confirm new password</span><input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></label>
        {error && <p className="error">{error}</p>}
        <button type="submit">Save password</button>
      </form>
    </div>
  );
}
