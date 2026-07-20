# Temporary Urgency And Mobile Filter Layout Design

## Goal

Implement three coordinated behavior changes:

1. Treat `临时处理` as a dedicated, forced urgency value instead of letting it reuse `紧急 / 重要 / 次要`.
2. Add a dedicated blue marker SVG for `临时处理` points.
3. Rework the mobile map control bar so progress and urgency filters each occupy their own left-aligned row, without the current misplaced vertical labels or divider.

## Current Context

- The shared status logic currently allows `temporary` progress to use the normal editable urgency set.
- Marker assets currently exist for:
  - `urgent -> pin_red.svg`
  - `important -> pin_orange.svg`
  - `minor -> pin_yellow.svg`
  - `none -> pin_green.svg`
  - `deferred -> pin_gray.svg`
- The mobile control bar currently uses helper labels placed beside filter groups, and still keeps a divider between progress and urgency filters.

## Approved Design

### 1. Dedicated `temporary` Urgency Value

- Add `temporary` as a real internal urgency value across shared status logic.
- When point progress is `临时处理`:
  - urgency is forced to `temporary`
  - the urgency selector is locked just like `已完工 / 无法完工`
- `temporary` is used for:
  - stored point data
  - backend API normalization and responses
  - detail display
  - export / admin display where urgency is resolved from point state
- `temporary` must **not** appear in:
  - map urgency filter controls
  - admin dashboard urgency summary

### 2. Dedicated Blue Marker Asset

- Add a new blue SVG marker file in the existing marker asset family.
- `临时处理` points should map to the blue marker asset instead of sharing another urgency icon.
- Existing marker mappings remain unchanged for the other forced or editable urgency values.

### 3. Mobile Control Bar Layout

- Keep the login button and top-page controls where they already are; do not move them into the control bar.
- On mobile only, the map control bar should become a clear multi-row layout:
  - row 1: existing control-bar action buttons
  - row 2: `进度筛选` label + 5 progress buttons, left aligned
  - row 3: `紧急程度` label + 3 urgency buttons, left aligned
- Remove the current vertical helper-label placement that causes the labels to appear in the wrong position.
- Remove the divider between progress and urgency filters on mobile.
- Keep desktop layout unchanged.

## Implementation Touchpoints

### Files

- `E:/Documents/Code/gis-app/lib/point-status.js`
- `E:/Documents/Code/gis-app/lib/marker-assets.js`
- `E:/Documents/Code/gis-app/public/assets/markers/`
- `E:/Documents/Code/gis-app/public/js/app.js`
- `E:/Documents/Code/gis-app/public/js/admin.js`
- `E:/Documents/Code/gis-app/routes/points.js`
- `E:/Documents/Code/gis-app/public/index.html`
- `E:/Documents/Code/gis-app/public/css/style.css`

### Planned Changes

- In `lib/point-status.js`:
  - add `temporary` to valid urgency values and label mappings
  - force `temporary` urgency when progress color is `temporary`
  - remove `temporary` from the editable urgency-enabled set
- In `public/js/app.js` and `public/js/admin.js`:
  - mirror the shared forced-urgency behavior and labels
  - keep urgency filter UI limited to `urgent / important / minor`
- In `routes/points.js`:
  - continue resolving urgency through shared status logic so create/update/import all obey the forced `temporary` value
- In `lib/marker-assets.js` and `public/js/app.js`:
  - add blue marker asset mapping for `temporary`
- In `public/assets/markers/`:
  - add the new blue SVG asset
- In `public/index.html` and `public/css/style.css`:
  - restructure mobile filter rows
  - remove the mobile divider
  - make progress and urgency sections render as separate left-aligned rows on mobile

## Validation

### Automated

- Add or update a status-logic test to prove:
  - `temporary` progress forces `temporary` urgency
  - `temporary` is not treated as a normal editable urgency option
- Run:
  - `node --test ...`
  - `node --check public/js/app.js`
  - `node --check public/js/admin.js`
  - `node --check routes/points.js`
  - `node --check lib/point-status.js`
  - `node --check lib/marker-assets.js`

### Manual

- Create or edit a point to `临时处理` and confirm urgency locks to `临时处理`.
- Confirm `临时处理` does not appear in map urgency filters.
- Confirm `临时处理` does not appear in dashboard urgency summary.
- Confirm temporary points render with the new blue SVG marker.
- Confirm mobile control bar shows:
  - progress filter row on its own line
  - urgency filter row on its own line
  - both left aligned
  - no divider between them

## Notes

- This workspace is not currently a git repository, so the spec can be written locally but not committed.
