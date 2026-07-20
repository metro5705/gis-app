# Edit Header, Export Media Columns, And Login Limit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the edit-point modal header layout, extend point exports with six before/after media filename columns, and scope login failure throttling to the same client IP plus the same terminal only.

**Architecture:** Keep the risky behavior changes behind small shared helpers first: one helper to compose export media columns from point media rows, and one helper to generate the login rate-limit key from trusted client metadata. Then wire those helpers into the existing point export flow and server login limiter, and finish with a focused edit-modal header style pass plus cache-version bumps.

**Tech Stack:** Node.js, Express, express-rate-limit, plain HTML/CSS/JavaScript, Node test runner

---

### Task 1: Lock export-media columns and login limiter keys with tests first

**Files:**
- Create: `E:/Documents/Code/gis-app/tests/point-export-media.test.js`
- Create: `E:/Documents/Code/gis-app/tests/login-rate-limit.test.js`
- Create: `E:/Documents/Code/gis-app/lib/point-export-media.js`
- Create: `E:/Documents/Code/gis-app/lib/login-rate-limit.js`

- [ ] **Step 1: Write the failing export-media helper tests**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPointMediaExportColumns } = require('../lib/point-export-media');

test('fills missing media export cells with 空', () => {
    const result = buildPointMediaExportColumns([]);
    assert.deepEqual(result, {
        '整治前照片1': '空',
        '整治前照片2': '空',
        '整治前照片3': '空',
        '整治后照片1': '空',
        '整治后照片2': '空',
        '整治后照片3': '空'
    });
});

test('uses the first three filenames per stage in created order', () => {
    const result = buildPointMediaExportColumns([
        { stage: 'before', filename: 'before-1.jpg' },
        { stage: 'before', filename: 'before-2.jpg' },
        { stage: 'before', filename: 'before-3.mp4' },
        { stage: 'before', filename: 'before-4.jpg' },
        { stage: 'after', filename: 'after-1.jpg' }
    ]);

    assert.equal(result['整治前照片1'], 'before-1.jpg');
    assert.equal(result['整治前照片2'], 'before-2.jpg');
    assert.equal(result['整治前照片3'], 'before-3.mp4');
    assert.equal(result['整治后照片1'], 'after-1.jpg');
    assert.equal(result['整治后照片2'], '空');
    assert.equal(result['整治后照片3'], '空');
});
```

- [ ] **Step 2: Run the new export-media test file to verify it fails**

Run: `node --test tests/point-export-media.test.js`  
Expected: FAIL because `lib/point-export-media.js` does not exist yet

- [ ] **Step 3: Write the minimal export-media helper implementation**

```js
function normalizeMediaStage(stage) {
    return stage === 'after' ? 'after' : 'before';
}

function buildPointMediaExportColumns(pointMedia = []) {
    const before = [];
    const after = [];

    pointMedia.forEach(item => {
        const target = normalizeMediaStage(item && item.stage) === 'after' ? after : before;
        if (item && item.filename) {
            target.push(String(item.filename));
        }
    });

    return {
        '整治前照片1': before[0] || '空',
        '整治前照片2': before[1] || '空',
        '整治前照片3': before[2] || '空',
        '整治后照片1': after[0] || '空',
        '整治后照片2': after[1] || '空',
        '整治后照片3': after[2] || '空'
    };
}

module.exports = { buildPointMediaExportColumns };
```

- [ ] **Step 4: Run the export-media test file again to verify it passes**

Run: `node --test tests/point-export-media.test.js`  
Expected: PASS

- [ ] **Step 5: Write the failing login-rate-limit key tests**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { getLoginAttemptKey } = require('../lib/login-rate-limit');

function makeReq({ ip, deviceId, userAgent } = {}) {
    return {
        ip: ip || '127.0.0.1',
        get(name) {
            const key = String(name || '').toLowerCase();
            if (key === 'x-client-device-id') return deviceId || '';
            if (key === 'user-agent') return userAgent || '';
            return '';
        }
    };
}

test('builds the same key for the same ip and same device id', () => {
    const a = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', deviceId: 'device-a', userAgent: 'UA-1' }));
    const b = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', deviceId: 'device-a', userAgent: 'UA-1' }));
    assert.equal(a, b);
});

test('separates rate-limit buckets by ip even for the same username elsewhere', () => {
    const a = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', deviceId: 'device-a', userAgent: 'UA-1' }));
    const b = getLoginAttemptKey(makeReq({ ip: '2.2.2.2', deviceId: 'device-a', userAgent: 'UA-1' }));
    assert.notEqual(a, b);
});

test('falls back to user-agent when no device id is present', () => {
    const a = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', userAgent: 'UA-1' }));
    const b = getLoginAttemptKey(makeReq({ ip: '1.1.1.1', userAgent: 'UA-2' }));
    assert.notEqual(a, b);
});
```

