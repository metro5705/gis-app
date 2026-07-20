# Marker Label And Progress Filter Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace filled point labels with white outlined text and convert the map progress filter into same-size text buttons while preserving the existing multi-select behavior.

**Architecture:** Keep the current filter state and click handling in JavaScript, but change the progress filter markup from color dots to text wrappers and simplify the marker label markup so styling is driven entirely by CSS. Use CSS to enforce equal button sizing, two-line layout for four-character labels, and outlined label rendering without background fill.

**Tech Stack:** HTML, CSS, plain browser JavaScript, Node.js syntax checks

---

### Task 1: Update progress filter markup to text buttons

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`

- [ ] **Step 1: Replace the color-dot children with text wrappers for all five progress buttons**
- [ ] **Step 2: Use explicit two-line markup for `临时处理` and `无法完工`**
- [ ] **Step 3: Keep existing `data-color` values and active classes unchanged so the current JS toggle behavior still works**

### Task 2: Restyle progress filters and point labels

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`

- [ ] **Step 1: Change `.color-filter` from a circular icon button into a same-size rounded rectangle text button**
- [ ] **Step 2: Add a `.color-filter-text` wrapper with consistent font size, line height, and centered layout**
- [ ] **Step 3: Remove old color-dot-only styling dependencies from the progress filter section**
- [ ] **Step 4: Change `.marker-label` to white text with black outline via layered `text-shadow`, with no background, border radius, or pill padding**
- [ ] **Step 5: Preserve label positioning under the marker icon and adjust spacing if needed after removing the badge background**

### Task 3: Simplify marker label markup inputs

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/js/app.js`

- [ ] **Step 1: Remove unused label background/text color variable generation from the marker renderer**
- [ ] **Step 2: Keep the label node itself so marker naming still renders below the icon**
- [ ] **Step 3: Leave the existing progress filter click logic unchanged**

### Task 4: Refresh cache-busting and verify

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`

- [ ] **Step 1: Bump `style.css` and `app.js` cache-busting query strings**
- [ ] **Step 2: Run `node --check public/js/app.js`**
- [ ] **Step 3: Report that browser-side visual alignment of the new text buttons still needs manual verification**
