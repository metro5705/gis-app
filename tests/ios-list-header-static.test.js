const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const listSource = fs.readFileSync(
  path.join(__dirname, '..', 'gis-app-ios', 'HazardManagement', 'Features', 'Points', 'PointListScreen.swift'),
  'utf8'
);

test('iOS list removes the navigation title and add-point toolbar action', () => {
  assert.doesNotMatch(listSource, /ToolbarItem\(placement: \.principal\)/);
  assert.doesNotMatch(listSource, /ToolbarItem\(placement: \.topBarLeading\)/);
  assert.doesNotMatch(listSource, /systemImage: "plus"/);
  assert.doesNotMatch(listSource, /@State private var isCreatingPoint/);
  assert.doesNotMatch(listSource, /PointFormView\(mode: points\.mode, points: points, session: session\)/);
  assert.doesNotMatch(listSource, /\.navigationTitle\(/);
});

test('iOS list uses a map-style combined control bar with filter beside search', () => {
  assert.match(listSource, /private struct PointListControlBar: View/);
  assert.match(listSource, /@State private var isSearchVisible = true/);
  assert.match(
    listSource,
    /if isSearchVisible \{[\s\S]*PointListControlBar\(\s*points: points,\s*session: session,\s*isSearchFocused: \$isSearchFocused/
  );
  assert.match(
    listSource,
    /VStack\(spacing: 8\) \{[\s\S]*Picker\("[^"]+", selection: \$points\.mode\)[\s\S]*HStack\(spacing: 8\) \{[\s\S]*TextField\("[^"]+", text: \$points\.searchText\)[\s\S]*Button \{[\s\S]*showFilters\(\)/
  );
  assert.match(listSource, /\.background\(\.regularMaterial, in: RoundedRectangle\(cornerRadius: 14\)\)/);
  assert.doesNotMatch(listSource, /private struct PointListModePicker: View/);
  assert.doesNotMatch(listSource, /private struct PointListSearchField: View/);
  assert.doesNotMatch(listSource, /ToolbarItem\(placement: \.topBarTrailing\)/);
  assert.match(listSource, /PointListContent\(points: points, onTopVisibilityChange: \{ isAtTop in[\s\S]*isSearchVisible = isAtTop/);
  assert.match(listSource, /private struct PointListScrollOffsetPreferenceKey: PreferenceKey/);
  assert.match(listSource, /let isAtTop = minY >= PointListContent\.topVisibilityThreshold/);
  assert.match(listSource, /\.coordinateSpace\(name: PointListContent\.scrollSpaceName\)/);
  assert.match(listSource, /\.refreshable \{[\s\S]*await points\.refresh\(\)/);
  assert.doesNotMatch(listSource, /\.searchable\(/);
  assert.doesNotMatch(listSource, /\.safeAreaInset\(edge: \.top\)/);
});
