# Admin Layout And Badge Contrast Design

## Goal

Fix three UI issues without changing the current interaction model:

1. Prevent a long username in the admin header from pushing into or obscuring the logout button.
2. Keep the point-detail `导航` button on a single line while allowing long point titles to display more naturally.
3. Increase contrast for dashboard progress badges and reuse the same higher-contrast badge styling in the point-detail list shown after clicking dashboard counts.

## Current Context

- The admin header uses a simple right-aligned flex row for username, role badge, and logout button.
- The point-detail floating window header places the title and the `导航 / 关闭` actions in the same horizontal row.
- Dashboard cards and dashboard detail tables reuse the same `color-badge` progress styling, so low-contrast combinations affect both places.

## Approved Design

### 1. Admin Header Overflow Handling

- Keep the current header structure and interactions.
- Make the username the only flexible, shrinkable item in the right-side header area.
- Keep the role badge and logout button as non-shrinking items so they remain visible and clickable.
- Show the full username via the native `title` tooltip, while the inline display can truncate with ellipsis when space is limited.

### 2. Point Detail Header Layout

- Keep the title and action buttons in the same header region.
- Allow the title to wrap to multiple lines, up to 3 lines.
- If the title is unusually long, reduce the title font size by one step before truncating.
- Clamp the title to 3 lines so the header stays compact.
- Keep the `导航` button text strictly single-line and prevent it from wrapping.
- Preserve the current navigation dropdown behavior and close button placement.

### 3. Higher-Contrast Progress Badges

- Update progress badges to use a clearer combination of:
  - light tinted background
  - darker, higher-contrast text
  - subtle border
- Apply the same revised progress-badge palette to:
  - dashboard card badges
  - dashboard detail modal rows
  - existing progress-badge usages that already rely on the shared `color-badge` class
- Pay special attention to the lowest-contrast states:
  - `临时处理`: pale yellow background with darker gold text
  - `无法完工`: pale gray background with darker gray text
- Keep the existing status-to-color mapping unchanged; this change is contrast-only, not a semantic remap.

## Implementation Touchpoints

### Files

- `E:/Documents/Code/gis-app/public/css/admin.css`
- `E:/Documents/Code/gis-app/public/js/admin.js`
- `E:/Documents/Code/gis-app/public/css/style.css`
- `E:/Documents/Code/gis-app/public/js/app.js`
- `E:/Documents/Code/gis-app/public/admin.html`
- `E:/Documents/Code/gis-app/public/index.html`

### Planned Changes

- In `admin.css`:
  - add shrink-safe layout rules for `.header-right`
  - add explicit username overflow rules
  - revise `.color-badge.*` contrast values
- In `admin.js`:
  - ensure the displayed username also sets a `title` attribute
- In `style.css`:
  - update `.window-header`, `.window-header h2`, `.window-actions`, and `.window-nav-btn`
  - add title-size variants and 3-line clamping rules
- In `app.js`:
  - add a small title-length-based class assignment when opening detail windows
- In `admin.html` and `index.html`:
  - bump cache-busting query strings for changed assets

## Validation

### Automated

- `node --check public/js/admin.js`
- `node --check public/js/app.js`

### Manual

- Verify a very long username does not overlap the logout button in the admin header.
- Verify a very long point name can occupy up to 3 lines, shrinks when needed, and still leaves the `导航` button on one line.
- Verify dashboard card badges are easier to distinguish.
- Verify clicking dashboard counts opens detail rows with the same improved progress-badge contrast.

## Notes

- This workspace is not currently a git repository, so the spec can be written locally but not committed.
