# Marker SVG Anchor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the generated map pin with static SVG marker assets, add matching green/gray pins, and anchor each marker image by the black stick tip while keeping point labels below the icon.

**Architecture:** Introduce a small shared marker metadata module for urgency-to-asset mapping, icon size, and anchor ratios, then use that metadata from tests and mirror the same values in the front-end map renderer. Copy the provided SVGs into public assets, add green/gray variants with the same geometry, and change the marker HTML from inline SVG shapes to image-based pins plus the existing label badge.

**Tech Stack:** Node.js, Node test runner, plain browser JavaScript, Express static assets, CSS, SVG

---

### Task 1: Lock marker asset metadata with tests

**Files:**
- Create: `E:/Documents/Code/gis-app/lib/marker-assets.js`
- Create: `E:/Documents/Code/gis-app/tests/marker-assets.test.js`

- [ ] **Step 1: Write the failing test**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
    MARKER_ICON_SIZE,
    MARKER_ANCHOR_RATIO,
    MARKER_ASSET_BY_URGENCY,
    getMarkerAssetForUrgency
} = require('../lib/marker-assets');

test('maps resolved urgency values to the correct SVG files and anchor config', () => {
    assert.deepEqual(MARKER_ICON_SIZE, { width: 34, height: 41 });
    assert.deepEqual(MARKER_ANCHOR_RATIO, { x: 0.5, y: 218 / 240 });
    assert.deepEqual(MARKER_ASSET_BY_URGENCY, {
        urgent: '/assets/markers/pin_red.svg',
        important: '/assets/markers/pin_orange.svg',
        minor: '/assets/markers/pin_yellow.svg',
        none: '/assets/markers/pin_green.svg',
        deferred: '/assets/markers/pin_gray.svg'
    });
    assert.equal(getMarkerAssetForUrgency('important'), '/assets/markers/pin_orange.svg');
    assert.equal(getMarkerAssetForUrgency('unknown'), '/assets/markers/pin_orange.svg');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/marker-assets.test.js`
Expected: FAIL because `lib/marker-assets.js` does not exist yet

- [ ] **Step 3: Write minimal implementation**

```js
const MARKER_ICON_SIZE = { width: 34, height: 41 };
const MARKER_ANCHOR_RATIO = { x: 0.5, y: 218 / 240 };
const MARKER_ASSET_BY_URGENCY = {
    urgent: '/assets/markers/pin_red.svg',
    important: '/assets/markers/pin_orange.svg',
    minor: '/assets/markers/pin_yellow.svg',
    none: '/assets/markers/pin_green.svg',
    deferred: '/assets/markers/pin_gray.svg'
};

function getMarkerAssetForUrgency(urgency) {
    return MARKER_ASSET_BY_URGENCY[urgency] || MARKER_ASSET_BY_URGENCY.important;
}

module.exports = {
    MARKER_ICON_SIZE,
    MARKER_ANCHOR_RATIO,
    MARKER_ASSET_BY_URGENCY,
    getMarkerAssetForUrgency
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/marker-assets.test.js`
Expected: PASS

### Task 2: Add the five SVG marker assets

**Files:**
- Create: `E:/Documents/Code/gis-app/public/assets/markers/pin_red.svg`
- Create: `E:/Documents/Code/gis-app/public/assets/markers/pin_orange.svg`
- Create: `E:/Documents/Code/gis-app/public/assets/markers/pin_yellow.svg`
- Create: `E:/Documents/Code/gis-app/public/assets/markers/pin_green.svg`
- Create: `E:/Documents/Code/gis-app/public/assets/markers/pin_gray.svg`

- [ ] **Step 1: Copy the user-provided red/orange/yellow SVG files into `public/assets/markers/` unchanged**
- [ ] **Step 2: Create `pin_green.svg` with the same geometry and a green main circle**
- [ ] **Step 3: Create `pin_gray.svg` with the same geometry and a gray main circle**
- [ ] **Step 4: Confirm every asset still uses `viewBox="0 0 200 240"` and the stick rect stays at `x="93" y="118" width="14" height="100"`**

### Task 3: Switch the map renderer to image-based marker pins

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/js/app.js`
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`

- [ ] **Step 1: Write the failing test coverage first by extending `tests/marker-assets.test.js` with an offset calculation assertion**

```js
test('calculates icon offset from rendered size and anchor ratios', () => {
    const { getMarkerOffset } = require('../lib/marker-assets');
    assert.deepEqual(getMarkerOffset(), { x: -17, y: -37 });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/marker-assets.test.js`
Expected: FAIL because `getMarkerOffset` does not exist yet

- [ ] **Step 3: Implement the shared offset helper and update `lib/marker-assets.js`**

```js
function getMarkerOffset(size = MARKER_ICON_SIZE, anchor = MARKER_ANCHOR_RATIO) {
    return {
        x: -Math.round(size.width * anchor.x),
        y: -Math.round(size.height * anchor.y)
    };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --test tests/marker-assets.test.js`
Expected: PASS

- [ ] **Step 5: Update `public/js/app.js` to replace the inline SVG marker body with `<img class="marker-icon-image">`, select the SVG asset from resolved urgency, and compute `new AMap.Pixel(offset.x, offset.y)` from the approved size and anchor ratios**
- [ ] **Step 6: Keep the point name label below the image and continue deriving its background color from progress status**
- [ ] **Step 7: Add a front-end asset fallback so unknown urgency or load failures still use the orange pin instead of disappearing**
- [ ] **Step 8: Remove obsolete inline marker body CSS and add image sizing styles in `public/css/style.css`**

### Task 4: Refresh cache-busting and verify

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`

- [ ] **Step 1: Bump the `style.css` and `app.js` cache-busting query strings in `public/index.html`**
- [ ] **Step 2: Run `node --test tests/marker-assets.test.js tests/point-status.test.js`**
- [ ] **Step 3: Run `node --check public/js/app.js`**
- [ ] **Step 4: Run `node --check lib/marker-assets.js`**
- [ ] **Step 5: Report that browser-side visual alignment still needs manual map verification**
