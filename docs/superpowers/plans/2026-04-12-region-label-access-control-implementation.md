# Region Label Access Control Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add region labels as a backend-enforced point access boundary, provide admin editing for user/point regions, and tighten the desktop points-management table layout.

**Architecture:** Add a focused `lib/region-access.js` helper for region normalization, default migration, and access checks. Wire it into auth/user/point routes before touching UI so list/detail/export/update/delete/media operations all share the same permissions. Then expose admin-only region editing controls in the console and apply table-density CSS.

**Tech Stack:** Node.js, Express, NeDB, plain HTML/CSS/JavaScript, Node test runner

---

## File Map

- `E:/Documents/Code/gis-app/lib/region-access.js`
  Owns region constants, normalization, default user/point region helpers, and access checks.
- `E:/Documents/Code/gis-app/tests/region-access.test.js`
  Locks region normalization, existing-user defaults, point defaults, and access decisions.
- `E:/Documents/Code/gis-app/db/database.js`
  Adds region indexes and startup backfill for existing users/points.
- `E:/Documents/Code/gis-app/middleware/auth.js`
  Includes normalized `regions` and `default_region` on `req.user`.
- `E:/Documents/Code/gis-app/routes/auth.js`
  Returns region data in login responses.
- `E:/Documents/Code/gis-app/routes/users.js`
  Adds admin-managed `regions` and `default_region` to user list/create/update responses.
- `E:/Documents/Code/gis-app/routes/points.js`
  Enforces region filtering/authorization in list/detail/export/create/import/update/delete/media routes.
- `E:/Documents/Code/gis-app/public/admin.html`
  Adds user-region form controls and the point-region edit modal.
- `E:/Documents/Code/gis-app/public/js/admin.js`
  Renders user-region controls, validates defaults, adds point-region editing, and includes region in admin point updates.
- `E:/Documents/Code/gis-app/public/css/admin.css`
  Tightens desktop table spacing, keeps badges single-line, and styles region controls/modal.
- `E:/Documents/Code/gis-app/public/js/app.js`
  Carries current user region data locally where needed; no visible point region UI on the map page.
- `E:/Documents/Code/gis-app/public/index.html`
  Cache-busts script versions if map auth payload handling changes.

---

## Task 1: Add shared region rules and tests

**Files:**
- Create: `E:/Documents/Code/gis-app/lib/region-access.js`
- Create: `E:/Documents/Code/gis-app/tests/region-access.test.js`

- [ ] **Step 1: Write the failing region-access tests**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
    REGION_OPTIONS,
    DEFAULT_REGION,
    normalizeRegion,
    normalizeUserRegions,
    normalizeDefaultRegion,
    getDefaultUserRegionConfig,
    normalizePointRegion,
    canUserAccessPointRegion
} = require('../lib/region-access');

test('defines the fixed region options and fallback', () => {
    assert.deepEqual(REGION_OPTIONS, ['冷水滩', '祁阳', '零陵', '东安', '双牌', '道县', '宁远', '新田', '蓝山', '江永', '江华']);
    assert.equal(DEFAULT_REGION, '宁远');
    assert.equal(normalizeRegion('冷水滩'), '冷水滩');
    assert.equal(normalizeRegion('unknown'), '宁远');
    assert.equal(normalizeRegion(''), '宁远');
});

test('normalizes user regions and default region', () => {
    assert.deepEqual(normalizeUserRegions(['宁远', '冷水滩', '宁远', 'bad']), ['宁远', '冷水滩']);
    assert.deepEqual(normalizeUserRegions([]), ['宁远']);
    assert.equal(normalizeDefaultRegion('冷水滩', ['宁远', '冷水滩']), '冷水滩');
    assert.equal(normalizeDefaultRegion('蓝山', ['宁远', '冷水滩']), '宁远');
});

