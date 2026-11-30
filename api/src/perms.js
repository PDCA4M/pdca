import { collections, PERMS } from '../../shared/modules.js';

// Admin screens that sit outside module collections.
export const ADMIN_SCREENS = ['users', 'roles', 'menus', 'templates', 'audit'];
export const COMMON_SCREENS = ['activities', 'tickets'];
export const ALL_SCREENS = [...Object.keys(collections), ...COMMON_SCREENS, ...ADMIN_SCREENS];

const all = (screens, perms) => Object.fromEntries(screens.map((s) => [s, perms]));

// Effective permissions for a user, as { screen: [perms] }.
// Org modules switched off by the super admin are removed for everyone.
export function effectivePermissions(user, role, org) {
  const enabled = (s) => !collections[s] || !org || org.modules.includes(collections[s].module);
  let p;
  switch (user.user_type) {
    case 'super_admin':
      // When a super admin opens an organisation, they act as its admin.
      p = all(ALL_SCREENS, PERMS);
      break;
    case 'admin':
      p = all(ALL_SCREENS, PERMS);
      break;
    case 'it_support':
      p = { tickets: ['view', 'create', 'edit'] };
      break;
    case 'customer':
      p = Object.fromEntries(Object.values(collections).filter((c) => c.customer).map((c) => [c.name, ['view', 'create']]));
      p.tickets = ['view', 'create'];
      break;
    default: {
      // manager / employee: role permissions, or sensible defaults with no role.
      const business = Object.keys(collections);
      if (role) p = { ...role.permissions };
      else if (user.user_type === 'manager') p = all(business, ['view', 'create', 'edit', 'approve']);
      else p = all(business, ['view', 'create', 'edit']);
      p.activities = ['view', 'edit'];
      p.tickets = ['view', 'create'];
      if (user.user_type === 'manager') p.audit = ['view'];
    }
  }
  for (const s of Object.keys(p)) if (!enabled(s) || !p[s]?.length) delete p[s];
  return p;
}

export const can = (req, screen, perm) => !!req.perms?.[screen]?.includes(perm);
