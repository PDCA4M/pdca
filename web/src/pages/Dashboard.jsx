import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const STAGES = ['plan', 'do', 'check', 'act', 'closed'];

export default function Dashboard() {
  const { me } = useAuth();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/dashboard').then(setD).catch((e) => setError(e.message)); }, []);

  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Loading…</p>;
  const isCustomer = me.user.user_type === 'customer';
  return (
    <section>
      <header className="page-head"><h1>{isCustomer ? `Welcome, ${me.user.name}` : 'Dashboard'}</h1></header>
      <div className="kpis">
        {d.kpis.map((k) => (
          <Link key={k.key} to={`/m/${k.screen}`} className={`kpi card${k.value && /overdue|fail|hold|expiring/i.test(k.label) ? ' alert' : ''}`}>
            <div className="kpi-value">{k.value}</div>
            <div className="kpi-label">{k.label}</div>
          </Link>
        ))}
        <Link to="/tickets" className="kpi card"><div className="kpi-value">{d.openTickets}</div><div className="kpi-label">Open IT tickets</div></Link>
      </div>
      <div className="grid2 dash">
        {!isCustomer && (
          <div className="card">
            <h2>My activities</h2>
            {d.myActivities.length ? (
              <ul className="list">{d.myActivities.map((a) => (
                <li key={a.id}><Link to="/activities">{a.title}</Link> <span className="muted">{a.due_date || ''}</span></li>
              ))}</ul>
            ) : <p className="muted">Nothing assigned to you right now.</p>}
          </div>
        )}
        {d.pdca.length > 0 && (
          <div className="card">
            <h2>PDCA cycles</h2>
            <div className="pdca-strip">
              {STAGES.map((s) => (
                <Link key={s} to={`/m/cycles`} className={`stage s-${s}`}>
                  <b>{d.pdca.find((x) => x.stage === s)?.n || 0}</b>{s[0].toUpperCase() + s.slice(1)}
                </Link>
              ))}
            </div>
          </div>
        )}
        {d.lowStock.length > 0 && (
          <div className="card">
            <h2>Low stock</h2>
            <ul className="list">{d.lowStock.map((i) => (
              <li key={i.id}>{i.name} <span className="danger">{i.stock} {i.uom}</span> <span className="muted">reorder at {i.reorder_level}</span></li>
            ))}</ul>
          </div>
        )}
      </div>
    </section>
  );
}