test('assigns existing user defaults by username', () => {
    assert.deepEqual(getDefaultUserRegionConfig({ username: 'admin' }), {
        regions: REGION_OPTIONS,
        default_region: '宁远'
    });
    assert.deepEqual(getDefaultUserRegionConfig({ username: 'lwg' }), {
        regions: ['冷水滩'],
        default_region: '冷水滩'
    });
    assert.deepEqual(getDefaultUserRegionConfig({ username: 'jeff' }), {
        regions: ['宁远'],
        default_region: '宁远'
    });
});

test('normalizes point region and checks access by user region membership', () => {
    assert.equal(normalizePointRegion(''), '宁远');
    assert.equal(normalizePointRegion('双牌'), '双牌');
    assert.equal(canUserAccessPointRegion({ regions: ['冷水滩'] }, '冷水滩'), true);
    assert.equal(canUserAccessPointRegion({ regions: ['冷水滩'] }, '宁远'), false);
    assert.equal(canUserAccessPointRegion({ regions: REGION_OPTIONS }, '江华'), true);
});
```

- [ ] **Step 2: Run the new test to verify it fails**

Run: `node --test tests/region-access.test.js`  
Expected: FAIL because `lib/region-access.js` does not exist yet.

- [ ] **Step 3: Implement the shared region helper**

```js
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
        if (region && !normalized.includes(region)) normalized.push(region);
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
    const username = String(user.username || '').trim().toLowerCase();
    if (username === 'admin') {
        return { regions: REGION_OPTIONS.slice(), default_region: DEFAULT_REGION };
    }
    if (username === 'lwg') {
        return { regions: ['冷水滩'], default_region: '冷水滩' };
    }
    return { regions: [DEFAULT_REGION], default_region: DEFAULT_REGION };
}

function normalizeUserRegionConfig(user = {}) {
    const defaults = getDefaultUserRegionConfig(user);
    const regions = normalizeUserRegions(user.regions, defaults.regions);
    const default_region = normalizeDefaultRegion(user.default_region || defaults.default_region, regions);
    return { regions, default_region };
}

function normalizePointRegion(value) {
    return normalizeRegion(value, DEFAULT_REGION);
}

function canUserAccessPointRegion(user, pointRegion) {
    const userRegions = normalizeUserRegionConfig(user).regions;
    return userRegions.includes(normalizePointRegion(pointRegion));
}

