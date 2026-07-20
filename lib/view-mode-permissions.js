const { normalizeViewMode } = require('./acceptance-mode');

function canMutateViewMode(user, viewMode) {
    if (!user) return false;
    if (normalizeViewMode(viewMode) !== 'acceptance') return true;
    return user.role === 'admin';
}

module.exports = {
    canMutateViewMode
};
