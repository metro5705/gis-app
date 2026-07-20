# Mobile Filter Labels And Advanced Delete Limits Design

**Date:** 2026-04-02

## Goal

Add mobile-only helper labels beside the map filter groups and enforce stricter delete limits for advanced users across both single-point delete and batch delete operations.

## Scope

This design covers:

- showing mobile-only two-line helper labels for the progress filter and urgency filter groups
- keeping the helper label height within the button height
- preserving current map filter interactions
- enforcing delete limits for advanced users on both single delete and batch delete routes
- exempting admin users from the delete limits

This design does not change:

- desktop filter layout
- point status rules
- existing admin permissions
- normal-user capabilities

## Approved UX Rules

### Mobile Filter Helper Labels

On mobile only:

- add a two-line helper label to the left of the progress filter buttons
- add a two-line helper label to the left of the urgency filter buttons

Text content:

- progress group: `进度 / 筛选`
- urgency group: `紧急 / 程度`

Layout constraints:

- helper labels are small text, not buttons
- helper labels must not exceed the corresponding button height
- helper labels should sit immediately to the left of the first button in their group
- desktop layout remains unchanged

The current button interaction stays the same:

- progress filter remains multi-select
- urgency filter remains multi-select

### Advanced User Delete Limits

Delete limits apply only to users with role `advanced`.

Admin users are fully exempt.

The rules apply to both:

- single point deletion
- batch point deletion

Rules:

- one delete operation may delete at most 2 points
- the interval between two delete operations must be greater than 1 minute
- in any rolling 1-hour window, an advanced user may delete at most 10 points total

Interpretation:

- a single delete request counts as one delete operation and deletes 1 point
- a batch delete request counts as one delete operation and may delete 1 or 2 points only
- the 1-hour cap is counted by deleted point count, not by request count

## Backend Design

The delete limit enforcement should live in the point routes layer and be shared by:

- `DELETE /api/points/:id`
- `DELETE /api/points/batch`

Implementation approach:

- create a shared helper in `routes/points.js`
- skip the checks immediately for admin users
- for advanced users, inspect recent delete logs to enforce both timing and hourly quota

Log sources used for enforcement:

- `point_delete`
- `point_batch_delete`

The helper should:

1. reject any operation deleting more than 2 points
2. reject if the user's last delete operation was within the last 60 seconds
3. reject if deleted points in the last rolling hour plus the current request would exceed 10

The helper should return clear Chinese error messages for each failure mode so the front end can surface them directly.

## Front-End Design

### Mobile Filter Labels

The map page filter markup in `public/index.html` should add lightweight helper text elements beside each filter group. These labels should be hidden on desktop and shown only in the mobile media query.

### Delete Feedback

The admin front end in `public/js/admin.js` should keep its current delete flow and rely on server responses for final enforcement.

Optional friendly front-end behavior:

- if an advanced user selects more than 2 points for batch delete, show a direct warning before sending the request

This is a convenience only. The server remains the authority.

## Files Expected To Change

Primary changes:

- `public/index.html`
- `public/css/style.css`
- `public/js/admin.js`
- `routes/points.js`

Optional test/support changes:

- `tests/...`

## Verification Plan

Implementation will be considered correct when:

- mobile view shows `进度/筛选` to the left of the progress filter group
- mobile view shows `紧急/程度` to the left of the urgency filter group
- helper labels do not exceed button height
- advanced users cannot delete more than 2 points in one operation
- advanced users cannot perform two delete operations within 1 minute
- advanced users cannot delete more than 10 points in a rolling hour
- admin users remain unaffected
- updated scripts pass syntax checks

## Constraints And Notes

- this repository is not currently a git repository, so the spec cannot be committed here
- the current delete logs must contain enough information to compute deleted point count; batch delete logs already store `deleted_count`, and single delete logs should count as 1
- enforcement must happen server-side so alternate clients cannot bypass the restriction
