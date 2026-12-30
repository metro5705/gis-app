'use strict';

const SUPER_ADMIN_USERNAME = 'admin';
const SUPER_ADMIN_ROLE = 'admin';
const MANAGER_ROLE = 'manager';

function isSuperAdmin(user) {
    return user?.username === SUPER_ADMIN_USERNAME && user.role === SUPER_ADMIN_ROLE;
}

function effectiveRole(user) {
    // Old sessions are loaded from the database on every request. Even an
    // unmigrated legacy admin row must never acquire system authority.
    return user?.role === SUPER_ADMIN_ROLE && !isSuperAdmin(user) ? MANAGER_ROLE : user?.role;
}

function canManageOperations(user) {
    return isSuperAdmin(user) || effectiveRole(user) === MANAGER_ROLE;
}

async function migrateLegacyAdministrators(users, settings) {
    const { ROLE_POLICY_DOC_ID } = require('./role-permissions');
    const policy = await settings.findOne({ _id: ROLE_POLICY_DOC_ID });
    if (Array.isArray(policy?.roles) && policy.roles.some(role =>
        role?.code?.trim?.() === MANAGER_ROLE && role.builtin !== true)) {
        // A pre-existing custom role must not silently gain operations authority.
        throw new Error('Existing custom role "manager" conflicts with the reserved role; rename it and its user assignments before upgrading.');
    }
    await users.update(
        { username: { $ne: SUPER_ADMIN_USERNAME }, role: SUPER_ADMIN_ROLE },
        { $set: { role: MANAGER_ROLE } },
        { multi: true }
    );
}

module.exports = {
    SUPER_ADMIN_USERNAME, SUPER_ADMIN_ROLE, MANAGER_ROLE,
    isSuperAdmin, effectiveRole, canManageOperations, migrateLegacyAdministrators
};
