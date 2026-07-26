const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { canMutateViewMode } = require('../lib/view-mode-permissions');

const routesSource = fs.readFileSync(path.join(__dirname, '..', 'routes', 'points.js'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');
const sessionSource = fs.readFileSync(
    path.join(__dirname, '..', 'gis-app-ios', 'HazardManagement', 'Features', 'Auth', 'SessionStore.swift'),
    'utf8'
);
const mapSource = fs.readFileSync(
    path.join(__dirname, '..', 'gis-app-ios', 'HazardManagement', 'Features', 'Points', 'MapScreen.swift'),
    'utf8'
);
const listSource = fs.readFileSync(
    path.join(__dirname, '..', 'gis-app-ios', 'HazardManagement', 'Features', 'Points', 'PointListScreen.swift'),
    'utf8'
);
const detailSource = fs.readFileSync(
    path.join(__dirname, '..', 'gis-app-ios', 'HazardManagement', 'Features', 'Points', 'PointDetailSheet.swift'),
    'utf8'
);

test('advanced users can view acceptance mode but cannot mutate it server-side', () => {
    assert.equal(canMutateViewMode({ role: 'advanced' }, 'construction'), true);
    assert.equal(canMutateViewMode({ role: 'advanced' }, 'acceptance'), false);
    assert.equal(canMutateViewMode({ role: 'admin' }, 'acceptance'), true);
    assert.equal(canMutateViewMode({ role: 'normal' }, 'acceptance'), false);
});

test('point mutation routes reject non-admin acceptance-mode changes', () => {
    assert.match(routesSource, /function requireMutableViewMode/);
    assert.match(routesSource, /router\.post\('\/', requireRole\('normal', 'advanced', 'admin'\), requireMutableViewMode,/);
    assert.match(routesSource, /router\.post\('\/batch', requireRole\('advanced', 'admin'\), requireMutableViewMode,/);
    assert.match(routesSource, /router\.delete\('\/batch', requireRole\('advanced', 'admin'\), requireMutableViewMode,/);
    assert.match(routesSource, /router\.put\('\/:id', requireRole\('advanced', 'admin'\), requireMutableViewMode,/);
    assert.match(routesSource, /router\.delete\('\/:id', requireRole\('advanced', 'admin'\), requireMutableViewMode,/);
    assert.match(routesSource, /router\.post\('\/:id\/images', requireRole\('normal', 'advanced', 'admin'\), requireMutableViewMode, handleSingleMediaUpload,/);
    assert.match(routesSource, /router\.delete\('\/:id\/images\/:imageId', requireRole\('advanced', 'admin'\), requireMutableViewMode,/);
});

test('web map lets advanced users enter acceptance mode while making it read-only', () => {
    assert.match(appSource, /function canUseAcceptanceMode/);
    assert.match(appSource, /currentUser\.role === 'admin' \|\| currentUser\.role === 'advanced'/);
    assert.match(appSource, /function canModifyCurrentViewMode/);
    assert.match(appSource, /isAcceptanceMode\(\)\s*\?\s*currentUser\.role === 'admin'/);
    assert.match(appSource, /const canToggleMode = canUseAcceptanceMode\(\)/);
    assert.match(appSource, /if \(!canUseAcceptanceMode\(\) \|\| !window\.PointViewMode\)/);
    assert.match(appSource, /const canEdit = canEditPointInCurrentMode\(\)/);
    assert.match(appSource, /const canUpload = canModifyCurrentViewMode\(\) && mediaItems\.length < mediaLimit/);
    assert.match(appSource, /const canCreate = canCreatePointInCurrentMode\(\)/);
    assert.match(appSource, /addPointBtn\.disabled = !canCreate/);
    assert.match(appSource, /watermarkBtn\.disabled = !canCreate/);
});

test('web admin lets advanced users enter acceptance mode but disables destructive edits there', () => {
    assert.match(adminSource, /function canUseAcceptanceMode/);
    assert.match(adminSource, /const canToggleMode = canUseAcceptanceMode\(\)/);
    assert.match(adminSource, /if \(!canUseAcceptanceMode\(\) \|\| !window\.PointViewMode\)/);
    assert.match(adminSource, /function canModifyCurrentViewMode/);
    assert.match(adminSource, /batchDeleteBtn\.disabled = !hasSelectedPoints \|\| !canModifyCurrentViewMode\(\)/);
    assert.match(adminSource, /async function handleImport\(file\) \{[\s\S]*if \(!canModifyCurrentViewMode\(\)\)/);
    assert.match(adminSource, /async function handleBatchDelete\(\) \{[\s\S]*if \(!canModifyCurrentViewMode\(\)\)/);
});

test('iOS permissions are mode-aware for acceptance read-only access', () => {
    assert.match(sessionSource, /var canUseAcceptanceMode: Bool/);
    assert.match(sessionSource, /role == \.admin \|\| role == \.advanced/);
    assert.match(sessionSource, /func canCreate\(in mode: ViewMode\) -> Bool/);
    assert.match(sessionSource, /func canEditOrDelete\(in mode: ViewMode\) -> Bool/);
    assert.match(sessionSource, /mode == \.acceptance[\s\S]*role == \.admin/);
    assert.match(mapSource, /PointControlBar\(\s*points: points,\s*canUseAcceptanceMode: session\.canUseAcceptanceMode,/);
    assert.match(mapSource, /if canUseAcceptanceMode \{[\s\S]*Text\("验收"\)\.tag\(ViewMode\.acceptance\)/);
    assert.match(listSource, /if session\.canUseAcceptanceMode \{[\s\S]*Text\("验收"\)\.tag\(ViewMode\.acceptance\)/);
    assert.match(mapSource, /session\.canCreate\(in: points\.mode\)/);
    assert.doesNotMatch(listSource, /session\.canCreate\(in: points\.mode\)/);
    assert.match(detailSource, /session\.canEditOrDelete\(in: points\.mode\)/);
    // Acceptance-stage media is gated by acceptance-mode permissions even while
    // browsing in construction mode, so normal users cannot write acceptance evidence.
    assert.match(detailSource, /let permissionMode: ViewMode = stage == \.acceptance \? \.acceptance : points\.mode/);
    assert.match(detailSource, /session\.canCreate\(in: permissionMode\)/);
});
