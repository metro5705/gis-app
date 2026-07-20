# Temporary Urgency And Mobile Filter Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a dedicated forced `temporary` urgency value with its own blue marker asset, and rework the mobile map control bar so progress and urgency filters each live on their own left-aligned row.

**Architecture:** Keep the point-status rules centralized in shared status logic, then mirror those rules in the frontend helpers that already duplicate status behavior. Extend the existing marker asset mapping with a new blue SVG for `temporary`, and limit the mobile layout change to the map control bar markup/CSS so desktop behavior stays untouched.

**Tech Stack:** Node.js, Express, plain HTML/CSS/JavaScript, Node test runner

---

### Task 1: Lock the new forced `temporary` urgency behavior with tests

**Files:**
- Modify: `E:/Documents/Code/gis-app/tests/point-status.test.js`
- Modify: `E:/Documents/Code/gis-app/lib/point-status.js`

- [ ] **Step 1: Write the failing test for the new urgency value and forced behavior**

```js
test('forces temporary progress to the dedicated temporary urgency', () => {
    assert.equal(resolveUrgencyForColor('temporary', 'urgent'), 'temporary');
    assert.equal(resolveUrgencyForColor('temporary', 'minor'), 'temporary');
});

test('exposes temporary as a valid urgency value but not an editable urgency color', () => {
    assert.equal(normalizeUrgencyValue('temporary', 'important'), 'temporary');
    assert.equal(isUrgencyEnabledColor('temporary'), false);
});
```

- [ ] **Step 2: Run the focused test file to verify it fails first**

Run: `node --test tests/point-status.test.js`  
Expected: FAIL because `temporary` urgency is not yet recognized/forced

- [ ] **Step 3: Update the shared point-status module with the minimal implementation**

```js
const VALID_URGENCY = ['urgent', 'important', 'minor', 'none', 'deferred', 'temporary'];
const URGENCY_LABEL_TO_VALUE = {
    紧急: 'urgent',
    重要: 'important',
    次要: 'minor',
    无: 'none',
    已完成: 'none',
    已完工: 'none',
    暂缓: 'deferred',
    临时处理: 'temporary'
};
const URGENCY_ENABLED_COLORS = new Set(['yellow', 'blue']);
const FORCED_URGENCY_BY_COLOR = {
    green: 'none',
    temporary: 'temporary',
    red: 'deferred'
};
```

- [ ] **Step 4: Run the same test file again to verify it passes**

Run: `node --test tests/point-status.test.js`  
Expected: PASS

### Task 2: Carry the forced `temporary` urgency through frontend and backend behavior

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/js/app.js`
- Modify: `E:/Documents/Code/gis-app/public/js/admin.js`
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/routes/points.js`

- [ ] **Step 1: Update frontend urgency labels and forced-urgency helpers in `public/js/app.js`**

```js
const urgencyLabels = {
    urgent: '紧急',
    important: '重要',
    minor: '次要',
    none: '已完工',
    deferred: '暂缓',
    temporary: '临时处理'
};
const URGENCY_ENABLED_COLORS = new Set(['blue', 'yellow']);
const FORCED_URGENCY_BY_COLOR = {
    green: 'none',
    temporary: 'temporary',
    red: 'deferred'
};
```

- [ ] **Step 2: Keep the map urgency filters limited to the 3 user-selectable urgency buttons**

```js
const currentUrgencyFilters = new Set();
// Keep UI buttons and filters as: urgent / important / minor only
```

- [ ] **Step 3: Add a hidden `temporary` option to the add/edit point urgency select so the forced value can still be represented**

```html
<option value="temporary" hidden>临时处理</option>
```

- [ ] **Step 4: Update the point-form urgency locking logic so `temporary` behaves like the other forced statuses**

```js
if (forcedUrgency) {
    urgencySelect.value = forcedUrgency;
    urgencySelect.disabled = true;
    urgencyGroup.classList.add('urgency-disabled');
}
```

- [ ] **Step 5: Mirror the shared status rules in `public/js/admin.js`**

```js
const urgencyLabels = {
    urgent: '紧急',
    important: '重要',
    minor: '次要',
    none: '已完工',
    deferred: '暂缓',
    temporary: '临时处理'
};
const URGENCY_ENABLED_COLORS = new Set(['blue', 'yellow']);
const FORCED_URGENCY_BY_COLOR = {
    green: 'none',
    temporary: 'temporary',
    red: 'deferred'
};
```

- [ ] **Step 6: Keep the admin dashboard urgency summary and map urgency filters free of `temporary`**

```js
const urgencyOrder = ['urgent', 'important', 'minor', 'deferred'];
```

- [ ] **Step 7: Verify backend create/update/import paths still resolve urgency through the shared helper**

Check `routes/points.js` for the existing pattern:

