# Admin Layout And Badge Contrast Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix admin-header overflow, keep long point-detail titles readable without wrapping the `导航` button, and improve dashboard progress-badge contrast across both cards and detail modals.

**Architecture:** Keep the current HTML structure and interactions intact, and solve the issues through focused CSS layout changes plus two small JavaScript touchpoints: one to preserve the full username as a tooltip and one to assign a size class for long detail titles. Reuse the shared `color-badge` progress badge classes so the dashboard cards and dashboard detail modal stay visually consistent.

**Tech Stack:** Plain HTML, CSS, browser JavaScript, Node.js syntax checks

---

### Task 1: Make the admin header resilient to long usernames

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/css/admin.css`
- Modify: `E:/Documents/Code/gis-app/public/js/admin.js`

- [ ] **Step 1: Update the username render logic to preserve the full value as a tooltip**

```js
const usernameEl = document.getElementById('username');
if (usernameEl) {
    usernameEl.textContent = currentUser.username;
    usernameEl.title = currentUser.username;
}
```

- [ ] **Step 2: Add shrink-safe header layout rules in `public/css/admin.css`**

```css
.header-right {
    display: flex;
    align-items: center;
    gap: 15px;
    min-width: 0;
    flex: 0 1 auto;
}

.header-right .username {
    min-width: 0;
    max-width: min(32vw, 280px);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1 1 auto;
}

.header-right .user-role,
.header-right .logout-btn {
    flex: 0 0 auto;
}
```

- [ ] **Step 3: Run syntax check to confirm the JS edit is valid**

Run: `node --check public/js/admin.js`  
Expected: no output

### Task 2: Keep the detail title readable while the navigation button stays single-line

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/css/style.css`
- Modify: `E:/Documents/Code/gis-app/public/js/app.js`

- [ ] **Step 1: Add a small helper to choose the detail-title size class**

```js
function getDetailTitleSizeClass(title) {
    const text = String(title || '').trim();
    if (text.length >= 36) return 'detail-name detail-name-compact';
    return 'detail-name';
}
```

- [ ] **Step 2: Apply the class when opening the point-detail window**

```js
const detailNameEl = windowEl.querySelector('.detail-name');
if (detailNameEl) {
    detailNameEl.textContent = point.name;
    detailNameEl.className = getDetailTitleSizeClass(point.name);
    detailNameEl.title = point.name;
}
```

- [ ] **Step 3: Replace the current one-line header text rules with a 3-line clamped title and non-wrapping nav button**

```css
.window-header {
    align-items: flex-start;
    gap: 12px;
}

.window-header h2 {
    margin: 0;
    flex: 1 1 auto;
    min-width: 0;
    font-size: 16px;
    line-height: 1.25;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
    word-break: break-word;
}

.detail-name-compact {
    font-size: 14px;
    line-height: 1.2;
}

.window-actions {
    flex: 0 0 auto;
    align-items: flex-start;
}

.window-nav-btn {
    white-space: nowrap;
    flex-wrap: nowrap;
}
```

- [ ] **Step 4: Run syntax check to confirm the JS edit is valid**

Run: `node --check public/js/app.js`  
Expected: no output

### Task 3: Raise contrast for shared progress badges

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/css/admin.css`

- [ ] **Step 1: Update the shared progress badge palette so dashboard cards and detail modal rows both get higher contrast**

```css
.color-badge {
    display: inline-block;
    padding: 4px 10px;
    border-radius: 12px;
    font-size: 12px;
    font-weight: 600;
    border: 1px solid transparent;
}

.color-badge.green {
    background: #dcfce7;
    border-color: #86efac;
    color: #166534;
}

.color-badge.yellow {
    background: #fef3c7;
    border-color: #fcd34d;
    color: #92400e;
}

.color-badge.blue {
    background: #ffedd5;
    border-color: #fdba74;
    color: #c2410c;
}

.color-badge.temporary {
    background: #fef9c3;
    border-color: #fde047;
    color: #a16207;
}

.color-badge.red {
    background: #e5e7eb;
    border-color: #cbd5e1;
    color: #374151;
}
```

- [ ] **Step 2: Verify the shared badge class is already used by both dashboard cards and dashboard detail rows**

Check references:

```js
<span class="${escapeHtml(badgeClass)}">${escapeHtml(badgeText)}</span>
<td><span class="color-badge ${escapeHtml(point.color)}">${escapeHtml(colorLabel)}</span></td>
```

Expected: no new render helper is needed; the CSS change should update both locations together.

### Task 4: Bump assets and run final verification

**Files:**
- Modify: `E:/Documents/Code/gis-app/public/index.html`
- Modify: `E:/Documents/Code/gis-app/public/admin.html`

- [ ] **Step 1: Bump cache-busting query strings for changed front-end assets**

```html
<link rel="stylesheet" href="css/style.css?v=20260402g">
<script src="js/app.js?v=20260402h"></script>
<link rel="stylesheet" href="css/admin.css?v=20260402b">
<script src="js/admin.js?v=20260402d"></script>
```

- [ ] **Step 2: Run both JS syntax checks**

Run: `node --check public/js/admin.js`  
Expected: no output

Run: `node --check public/js/app.js`  
Expected: no output

- [ ] **Step 3: Record manual verification items**

Manual checks:

```text
1. Log in with a deliberately long username and confirm the username truncates while the role badge and logout button remain fully visible.
2. Open a point with a long name and confirm the title can use up to 3 lines, the font shrinks for very long names, and the 导航 button stays on one line.
3. Open the dashboard and confirm the progress badges are easier to distinguish in both the cards and the click-through detail modal.
```
