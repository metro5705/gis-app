# Marker SVG Anchor Design

**Date:** 2026-04-02

## Goal

Replace the current generated point marker icon with a fixed SVG asset set so the map uses the user-provided pin style, keeps marker labels as HTML badges, and anchors the black stick tip to the actual point coordinates on the map.

## Scope

This design covers:

- replacing the current inline SVG marker body with static SVG assets
- adding matching green and gray marker assets in the same style as the provided red, orange, and yellow assets
- mapping marker icon assets from resolved urgency values
- keeping point name label background color mapped from progress status
- making the marker anchor use the bottom-most visible pixel of the black stick rather than marker center
- keeping the marker display size visually appropriate on the map

This design does not change:

- point progress rules
- urgency resolution rules
- dashboard or admin table visuals
- point detail windows and media preview behavior

## Current State

The current map marker is rendered from HTML in [app.js](/E:/Documents/Code/gis-app/public/js/app.js) using an inline SVG path and a label badge. The marker body color is derived from urgency, and the point name badge is rendered in the same HTML block. Marker positioning currently relies on a fixed pixel offset tuned for the old icon geometry.

## Approved UX Rules

### Icon Asset Mapping

Resolved urgency values map to marker assets as follows:

- `urgent` -> `pin_red.svg`
- `important` -> `pin_orange.svg`
- `minor` -> `pin_yellow.svg`
- `none` -> `pin_green.svg`
- `deferred` -> `pin_gray.svg`

This means completed points and unable-to-complete points still use the same unified pin style, even though their urgency is fixed by progress rules.

### Label Color Mapping

The point name label remains below the icon and continues to use progress color, not urgency color.

Progress label colors remain:

- `green` (`已完工`) -> green
- `yellow` (`待割接`) -> brown
- `blue` (`待施工`) -> orange
- `temporary` (`临时处理`) -> yellow
- `red` (`无法完工`) -> gray

### Anchor Rule

The provided SVGs use a `200 x 240` viewBox. The bottom-most non-transparent pixel of the black stick is treated as the map anchor:

- anchor x = `100`
- anchor y = `218`

Normalized anchor ratios:

- `anchorX = 100 / 200 = 0.5`
- `anchorY = 218 / 240 ≈ 0.9083`

The marker offset must be computed from the rendered display size using these ratios so the stick tip sits on the coordinate, not the visual center of the icon.

### Display Size

The initial rendered marker image size should be approximately `34 x 41px`, which preserves readability without overwhelming the map. The label remains visually separated below the icon with a small vertical gap.

## Asset Strategy

Marker assets will live under:

- `public/assets/markers/pin_red.svg`
- `public/assets/markers/pin_orange.svg`
- `public/assets/markers/pin_yellow.svg`
- `public/assets/markers/pin_green.svg`
- `public/assets/markers/pin_gray.svg`

The three provided SVG files will be copied into this directory. Two additional files will be created using the same geometry:

- `pin_green.svg` with a green main circle
- `pin_gray.svg` with a gray main circle

All five assets must keep the same `viewBox`, black stick geometry, and highlight placement so the same size and anchor math applies to every status.

## Rendering Design

### Marker Composition

Each point marker remains a custom HTML marker, but the composition changes:

- the icon body is rendered as an `<img>` that points to the selected SVG asset
- the point name badge remains an HTML element below the image

This keeps the asset styling exact while preserving flexible badge text and CSS label colors.

### Marker HTML Shape

The marker DOM should become a two-part layout:

- icon image container
- label badge container

The icon image must not rely on CSS shape drawing or inline SVG path generation.

### Marker Size and Offset

The displayed icon width and height are fixed in front-end configuration. Offset is derived from those dimensions:

- `offsetX = renderedWidth * 0.5`
- `offsetY = renderedHeight * 0.9083`

The final AMap marker offset should use negative values of those pixel distances, so the image anchor lands on the coordinate.

The label should not affect anchor calculation. Only the icon image dimensions participate in marker offset.

## Error Handling

If a specific SVG asset URL cannot be resolved, the map should fall back to a safe default asset instead of leaving the point invisible. The fallback should be a known-good asset path from the same marker set.

## Files Expected To Change

Primary changes:

- `public/js/app.js`
- `public/css/style.css`
- `public/index.html`

New assets:

- `public/assets/markers/pin_red.svg`
- `public/assets/markers/pin_orange.svg`
- `public/assets/markers/pin_yellow.svg`
- `public/assets/markers/pin_green.svg`
- `public/assets/markers/pin_gray.svg`

Optional shared metadata updates:

- `lib/point-status.js`
- `tests/point-status.test.js`

## Verification Plan

Implementation will be considered correct when:

- urgent, important, minor, completed, and unable-to-complete points each show the correct SVG asset
- the black stick tip visually lands on the actual point location
- marker size remains readable at common map zoom levels
- point label colors still match progress status
- existing point status tests still pass
- updated front-end scripts pass syntax checks

## Constraints And Notes

- the existing repository is not currently a git repository, so the design doc cannot be committed in this workspace
- browser cache-busting should be updated for changed front-end assets
- the new marker asset path structure should remain stable so future icon swaps only require replacing SVG files, not rewriting marker logic
