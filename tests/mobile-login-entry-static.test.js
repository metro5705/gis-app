const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

test('iOS opens on login with bundled server and gated privacy consent', () => {
  const configuration = read(
    'gis-app-ios', 'HazardManagement', 'Core', 'Configuration', 'ServerConfiguration.swift'
  );
  const rootView = read('gis-app-ios', 'HazardManagement', 'App', 'RootView.swift');
  const login = read(
    'gis-app-ios', 'HazardManagement', 'Features', 'Auth', 'LoginView.swift'
  );
  const plist = read('gis-app-ios', 'HazardManagement', 'Info.plist');

  assert.match(configuration, /scheme: \.https,[\s\S]*host: "dt\.636096\.xyz"[\s\S]*port: 443/);
  assert.match(rootView, /destination = \.login/);
  assert.match(rootView, /await connect\(\)/);
  assert.match(rootView, /await session\.restore\(\)/);
  assert.doesNotMatch(rootView, /case serverSetup|case checking/);
  assert.match(login, /gearshape\.fill/);
  assert.match(login, /我已阅读并同意《隐私政策》/);
  assert.match(login, /hasAcceptedPrivacyPolicy[\s\S]*var canSubmit/);
  assert.match(plist, /NSLocalNetworkUsageDescription/);
});

test('Android opens on login with bundled server and gated privacy consent', () => {
  const configuration = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'core', 'ServerConfiguration.kt'
  );
  const model = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'AppViewModel.kt'
  );
  const ui = read(
    'gis-app-android', 'app', 'src', 'main', 'java', 'com', 'local',
    'hazardmanagement', 'ui', 'HazardApp.kt'
  );
  const manifest = read('gis-app-android', 'app', 'src', 'main', 'AndroidManifest.xml');

  assert.match(configuration, /ServerConfiguration\(ServerScheme\.Https, "dt\.636096\.xyz", 443\)/);
  assert.match(model, /RootDestination \{ Login, Main \}/);
  assert.match(model, /preferences\.loadToken\(\)/);
  assert.match(model, /repo\.currentUser\(token\)\.user/);
  assert.match(model, /hasAcceptedPrivacyPolicy/);
  assert.doesNotMatch(model, /PrivacyPolicy, ServerSetup|RootDestination\.Checking/);
  assert.match(ui, /contentDescription = "服务器设置"/);
  assert.match(ui, /我已阅读并同意《隐私政策》/);
  assert.match(ui, /state\.hasAcceptedPrivacyPolicy[\s\S]*state\.isConnectionReady/);
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /android\.permission\.ACCESS_NETWORK_STATE/);
});
