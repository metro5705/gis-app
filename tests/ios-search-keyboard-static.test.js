const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pointsRoot = path.join(
  __dirname,
  '..',
  'gis-app-ios',
  'HazardManagement',
  'Features',
  'Points'
);

const mapSource = fs.readFileSync(path.join(pointsRoot, 'MapScreen.swift'), 'utf8');
const listSource = fs.readFileSync(path.join(pointsRoot, 'PointListScreen.swift'), 'utf8');

test('iOS map search resigns focus when tapping the map outside the search field', () => {
  assert.match(mapSource, /@FocusState private var isSearchFocused: Bool/);
  assert.match(
    mapSource,
    /PointControlBar\(\s*points: points,\s*canUseAcceptanceMode: session\.canUseAcceptanceMode,\s*isSearchFocused: \$isSearchFocused/
  );
  assert.match(mapSource, /TapGesture\(\)\.onEnded \{\s*isSearchFocused = false\s*\}/);
  assert.match(
    mapSource,
    /Picker\("[^"]+", selection: \$points\.mode\)[\s\S]*TapGesture\(\)\.onEnded \{\s*isSearchFocused\.wrappedValue = false\s*\}/
  );
  assert.match(mapSource, /let isSearchFocused: FocusState<Bool>\.Binding/);
  assert.match(
    mapSource,
    /TextField\("[^"]+", text: \$points\.searchText\)[\s\S]*\.focused\(isSearchFocused\)/
  );
});

test('iOS list search resigns focus when tapping list content outside the search field', () => {
  assert.match(listSource, /@FocusState private var isSearchFocused: Bool/);
  assert.match(
    listSource,
    /PointListControlBar\(\s*points: points,\s*session: session,\s*isSearchFocused: \$isSearchFocused/
  );
  assert.match(
    listSource,
    /PointListControlBar\([\s\S]*\) \{\s*isSearchFocused = false\s*isPresentingFilters = true\s*\}/
  );
  assert.match(listSource, /TapGesture\(\)\.onEnded \{\s*isSearchFocused = false\s*\}/);
  assert.match(listSource, /let isSearchFocused: FocusState<Bool>\.Binding/);
  assert.match(
    listSource,
    /TextField\("[^"]+", text: \$points\.searchText\)[\s\S]*\.focused\(isSearchFocused\)/
  );
});