function getPointRegionQueryForUser(user) {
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
```

- [ ] **Step 4: Run the region tests to verify they pass**

Run: `node --test tests/region-access.test.js`  
Expected: PASS.

---

## Task 2: Backfill database records and include region data in auth/users APIs

**Files:**
- Modify: `E:/Documents/Code/gis-app/db/database.js`
- Modify: `E:/Documents/Code/gis-app/middleware/auth.js`
- Modify: `E:/Documents/Code/gis-app/routes/auth.js`
- Modify: `E:/Documents/Code/gis-app/routes/users.js`

- [ ] **Step 1: Reuse the region helper regression tests for startup normalization**

Reuse `tests/region-access.test.js` from Task 1; no database integration test is required because the project does not currently test NeDB startup side effects. The helper tests provide the behavior lock.

- [ ] **Step 2: Update database startup backfill**

In `db/database.js`, import `REGION_OPTIONS`, `DEFAULT_REGION`, `getDefaultUserRegionConfig`, and `normalizePointRegion`. Add:

```js
points.ensureIndex({ fieldName: 'region' });

async function backfillRegionFields() {
  const allUsers = await users.find({});
  for (const user of allUsers) {
    const defaults = getDefaultUserRegionConfig(user);
    if (!Array.isArray(user.regions) || user.regions.length === 0 || !user.default_region) {
      await users.update({ _id: user._id }, { $set: defaults });
    }
  }

  const allPoints = await points.find({});
  for (const point of allPoints) {
    if (!point.region) {
      await points.update({ _id: point._id }, { $set: { region: DEFAULT_REGION } });
    } else {
      const normalized = normalizePointRegion(point.region);
      if (normalized !== point.region) {
        await points.update({ _id: point._id }, { $set: { region: normalized } });
      }
    }
  }
}
```

Call `backfillRegionFields()` after `initAdmin()` starts, catching and logging errors.

- [ ] **Step 3: Include normalized regions on authenticated users**

In `middleware/auth.js`, import `normalizeUserRegionConfig` and set:

```js
const regionConfig = normalizeUserRegionConfig(user);
req.user = user ? {
  id: user._id,
  username: user.username,
  role: user.role,
  regions: regionConfig.regions,
  default_region: regionConfig.default_region
} : null;
```

- [ ] **Step 4: Include regions in auth responses**

In `routes/auth.js`, normalize the user region config and return `regions` and `default_region` in the login payload. `/me` already returns `req.user` after middleware changes.

- [ ] **Step 5: Update user list/create/update**

In `routes/users.js`, import `normalizeUserRegionConfig`, `normalizeUserRegions`, and `normalizeDefaultRegion`. Return `regions` and `default_region` in all user JSON responses. On create/update, normalize incoming `regions` and `default_region`; default missing values to `宁远`.

- [ ] **Step 6: Run syntax and region tests**

Run:

```powershell
node --check db/database.js
node --check middleware/auth.js
node --check routes/auth.js
node --check routes/users.js
node --test tests/region-access.test.js
```

Expected: all pass.

---

## Task 3: Enforce region access in point APIs

**Files:**
- Modify: `E:/Documents/Code/gis-app/routes/points.js`
- Modify: `E:/Documents/Code/gis-app/tests/region-access.test.js`

- [ ] **Step 1: Extend helper tests for create/import/admin behavior**

Add tests in `tests/region-access.test.js` for `normalizeUserRegionConfig`, `getPointRegionQueryForUser`, and `canUserAccessPointRegion` with users that have one vs multiple regions. Verify a user with `['冷水滩', '宁远']` can access both but not `江华`.

- [ ] **Step 2: Run tests to verify they fail if helper exports are missing**

Run: `node --test tests/region-access.test.js`  
Expected: fail only if the added helper export behavior is missing; otherwise pass.

- [ ] **Step 3: Add route-local authorization helpers**

In `routes/points.js`, import:

```js
const {
    normalizeUserRegionConfig,
    normalizePointRegion,
    canUserAccessPointRegion
} = require('../lib/region-access');
```

Add helpers:

```js
function getRequestRegionConfig(user) {
    return normalizeUserRegionConfig(user);
}

function isPointAccessibleToUser(point, user) {
    return canUserAccessPointRegion(user, point && point.region);
}

function filterPointsByUserRegion(pointList, user) {
    return (pointList || []).filter(point => isPointAccessibleToUser(point, user));
}

function resolvePointRegionForRequest(req, requestedRegion) {
    if (req.user && req.user.role === 'admin' && requestedRegion !== undefined) {
        return normalizePointRegion(requestedRegion);
    }
    return getRequestRegionConfig(req.user).default_region;
}
```

- [ ] **Step 4: Apply filtering to point list and export**

After `normalizePointRecord` in `GET /` and `GET /export`, filter with `filterPointsByUserRegion(normalizedPoints, req.user)`. Include `region: normalizePointRegion(p.region)` in list and detail API JSON responses so the admin console can edit it, but keep the export object literals unchanged so exported files do not contain a region column.

- [ ] **Step 5: Apply authorization to detail/update/delete/media routes**

For every route that loads a point by id before acting, after normalizing the point, add:

```js
if (!isPointAccessibleToUser(point, req.user)) {
    return res.status(404).json({ error: 'Point not found' });
}
```

Use this for `GET /:id`, `PUT /:id`, `DELETE /:id`, media upload/delete routes, and batch delete/import where applicable.

- [ ] **Step 6: Apply region on create and batch import**

On `POST /`, add `region: resolvePointRegionForRequest(req, req.body.region)` to inserted points and response.

On `POST /batch`, read `p.region` or `p['地域']` and insert `region: resolvePointRegionForRequest(req, p.region || p['地域'])`.

- [ ] **Step 7: Allow admin point region updates**

In `PUT /:id`, if `req.body.region !== undefined` and `req.user.role === 'admin'`, set `updates.region = normalizePointRegion(req.body.region)`. If a non-admin sends `region`, ignore it.

- [ ] **Step 8: Ensure export still excludes region**

Review the export object literals and do not add `region` to either construction or acceptance export rows.

- [ ] **Step 9: Run backend checks**

Run:

```powershell
node --check routes/points.js
node --test tests/region-access.test.js tests/acceptance-mode.test.js tests/acceptance-workload.test.js tests/point-mode-record.test.js tests/point-export-media.test.js tests/point-status.test.js tests/marker-assets.test.js
```

Expected: all pass.

---

## Task 4: Add admin UI controls for user and point regions

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/admin.html`
- Modify: `E:/Documents/Code/gis-app/public/js/admin.js`
- Modify: `E:/Documents/Code/gis-app/public/css/admin.css`

- [ ] **Step 1: Add frontend region constants and helpers**

In `public/js/admin.js`, add:

```js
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
    const defaultRegion = normalizeRegion(value, '');
    return defaultRegion && normalizedRegions.includes(defaultRegion)
        ? defaultRegion
        : normalizedRegions[0];
}
```

Mirror backend behavior.

- [ ] **Step 2: Add user modal controls**

In `public/admin.html`, inside `#userForm`, add:

```html
<div class="form-group">
  <label>地域标签</label>
  <div class="region-checkbox-grid" id="userRegions"></div>
</div>
<div class="form-group">
  <label for="userDefaultRegion">默认地域</label>
  <select id="userDefaultRegion" required></select>
</div>
```

- [ ] **Step 3: Render and sync user region controls**

In `public/js/admin.js`, implement:

```js
function renderUserRegionCheckboxes(selectedRegions = [DEFAULT_REGION]) {
    const container = document.getElementById('userRegions');
    if (!container) return;
    const selected = new Set(normalizeUserRegions(selectedRegions));
    container.innerHTML = REGION_OPTIONS.map(region => `
        <label class="region-checkbox">
            <input type="checkbox" value="${escapeHtml(region)}" ${selected.has(region) ? 'checked' : ''}>
            <span>${escapeHtml(region)}</span>
        </label>
    `).join('');
    updateDefaultRegionOptions(Array.from(selected), document.getElementById('userDefaultRegion')?.value || DEFAULT_REGION);
}

function updateDefaultRegionOptions(selectedRegions, preferredDefault = DEFAULT_REGION) {
    const select = document.getElementById('userDefaultRegion');
    if (!select) return;
    const regions = normalizeUserRegions(selectedRegions);
    const selectedDefault = normalizeDefaultRegion(preferredDefault, regions);
    select.innerHTML = regions.map(region => `<option value="${escapeHtml(region)}">${escapeHtml(region)}</option>`).join('');
    select.value = selectedDefault;
}

function getSelectedUserRegions() {
    const container = document.getElementById('userRegions');
    if (!container) return [DEFAULT_REGION];
    return normalizeUserRegions(Array.from(container.querySelectorAll('input[type="checkbox"]:checked')).map(input => input.value));
}
```

Call these from `openAddUserModal`, `editUser`, and `initEventListeners`.

- [ ] **Step 4: Include user regions in save payload**

In `handleUserSubmit`, add:

```js
const regions = getSelectedUserRegions();
if (regions.length === 0) { showToast('请至少选择一个地域标签', 'error'); return; }
data.regions = regions;
data.default_region = normalizeDefaultRegion(document.getElementById('userDefaultRegion').value, regions);
```

- [ ] **Step 5: Add point region edit modal**

In `public/admin.html`, add:

```html
<div class="modal" id="pointRegionModal">
  <div class="modal-content">
    <div class="modal-header">
      <h2>修改点位地域</h2>
      <button class="close-btn" data-modal="pointRegionModal">×</button>
    </div>
    <form id="pointRegionForm">
      <input type="hidden" id="pointRegionPointId">
      <div class="form-group">
        <label for="pointRegionSelect">地域</label>
        <select id="pointRegionSelect" required></select>
      </div>
      <button type="submit" class="submit-btn">保存</button>
    </form>
  </div>
</div>
```

- [ ] **Step 6: Add point row region button for admins**

In `renderPointsTable`, include a `地域` button in the action cell only for admins:

```html
${currentUser && currentUser.role === 'admin' ? `<button class="btn-sm btn-region edit-point-region-btn" data-point-id="${escapeHtml(point.id)}">地域</button>` : ''}
```

Add click handling before the existing jump button path, and implement `openPointRegionModal(pointId)` and `handlePointRegionSubmit()`.

- [ ] **Step 7: Style the controls**

In `public/css/admin.css`, add compact checkbox grid styling and action-button spacing for `.btn-region`.

- [ ] **Step 8: Update cache versions**

Bump `admin.css` and `admin.js` query versions in `public/admin.html`.

- [ ] **Step 9: Run frontend syntax checks**

Run:

```powershell
node --check public/js/admin.js
```

Expected: pass.

---

## Task 5: Tighten desktop points table layout

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/css/admin.css`
- Modify: `E:/Documents/Code/gis-app/public/admin.html`

- [ ] **Step 1: Add desktop-only density rules**

In `public/css/admin.css`, outside the mobile media query:

```css
@media (min-width: 769px) {
    .admin-main {
        padding-left: 18px;
        padding-right: 18px;
    }

    #pointsPanel .panel-body {
        padding-left: 18px;
        padding-right: 18px;
    }

    #pointsTable th,
    #pointsTable td {
        padding-left: 10px;
        padding-right: 10px;
    }

    #pointsTable .color-badge,
    #pointsTable .urgency-badge {
        white-space: nowrap;
    }
}
```

- [ ] **Step 2: Verify mobile rules still override mobile layout**

Confirm the existing `@media (max-width: 768px)` section remains after the desktop block and still defines mobile table visibility.

- [ ] **Step 3: Bump cache version**

If not already bumped in Task 4, bump `admin.css` version in `public/admin.html`.

- [ ] **Step 4: Run no-op syntax checks**

Run:

```powershell
node --check public/js/admin.js
```

Expected: pass. CSS requires browser visual review.

---

## Task 6: Final verification and manual review checklist

**Files:**
- Verify all modified files.

- [ ] **Step 1: Run full relevant tests**

Run:

```powershell
node --test tests/region-access.test.js tests/acceptance-mode.test.js tests/acceptance-workload.test.js tests/point-mode-record.test.js tests/point-export-media.test.js tests/point-status.test.js tests/marker-assets.test.js
```

Expected: all pass.

- [ ] **Step 2: Run full syntax checks**

Run:

```powershell
node --check db/database.js
node --check middleware/auth.js
node --check routes/auth.js
node --check routes/users.js
node --check routes/points.js
node --check public/js/admin.js
node --check public/js/app.js
node --check public/js/api.js
node --check lib/region-access.js
```

Expected: all pass.

- [ ] **Step 3: Manual browser review checklist**

Verify manually:

- Admin user can edit a user's region list and default region.
- User `lwg` only sees/operates `冷水滩` points after migration.
- Other existing non-admin users only see/operate `宁远` points after migration.
- Admin can change a point region from the point-management row action.
- Non-admin users do not see point region editing controls.
- Map/detail/export/dashboard all filter by the current user's region access.
- Export does not include a region column.
- Desktop points table has reduced side whitespace and one-line progress/urgency badges.