```js
const urgencyValue = resolveUrgencyForColor(normalizedColor, urgencyInput);
updates.urgency = resolveUrgencyForColor(nextColor, urgencyInput);
```

Expected: no custom route branching is needed once `lib/point-status.js` is updated.

### Task 3: Add a dedicated blue marker asset for temporary points

**Files:**
- Create: `E:/Documents/Code/gis-app/public/assets/markers/pin_blue.svg`
- Modify: `E:/Documents/Code/gis-app/lib/marker-assets.js`
- Modify: `E:/Documents/Code/gis-app/public/js/app.js`

- [ ] **Step 1: Create the new blue SVG marker in the existing pin family**

Create `public/assets/markers/pin_blue.svg` by matching the current asset structure and changing only the primary pin color to blue.

- [ ] **Step 2: Extend the shared marker asset mapping**

```js
const MARKER_ASSET_BY_URGENCY = {
    urgent: '/assets/markers/pin_red.svg',
    important: '/assets/markers/pin_orange.svg',
    minor: '/assets/markers/pin_yellow.svg',
    temporary: '/assets/markers/pin_blue.svg',
    none: '/assets/markers/pin_green.svg',
    deferred: '/assets/markers/pin_gray.svg'
};
```

- [ ] **Step 3: Mirror the same mapping in `public/js/app.js` so browser rendering stays aligned with the shared module**

```js
const MARKER_ASSET_BY_URGENCY = {
    urgent: '/assets/markers/pin_red.svg',
    important: '/assets/markers/pin_orange.svg',
    minor: '/assets/markers/pin_yellow.svg',
    temporary: '/assets/markers/pin_blue.svg',
    none: '/assets/markers/pin_green.svg',
    deferred: '/assets/markers/pin_gray.svg'
};
```

- [ ] **Step 4: Run the existing marker/status tests together**

Run: `node --test tests/marker-assets.test.js tests/point-status.test.js`  
Expected: PASS

### Task 4: Rework the mobile filter rows without changing desktop layout

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`

- [ ] **Step 1: Replace the current mobile helper-label structure with dedicated filter-row wrappers**

```html
<div class="mobile-filter-row mobile-progress-row">
  <span class="mobile-filter-row-label">进度筛选</span>
  <div class="color-filters">...</div>
</div>
<div class="mobile-filter-row mobile-urgency-row">
  <span class="mobile-filter-row-label">紧急程度</span>
  <div class="urgency-filters">...</div>
</div>
```

- [ ] **Step 2: Remove the mobile divider between progress and urgency sections**

```css
.divider.mobile-divider {
  display: none;
}
```

- [ ] **Step 3: In the mobile media query, make the progress row the second line and the urgency row the third line**

```css
@media (max-width: 768px) {
  .mobile-filter-row {
    display: flex;
    align-items: flex-start;
    justify-content: flex-start;
    gap: 10px;
    width: 100%;
  }

  .mobile-progress-row {
    order: 4;
  }

  .mobile-urgency-row {
    order: 5;
  }

  .mobile-filter-row-label {
    flex: 0 0 auto;
    font-size: 12px;
    color: var(--text-secondary);
    line-height: 40px;
  }

  .mobile-progress-row .color-filters,
  .mobile-urgency-row .urgency-filters {
    flex: 1 1 auto;
    min-width: 0;
    justify-content: flex-start;
  }
}
```

- [ ] **Step 4: Keep desktop behavior untouched by hiding the new row wrappers outside the mobile breakpoint**

```css
.mobile-filter-row {
  display: none;
}
```

### Task 5: Bump assets and run final verification

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/public/admin.html`

- [ ] **Step 1: Bump the changed asset versions**

```html
<link rel="stylesheet" href="css/style.css?v=20260403a">
<script src="js/app.js?v=20260403a"></script>
<script src="js/admin.js?v=20260403a"></script>
```

- [ ] **Step 2: Run the final automated verification commands**

Run: `node --test tests/marker-assets.test.js tests/point-status.test.js`  
Expected: PASS

Run: `node --check public/js/app.js`  
Expected: no output

Run: `node --check public/js/admin.js`  
Expected: no output

Run: `node --check routes/points.js`  
Expected: no output

Run: `node --check lib/point-status.js`  
Expected: no output

Run: `node --check lib/marker-assets.js`  
Expected: no output

- [ ] **Step 3: Record the manual verification checklist**

```text
1. Set a point to 临时处理 and confirm the urgency selector locks to 临时处理.
2. Confirm 临时处理 does not appear in the map urgency filter buttons.
3. Confirm 临时处理 does not appear in the admin dashboard urgency summary.
4. Confirm temporary points render with the new blue SVG marker.
5. On mobile width, confirm progress filters are on row 2, urgency filters are on row 3, both left aligned, with no divider between them.
```
