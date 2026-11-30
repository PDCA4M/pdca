import { NavLink, Outlet } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../auth.jsx';
import { collections } from '@shared/modules.js';

const TYPE_LABEL = { super_admin: 'Super admin', it_support: 'IT support', admin: 'Admin', manager: 'Manager', employee: 'Employee', customer: 'Customer' };

// Route for a menu key.
export const pathFor = (key) => {
  if (collections[key]) return `/m/${key}`;
  if (key === 'dashboard') return '/';
  if (['users', 'roles', 'menus', 'templates', 'audit'].includes(key)) return `/admin/${key}`;
  return `/${key}`;
};

// A menu entry is shown when it isn't hidden and the user may view it (or any of its children).
function visibleMenu(menu, can, isCustomer) {
  const ok = (key) => key === 'dashboard' || can(key, 'view');
  return menu.filter((i) => !i.hidden).map((i) => {
    if (i.children) {
      const children = i.children.filter((c) => !c.hidden && ok(c.key));
      return children.length ? { ...i, children } : null;
    }
    if (isCustomer && i.key === 'activities') return null;
    return ok(i.key) ? i : null;
  }).filter(Boolean);
}

export default function Layout() {
  const { me, logout, can, openOrg } = useAuth();
  const [open, setOpen] = useState(false);
  const { user, org } = me;
  const platform = ['super_admin', 'it_support'].includes(user.user_type);
  const menu = org ? visibleMenu(me.menu, can, user.user_type === 'customer') : [];

  return (
    <div className={`shell${open ? ' nav-open' : ''}`}>
      <aside className="sidebar" onClick={(e) => e.target.closest('a') && setOpen(false)}>
        <div className="brand"><span className="logo">P</span> PDCA <small>v3</small></div>
        {org && <div className="org-name" title={org.name}>{org.name}</div>}
        <nav>
          {platform && (
            <div className="nav-group">
              <div className="nav-title">Platform</div>
              {user.user_type === 'super_admin' && <NavLink to="/platform" end>Console</NavLink>}
              {user.user_type === 'super_admin' && <NavLink to="/platform/orgs">Organisations</NavLink>}
              {user.user_type === 'super_admin' && <NavLink to="/platform/team">Platform team</NavLink>}
              {user.user_type === 'super_admin' && <NavLink to="/platform/templates">Global templates</NavLink>}
              {!org && <NavLink to="/tickets">IT support tickets</NavLink>}
            </div>
          )}
          {menu.map((i) => i.children ? (
            <div key={i.key} className="nav-group">
              <div className="nav-title">{i.label}</div>
              {i.children.map((c) => <NavLink key={c.key} to={pathFor(c.key)}>{c.label}</NavLink>)}
            </div>
          ) : (
            <NavLink key={i.key} to={pathFor(i.key)} end>{i.label}</NavLink>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="ghost menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Menu">☰</button>
          {user.user_type === 'super_admin' && org && (
            <span className="pill">Viewing {org.name} <button className="ghost small" onClick={() => openOrg(null)}>Exit</button></span>
          )}
          <span className="spacer" />
          <span className="who">{user.name} <span className="badge">{TYPE_LABEL[user.user_type]}{me.role ? ` · ${me.role.name}` : ''}</span></span>
          <NavLink to="/password" className="ghost small">Password</NavLink>
          <button className="ghost small" onClick={logout}>Sign out</button>
        </header>
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