- [ ] **Step 6: Run the new login-rate-limit test file to verify it fails**

Run: `node --test tests/login-rate-limit.test.js`  
Expected: FAIL because `lib/login-rate-limit.js` does not exist yet

- [ ] **Step 7: Write the minimal login-rate-limit helper implementation**

```js
function normalizeClientPart(value, fallback) {
    const text = String(value || '').trim();
    return text || fallback;
}

function getClientDeviceId(req) {
    return normalizeClientPart(req.get('x-client-device-id'), '');
}

function getClientUserAgent(req) {
    return normalizeClientPart(req.get('user-agent'), 'unknown-agent');
}

function getClientIp(req) {
    return normalizeClientPart(req.ip, 'unknown-ip');
}

function getLoginAttemptKey(req) {
    const clientId = getClientDeviceId(req) || getClientUserAgent(req);
    return `${getClientIp(req)}::${clientId}`;
}

module.exports = { getLoginAttemptKey };
```

- [ ] **Step 8: Run both new helper test files together**

Run: `node --test tests/point-export-media.test.js tests/login-rate-limit.test.js`  
Expected: PASS

### Task 2: Move point export media-column assembly to the server export flow

**Files:**
- Modify: `E:/Documents/Code/gis-app/routes/points.js`
- Modify: `E:/Documents/Code/gis-app/public/js/api.js`
- Modify: `E:/Documents/Code/gis-app/public/js/admin.js`
- Modify: `E:/Documents/Code/gis-app/lib/point-export-media.js`
- Test: `E:/Documents/Code/gis-app/tests/point-export-media.test.js`

- [ ] **Step 1: Update the points export route to support exporting all points or selected IDs with media filenames**

Use the existing `/api/points/export` route instead of the lightweight list data:

```js
router.get('/export', requireRole('advanced', 'admin'), async (req, res) => {
    const ids = normalizeQueryList(req.query.id);
    const query = ids.length > 0 ? { _id: { $in: ids } } : {};
    const exportPoints = await points.find(query).sort({ created_at: -1 });
    const pointIds = exportPoints.map(point => point._id);
    const pointMedia = await images.find({ point_id: { $in: pointIds } }).sort({ created_at: 1 });
    // group media by point_id and merge buildPointMediaExportColumns(...) into each row
});
```

- [ ] **Step 2: Build export rows with the existing point fields plus the six media filename columns**

Compose each row like this:

```js
{
    name: point.name,
    color: point.color,
    urgency: resolveUrgencyForColor(point.color, point.urgency),
    lng: point.lng,
    lat: point.lat,
    reporter: point.reporter || '',
    remark: point.remark || '',
    created_at: point.created_at || null,
    completed_at: normalizeCompletedAtValue(point.completed_at),
    ...buildPointMediaExportColumns(mediaByPointId[point._id] || [])
}
```

- [ ] **Step 3: Extend the API client so export requests can carry selected point IDs**

```js
async exportPoints(ids = []) {
    const params = new URLSearchParams();
    (Array.isArray(ids) ? ids : []).filter(Boolean).forEach(id => params.append('id', id));
    return this.request(`/points/export${params.toString() ? `?${params.toString()}` : ''}`);
}
```

- [ ] **Step 4: Switch the admin export flow to fetch export-ready rows from the backend route**

Replace the current client-only `buildPointExportData(sourcePoints)` path with:

```js
const selectedIds = exportScope === 'selected' ? Array.from(selectedPointIds) : [];
const data = await api.exportPoints(selectedIds);
```

Keep the existing workbook/blob generation, but use the server-returned rows.

- [ ] **Step 5: Preserve the current Chinese Excel headers while appending the six media columns at the end**

Update `buildPointExportRows` to include:

```js
'整治前照片1': point['整治前照片1'] || '空',
'整治前照片2': point['整治前照片2'] || '空',
'整治前照片3': point['整治前照片3'] || '空',
'整治后照片1': point['整治后照片1'] || '空',
'整治后照片2': point['整治后照片2'] || '空',
'整治后照片3': point['整治后照片3'] || '空'
```

- [ ] **Step 6: Re-run the helper tests after the route/admin wiring**

Run: `node --test tests/point-export-media.test.js`  
Expected: PASS

### Task 3: Scope login throttling to the same trusted IP plus the same terminal only

**Files:**
- Modify: `E:/Documents/Code/gis-app/server.js`
- Modify: `E:/Documents/Code/gis-app/public/js/api.js`
- Modify: `E:/Documents/Code/gis-app/lib/login-rate-limit.js`
- Test: `E:/Documents/Code/gis-app/tests/login-rate-limit.test.js`

- [ ] **Step 1: Add a stable client-device ID helper to the API client**

Add a browser-stable device ID key:

