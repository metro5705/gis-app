# Mobile Filter Labels And Advanced Delete Limits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add mobile-only helper labels beside the map filter groups and enforce advanced-user delete limits for both single and batch point deletion while keeping admins exempt.

**Architecture:** Extract advanced-user delete-limit checks into a small shared helper module that operates on recent delete logs and requested delete count, then call it from both point delete routes. Keep the mobile filter label change entirely in the map page markup and CSS so the existing multi-select filter logic remains untouched.

**Tech Stack:** Node.js, Node test runner, Express routes, plain HTML/CSS/JavaScript

---

### Task 1: Lock advanced delete rules with tests

**Files:**
- Create: `E:/Documents/Code/gis-app/lib/advanced-delete-limits.js`
- Create: `E:/Documents/Code/gis-app/tests/advanced-delete-limits.test.js`

- [ ] **Step 1: Write the failing test**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
    ADVANCED_DELETE_LIMITS,
    getDeletedPointCountFromLog,
    validateAdvancedDeleteOperation
} = require('../lib/advanced-delete-limits');

test('allows admins and blocks advanced users that violate any delete rule', () => {
    const now = new Date('2026-04-02T12:00:00Z');
    assert.deepEqual(ADVANCED_DELETE_LIMITS, {
        maxPerOperation: 2,
        minIntervalMs: 60 * 1000,
        maxPerHour: 10,
        rollingWindowMs: 60 * 60 * 1000
    });
    assert.equal(getDeletedPointCountFromLog({ type: 'point_delete', details: {} }), 1);
    assert.equal(getDeletedPointCountFromLog({ type: 'point_batch_delete', details: { deleted_count: 2 } }), 2);

    assert.deepEqual(
        validateAdvancedDeleteOperation({
            role: 'admin',
            requestedDeleteCount: 99,
            recentLogs: [{ type: 'point_batch_delete', created_at: now, details: { deleted_count: 8 } }],
            now
        }),
        { allowed: true }
    );

    assert.equal(
        validateAdvancedDeleteOperation({ role: 'advanced', requestedDeleteCount: 3, recentLogs: [], now }).error,
        '高级用户单次最多删除2个点位'
    );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/advanced-delete-limits.test.js`
Expected: FAIL because `lib/advanced-delete-limits.js` does not exist yet

- [ ] **Step 3: Write minimal implementation**

Create the shared constants and helper functions in `lib/advanced-delete-limits.js`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/advanced-delete-limits.test.js`
Expected: PASS

### Task 2: Enforce advanced delete limits in point routes

**Files:**
- Modify: `E:/Documents/Code/gis-app/routes/points.js`

- [ ] **Step 1: Load the new helper module in `routes/points.js`**
- [ ] **Step 2: Before batch deletion, validate the requested delete count against advanced-user limits**
- [ ] **Step 3: Before single deletion, validate a delete count of 1 against the same helper**
- [ ] **Step 4: Query recent delete logs using `point_delete` and `point_batch_delete` for the current user**
- [ ] **Step 5: Return clear 400-level Chinese error messages from the helper when limits are exceeded**

### Task 3: Add mobile-only helper labels for filter groups

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`

- [ ] **Step 1: Add mobile-only helper label elements before the progress filter group and urgency filter group**
- [ ] **Step 2: Render the labels as two-line text: `进度/筛选` and `紧急/程度`**
- [ ] **Step 3: Style the helper labels to appear only on mobile, stay shorter than the button height, and sit to the left of the first button**
- [ ] **Step 4: Keep existing filter button click logic and layout behavior intact on desktop**

### Task 4: Add friendly front-end batch-delete warning and verify

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/js/admin.js`
- Modify: `E:/Documents/Code/gis-app/public/index.html`

- [ ] **Step 1: In `handleBatchDelete`, warn advanced users immediately if they select more than 2 points**
- [ ] **Step 2: Bump cache-busting query strings for changed front-end assets**
- [ ] **Step 3: Run `node --test tests/advanced-delete-limits.test.js tests/marker-assets.test.js tests/point-status.test.js`**
- [ ] **Step 4: Run `node --check routes/points.js`**
- [ ] **Step 5: Run `node --check public/js/admin.js`**
- [ ] **Step 6: Report that mobile layout and real delete timing still need manual browser verification**
