const REGION_OPTIONS = ['冷水滩', '祁阳', '零陵', '东安', '双牌', '道县', '宁远', '新田', '蓝山', '江永', '江华'];
const DEFAULT_REGION = '宁远';

function normalizeRegion(value, fallback = DEFAULT_REGION) {
    const text = String(value || '').trim();
    return REGION_OPTIONS.includes(text) ? text : fallback;
}

function normalizeUserRegions(value, fallback = [DEFAULT_REGION]) {
    const rawValues = Array.isArray(value) ? value : [value];
    const normalized = [];
    rawValues.forEach(item => {
        const region = normalizeRegion(item, '');
        if (region && !normalized.includes(region)) {
            normalized.push(region);
        }
    });
    return normalized.length > 0 ? normalized : fallback.slice();
}

function normalizeDefaultRegion(value, regions) {
    const normalizedRegions = normalizeUserRegions(regions);
    const normalizedDefault = normalizeRegion(value, '');
    return normalizedDefault && normalizedRegions.includes(normalizedDefault)
        ? normalizedDefault
        : normalizedRegions[0];
}

function getDefaultUserRegionConfig(user = {}) {
    const safeUser = user || {};
    const username = String(safeUser.username || '').trim().toLowerCase();
    if (username === 'admin') {
        return { regions: REGION_OPTIONS.slice(), default_region: DEFAULT_REGION };
    }
    if (username === 'lwg') {
        return { regions: ['冷水滩'], default_region: '冷水滩' };
    }
    return { regions: [DEFAULT_REGION], default_region: DEFAULT_REGION };
}

function normalizeUserRegionConfig(user = {}) {
    const safeUser = user || {};
    const defaults = getDefaultUserRegionConfig(safeUser);
    const regions = normalizeUserRegions(safeUser.regions, defaults.regions);
    const default_region = normalizeDefaultRegion(safeUser.default_region || defaults.default_region, regions);
    return { regions, default_region };
}

function normalizePointRegion(value) {
    return normalizeRegion(value, DEFAULT_REGION);
}

function canUserAccessPointRegion(user, pointRegion) {
    if (!user) {
        return false;
    }
    const userRegions = normalizeUserRegionConfig(user).regions;
    return userRegions.includes(normalizePointRegion(pointRegion));
}

function getPointRegionQueryForUser(user) {
    if (!user) {
        return { region: { $in: [] } };
    }
    return { region: { $in: normalizeUserRegionConfig(user).regions } };
}

module.exports = {
    REGION_OPTIONS,
    DEFAULT_REGION,
    normalizeRegion,
    normalizeUserRegions,
    normalizeDefaultRegion,
    getDefaultUserRegionConfig,
    normalizeUserRegionConfig,
    normalizePointRegion,
    canUserAccessPointRegion,
    getPointRegionQueryForUser
};