```js
getClientDeviceId() {
    const storageKey = 'client_device_id';
    let deviceId = localStorage.getItem(storageKey);
    if (!deviceId) {
        deviceId = (window.crypto && typeof window.crypto.randomUUID === 'function')
            ? window.crypto.randomUUID()
            : `device-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        localStorage.setItem(storageKey, deviceId);
    }
    return deviceId;
}
```

- [ ] **Step 2: Send the device ID only on the login request**

```js
async login(username, password) {
    const data = await this.request('/auth/login', {
        method: 'POST',
        headers: { 'X-Client-Device-Id': this.getClientDeviceId() },
        body: JSON.stringify({ username, password })
    });
    this.setToken(data.token);
    return data;
}
```

- [ ] **Step 3: Update CORS and proxy trust so the server can read the custom device header and the real client IP**

In `server.js`:

```js
app.set('trust proxy', 1);

const corsOptions = {
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Device-Id'],
    credentials: true,
    maxAge: 86400
};
```

- [ ] **Step 4: Replace the login limiter key with the shared helper and count only failed logins**

```js
const { getLoginAttemptKey } = require('./lib/login-rate-limit');

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: { error: '登录失败次数过多，请15分钟后再试' },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: getLoginAttemptKey,
    skipSuccessfulRequests: true
});
```

- [ ] **Step 5: Re-run the limiter helper tests after the server wiring**

Run: `node --test tests/login-rate-limit.test.js`  
Expected: PASS

### Task 4: Fix the edit-point modal header layout and keep the close button pinned to the top right

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`
- Modify: `E:/Documents/Code/gis-app/public/admin.html`

- [ ] **Step 1: Keep the existing edit-modal header markup, but add a modal-specific hook if needed**

The existing structure is already sufficient:

```html
<div class="floating-window" id="pointModal" style="display: none;">
  <div class="window-header" id="pointWindowHeader">
    <h2 id="pointModalTitle">添加点位</h2>
    <div class="window-actions">
      <button class="window-close-btn" data-window="pointModal">&times;</button>
    </div>
  </div>
  ...
</div>
```

If a styling hook is needed, prefer using `#pointModal` rather than changing the JS behavior.

- [ ] **Step 2: Give the edit-modal header the same layout baseline as the detail window**

In `public/css/style.css`, add a dedicated block like:

```css
#pointModal .window-header {
  padding: 16px;
  border-bottom: 1px solid var(--border-color);
  display: flex;
  align-items: flex-start;
  gap: 12px;
  cursor: grab;
  user-select: none;
  touch-action: none;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 12px 12px 0 0;
}

#pointModalTitle {
  margin: 0;
  flex: 1 1 auto;
  min-width: 0;
  font-size: 16px;
  line-height: 1.25;
  font-weight: 600;
  color: var(--text-primary);
}
```

- [ ] **Step 3: Pin the close button to the top-right action slot and prevent it from dropping under the title**

```css
#pointModal .window-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: flex-start;
  justify-content: flex-end;
  margin-left: auto;
}

#pointModal .window-close-btn {
  flex: 0 0 auto;
}
```

- [ ] **Step 4: Bump the edited static asset versions to avoid stale cached UI**

Update:

```html
<link rel="stylesheet" href="css/style.css?v=20260403b">
<script src="js/admin.js?v=20260403b"></script>
<script src="js/app.js?v=20260403b"></script>
```

### Task 5: Run the full verification pass

**Files:**
- Verify: `E:/Documents/Code/gis-app/tests/point-export-media.test.js`
- Verify: `E:/Documents/Code/gis-app/tests/login-rate-limit.test.js`
- Verify: `E:/Documents/Code/gis-app/public/js/api.js`
- Verify: `E:/Documents/Code/gis-app/public/js/admin.js`
- Verify: `E:/Documents/Code/gis-app/routes/points.js`
- Verify: `E:/Documents/Code/gis-app/server.js`
- Verify: `E:/Documents/Code/gis-app/public/css/style.css`

- [ ] **Step 1: Run the focused regression tests**

Run: `node --test tests/point-export-media.test.js tests/login-rate-limit.test.js`  
Expected: PASS

- [ ] **Step 2: Run JavaScript syntax checks**

Run:

```powershell
node --check public/js/api.js
node --check public/js/admin.js
node --check routes/points.js
node --check server.js
```

Expected: all commands exit 0

- [ ] **Step 3: Manually verify the three user-facing flows**

Check in the browser:

```text
1. 打开编辑点位窗口，确认“编辑点位”标题在左上，关闭按钮在右上，不会掉到标题下面。
2. 在控制台分别导出全部和导出所选，确认新增 6 列媒体文件名，不足时显示“空”。
3. 用同一终端连续输错登录超过 5 次后，再用另一个 IP/终端尝试同一用户名，确认不会被一起锁死。
```

- [ ] **Step 4: Record any manual verification gaps before closing the task**

If browser verification is not run, explicitly note that only automated tests and syntax checks were completed.
