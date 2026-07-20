# Marker Label And Progress Filter Button Design

**Date:** 2026-04-02

## Goal

Remove the filled background from point labels on the map and replace the current color-dot progress filter controls with uniform text buttons while keeping the existing multi-select filter behavior.

## Scope

This design covers:

- changing map point labels from filled badges to white text with black outline
- keeping point labels positioned below the marker icon
- replacing progress filter color buttons with text buttons for all five progress states
- supporting automatic two-line rendering for four-character progress labels
- keeping all five progress filter buttons the same outer size
- preserving the current multi-select toggle interaction

This design does not change:

- urgency filter controls
- marker SVG assets and anchor behavior
- point status rules or urgency resolution rules
- admin console filters

## Current State

The map renders the point label as a filled badge in [style.css](/E:/Documents/Code/gis-app/public/css/style.css) under `.marker-label`, and the progress filter area in [index.html](/E:/Documents/Code/gis-app/public/index.html) still uses circular buttons with colored dots.

## Approved UX Rules

### Point Label Style

Map point labels should:

- use white text
- use a black outline effect
- not use any filled background
- not use any badge border, rounded rectangle, or shadowed pill shape
- remain centered below the marker icon

The outline effect should be implemented with layered `text-shadow` so labels stay readable on mixed map imagery.

### Progress Filter Buttons

The progress filter control should show five text buttons:

- `已完工`
- `待割接`
- `待施工`
- `临时处理`
- `无法完工`

Interaction remains unchanged:

- click once to select
- click again to deselect
- multiple progress states can be active at the same time

### Text Layout Rules

Button size should be visually identical across all five buttons.

Text layout rules:

- three-character labels stay on one line
- four-character labels break into two lines
- text size should remain as consistent as possible across all five buttons

The recommended rendering approach is to use a dedicated text wrapper inside each button instead of relying on uncontrolled browser wrapping.

## Rendering Design

### Marker Label Rendering

The current marker HTML should keep the label node, but it should stop passing badge-style background/text variables from JavaScript.

CSS responsibilities:

- remove background fill
- remove pill padding and rounded badge styling
- keep absolute positioning relative to the marker
- add white text color and multi-direction black `text-shadow`
- use stable font weight, line height, and a small amount of letter spacing

### Progress Filter Markup

Each progress filter button should contain text instead of a colored dot. A nested label element should be added so two-line labels can be styled predictably.

Suggested structure:

- button element keeps the existing `data-color` and active state class usage
- inner text wrapper holds the actual label text
- four-character labels may use a `<br>` or wrapper spans to enforce the two-line layout

### Progress Filter Styling

Buttons should become uniform rounded rectangles instead of circles.

Styling goals:

- equal width and height for all five buttons
- centered label text
- selected state distinguished by border, background contrast, and font weight
- unselected state still readable without relying on status color coding

The selected-state styling should not reintroduce status-specific colors.

## Files Expected To Change

Primary changes:

- `public/index.html`
- `public/css/style.css`
- `public/js/app.js`

## Verification Plan

Implementation will be considered correct when:

- map point labels render as white text with black outline and no filled background
- label positioning remains visually centered below the marker icon
- the progress filter area shows five same-size text buttons
- `临时处理` and `无法完工` render as two-line buttons
- progress filter buttons still support the current multi-select toggle behavior
- updated front-end script and styles load correctly after cache refresh

## Constraints And Notes

- this repository is not currently a git repository, so the spec cannot be committed here
- the existing progress filter event handling in JavaScript should be preserved unless markup changes require small selector-safe adjustments
- browser cache-busting should be updated if implementation changes front-end assets
