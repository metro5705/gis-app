# Point Status Visuals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align point status visuals and preview interactions with the updated business rules for urgency-colored icons, progress-colored labels, the new `临时处理` status, and draggable media previews.

**Architecture:** Keep the existing status keys and shared status helper as the source of truth for ordering and urgency rules, then update the map UI, admin UI, and API validation to use the same five-status set. Extend the existing media preview zoom state to manage pan offsets so drag and zoom work together instead of competing.

**Tech Stack:** Node.js, Express, plain browser JavaScript, HTML, CSS, Node test runner

---

### Task 1: Lock shared status metadata with tests

**Files:**
- Modify: `E:/Documents/Code/gis-app/tests/point-status.test.js`
- Modify: `E:/Documents/Code/gis-app/lib/point-status.js`

- [ ] **Step 1: Write the failing test**

```js
test('exposes the five progress statuses in dashboard order with visual tokens', () => {
    assert.deepEqual(STATUS_ORDER, ['green', 'yellow', 'blue', 'temporary', 'red']);
    assert.deepEqual(STATUS_COLOR_TOKENS, {
        green: 'var(--point-green)',
        yellow: 'var(--point-yellow)',
        blue: 'var(--point-blue)',
        temporary: 'var(--point-temporary)',
        red: 'var(--point-red)'
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/point-status.test.js`
Expected: FAIL because `STATUS_COLOR_TOKENS` does not exist yet

- [ ] **Step 3: Write minimal implementation**

```js
const STATUS_COLOR_TOKENS = {
    green: 'var(--point-green)',
    yellow: 'var(--point-yellow)',
    blue: 'var(--point-blue)',
    temporary: 'var(--point-temporary)',
    red: 'var(--point-red)'
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/point-status.test.js`
Expected: PASS

### Task 2: Update status usage across map, admin, and API

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/js/app.js`
- Modify: `E:/Documents/Code/gis-app/public/js/admin.js`
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/public/admin.html`
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`
- Modify: `E:/Documents/Code/gis-app/public/css/admin.css`
- Modify: `E:/Documents/Code/gis-app/routes/points.js`

- [ ] **Step 1: Expand status constants and validation to include `temporary`**
- [ ] **Step 2: Reorder filters and selects to `已完工 / 待割接 / 待施工 / 临时处理 / 无法完工`**
- [ ] **Step 3: Change progress palette to green / brown / orange / yellow / gray**
- [ ] **Step 4: Render marker icon with urgency color only and remove the inner circle**
- [ ] **Step 5: Render marker label background from progress color instead of urgency color**
- [ ] **Step 6: Keep completed points hidden by default while including the new temporary status in default filters**

### Task 3: Add drag-to-pan for preview media

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/js/app.js`
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`

- [ ] **Step 1: Extend media viewer state with translate and drag fields**
- [ ] **Step 2: Apply translate + scale in one transform pipeline**
- [ ] **Step 3: Add mouse drag and touch drag while zoomed**
- [ ] **Step 4: Reset pan state when preview closes or media changes**

### Task 4: Refresh assets and verify

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/public/admin.html`

- [ ] **Step 1: Bump cache-busting query strings for changed assets**
- [ ] **Step 2: Run `node --test tests/point-status.test.js`**
- [ ] **Step 3: Run `node --check public/js/app.js`**
- [ ] **Step 4: Run `node --check public/js/admin.js`**
- [ ] **Step 5: Run `node --check routes/points.js`**
