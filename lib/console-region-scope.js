'use strict';

const { isSuperAdmin } = require('./admin-access');
const { getRegionByName } = require('./region-access');

// Must follow authentication: req.user.default_region is loaded from the account.
function scopeConsoleRegions(req, res, next) {
    res.set('Cache-Control', 'private, no-store');
    if (!isSuperAdmin(req.user)) {
        req.consoleRegions = new Set(req.user?.default_region ? [req.user.default_region] : []);
        return next();
    }

    const selection = req.query.region;
    const names = selection === undefined ? [] : Array.isArray(selection) ? selection : [selection];
    if (names.some(name => typeof name !== 'string' || getRegionByName(name)?.name !== name)) {
        return res.status(400).json({ error: '无效的地域筛选选项' });
    }
    req.consoleRegions = names.length ? new Set(names) : null;
    return next();
}

function matchesConsoleRegion(scope, region) {
    return scope === null || scope.has(region);
}

module.exports = { scopeConsoleRegions, matchesConsoleRegion };