// Roles and the rules a screen follows. The database checks the same rules (require_role); this only decides what is shown.
import { t } from './i18n.js';

export const LEVEL = { viewer: 0, operator: 1, manager: 2, admin: 3 };
export const ROLES = ['admin', 'manager', 'operator', 'viewer'];
export const can = (role, min) => (LEVEL[role] ?? -1) >= LEVEL[min];

export function roleLabel(r) {
  switch (r) {
    case 'admin': return t('Administrator');
    case 'manager': return t('Menejer');
    case 'operator': return t('Operator');
    case 'viewer': return t("Ko'ruvchi");
    default: return r;
  }
}
