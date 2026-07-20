const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const settingsSource = fs.readFileSync(
  path.join(__dirname, '..', 'gis-app-ios', 'HazardManagement', 'Features', 'Settings', 'SettingsView.swift'),
  'utf8'
);

test('iOS settings does not reserve space for a navigation title', () => {
  assert.match(settingsSource, /NavigationStack \{[\s\S]*Form \{/);
  assert.doesNotMatch(settingsSource, /\.navigationTitle\(/);
  assert.doesNotMatch(settingsSource, /\.navigationBarTitleDisplayMode\(/);
});

test('iOS settings omits the local-network deployment hint', () => {
  assert.doesNotMatch(settingsSource, /局域网部署请填写服务器实际 IP，不要填写 localhost。/);
});
