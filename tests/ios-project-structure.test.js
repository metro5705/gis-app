const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const iosRoot = path.join(__dirname, '..', 'gis-app-ios');
const projectPath = path.join(iosRoot, 'HazardManagement.xcodeproj', 'project.pbxproj');
const schemePath = path.join(
  iosRoot,
  'HazardManagement.xcodeproj',
  'xcshareddata',
  'xcschemes',
  'HazardManagement.xcscheme'
);

const requiredPaths = [
  'README.md',
  'HazardManagement.xcodeproj/project.pbxproj',
  'HazardManagement.xcodeproj/xcshareddata/xcschemes/HazardManagement.xcscheme',
  'HazardManagement/Info.plist',
  'HazardManagement/HazardManagement.entitlements',
  'HazardManagement/App/HazardManagementApp.swift',
  'HazardManagement/App/RootView.swift',
  'HazardManagement/Core/Configuration/ServerConfiguration.swift',
  'HazardManagement/Core/Configuration/ServerConfigurationStore.swift',
  'HazardManagement/Core/Networking/APIClient.swift',
  'HazardManagement/Core/Networking/APIError.swift',
  'HazardManagement/Core/Networking/MultipartFormData.swift',
  'HazardManagement/Core/Security/KeychainTokenStore.swift',
  'HazardManagement/Features/Auth/SessionStore.swift',
  'HazardManagement/Features/Auth/LoginView.swift',
  'HazardManagement/Features/Auth/ChangePasswordView.swift',
  'HazardManagement/Features/Settings/SettingsView.swift',
  'HazardManagement/Features/Points/PointsStore.swift',
  'HazardManagement/Features/Points/MapScreen.swift',
  'HazardManagement/Features/Points/PointListScreen.swift',
  'HazardManagement/Features/Points/PointDetailSheet.swift',
  'HazardManagement/Features/Points/PointFormView.swift',
  'HazardManagement/Features/Points/MediaPicker.swift',
  'HazardManagement/Models/APIModels.swift',
  'HazardManagementTests/ServerConfigurationTests.swift',
  'HazardManagementTests/TestSupport.swift',
  'HazardManagementTests/APIClientTests.swift',
  'HazardManagementTests/SessionStoreTests.swift',
  'HazardManagementTests/RootFlowTests.swift',
  'HazardManagementTests/PointsStoreTests.swift',
  'HazardManagementTests/PointPresentationTests.swift',
  'HazardManagementTests/PointFormTests.swift',
  'HazardManagementTests/MultipartFormDataTests.swift',
  'HazardManagement/Resources/Assets.xcassets/Contents.json',
  'HazardManagement/Resources/Assets.xcassets/AccentColor.colorset/Contents.json',
  'HazardManagement/Resources/Assets.xcassets/AppIcon.appiconset/Contents.json',
  'HazardManagement/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png'
];

function section(pbx, name) {
  const match = pbx.match(new RegExp(
    `/\\* Begin ${name} section \\*/([\\s\\S]*?)/\\* End ${name} section \\*/`
  ));
  assert.ok(match, `missing ${name} section`);
  return match[1];
}

function objectsInSection(pbx, name) {
  const objects = new Map();
  const objectPattern = /^\t\t([A-F0-9]{24})(?: \/\*[^\n]*\*\/)? = \{([\s\S]*?)^\t\t\};/gm;

  for (const match of section(pbx, name).matchAll(objectPattern)) {
    objects.set(match[1], match[2]);
  }

  return objects;
}

function field(objectBody, name) {
  const match = objectBody.match(new RegExp(`^\\s*${name} = (.*);$`, 'm'));
  assert.ok(match, `missing ${name} field`);
  return match[1].trim().replace(/^"|"$/g, '');
}

function listField(objectBody, name) {
  const match = objectBody.match(new RegExp(`^\\s*${name} = \\(([\\s\\S]*?)^\\s*\\);`, 'm'));
  assert.ok(match, `missing ${name} list`);
  return [...match[1].matchAll(/([A-F0-9]{24})(?: \/\*[^\n]*\*\/)?/g)].map((entry) => entry[1]);
}

function objectWithField(objects, name, value) {
  const entry = [...objects].find(([, body]) => {
    const match = body.match(new RegExp(`^\\s*${name} = (.*);$`, 'm'));
    if (!match) return false;

    const actual = match[1].trim();
    if (/^[A-F0-9]{24}$/.test(value)) {
      const id = actual.match(/^([A-F0-9]{24})(?:\s+\/\*[^\n]*\*\/)?$/);
      return id && id[1] === value;
    }

    return actual.replace(/^"|"$/g, '') === value;
  });
  assert.ok(entry, `missing object with ${name} = ${value}`);
  return { id: entry[0], body: entry[1] };
}

function assertConfigurationList(configLists, configs, listId) {
  const list = configLists.get(listId);
  assert.ok(list, `missing configuration list ${listId}`);
  const names = listField(list, 'buildConfigurations').map((id) => {
    const config = configs.get(id);
    assert.ok(config, `missing build configuration ${id}`);
    return field(config, 'name');
  });
  assert.deepEqual(names.sort(), ['Debug', 'Release']);
}

function parseBuildableReferences(xml) {
  return [
    ...xml.matchAll(
      /<BuildableReference\b([^>]*?)(?:\/>|>[\s\S]*?<\/BuildableReference>)/g
    )
  ].map((match) => {
    const attributes = match[1];
    const attribute = (name) => {
      const value = attributes.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`));
      assert.ok(value, `BuildableReference is missing ${name}`);
      return value[1];
    };

    return {
      id: attribute('BlueprintIdentifier'),
      blueprintName: attribute('BlueprintName'),
      buildableName: attribute('BuildableName')
    };
  });
}

test('matches exact PBX object IDs with optional inline comments', () => {
  const fileRefId = '030000000000000000000001';
  const buildFileId = '020000000000000000000001';
  const objects = new Map([
    [buildFileId, `\n\t\t\tfileRef = ${fileRefId} /* HazardManagementApp.swift */;\n`]
  ]);

  assert.equal(objectWithField(objects, 'fileRef', fileRefId).id, buildFileId);
  assert.throws(
    () => objectWithField(new Map([[buildFileId, `\nfileRef = ${fileRefId}0;\n`]]), 'fileRef', fileRefId),
    /missing object with fileRef/
  );
});

test('parses scheme BuildableReference attributes within each element', () => {
  const references = parseBuildableReferences(`
    <BuildableReference
      BlueprintIdentifier = "APP"
      BlueprintName = "HazardManagement"
      BuildableName = "Wrong.app">
    </BuildableReference>
    <BuildableReference
      BlueprintIdentifier = "TEST"
      BlueprintName = "HazardManagementTests"
      BuildableName = "隐患管理.app">
    </BuildableReference>
  `);

  assert.deepEqual(references, [
    { id: 'APP', blueprintName: 'HazardManagement', buildableName: 'Wrong.app' },
    { id: 'TEST', blueprintName: 'HazardManagementTests', buildableName: '隐患管理.app' }
  ]);
});

test('defines the static iOS application and unit-test project contract', () => {
  for (const relativePath of requiredPaths) {
    assert.ok(fs.existsSync(path.join(iosRoot, relativePath)), `missing ${relativePath}`);
  }

  const pbx = fs.readFileSync(projectPath, 'utf8');
  const iosReadme = fs.readFileSync(path.join(iosRoot, 'README.md'), 'utf8');
  const scheme = fs.readFileSync(schemePath, 'utf8');
  const info = fs.readFileSync(path.join(iosRoot, 'HazardManagement', 'Info.plist'), 'utf8');
  const entitlements = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'HazardManagement.entitlements'),
    'utf8'
  );
  const configurationSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Core', 'Configuration', 'ServerConfiguration.swift'),
    'utf8'
  );
  const storeSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Core', 'Configuration', 'ServerConfigurationStore.swift'),
    'utf8'
  );
  const apiModelsSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Models', 'APIModels.swift'),
    'utf8'
  );
  const apiErrorSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Core', 'Networking', 'APIError.swift'),
    'utf8'
  );
  const multipartSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Core', 'Networking', 'MultipartFormData.swift'),
    'utf8'
  );
  const apiClientSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Core', 'Networking', 'APIClient.swift'),
    'utf8'
  );
  const keychainSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Core', 'Security', 'KeychainTokenStore.swift'),
    'utf8'
  );
  const sessionSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Auth', 'SessionStore.swift'),
    'utf8'
  );
  const loginSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Auth', 'LoginView.swift'),
    'utf8'
  );
  const changePasswordSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Auth', 'ChangePasswordView.swift'),
    'utf8'
  );
  const appSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'App', 'HazardManagementApp.swift'),
    'utf8'
  );
  const rootSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'App', 'RootView.swift'),
    'utf8'
  );
  const settingsSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Settings', 'SettingsView.swift'),
    'utf8'
  );
  const pointsStoreSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Points', 'PointsStore.swift'),
    'utf8'
  );
  const mapSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Points', 'MapScreen.swift'),
    'utf8'
  );
  const listSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Points', 'PointListScreen.swift'),
    'utf8'
  );
  const detailSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Points', 'PointDetailSheet.swift'),
    'utf8'
  );
  const formSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Points', 'PointFormView.swift'),
    'utf8'
  );
  const mediaPickerSource = fs.readFileSync(
    path.join(iosRoot, 'HazardManagement', 'Features', 'Points', 'MediaPicker.swift'),
    'utf8'
  );

  const objectIds = [...pbx.matchAll(/^\t\t([A-F0-9]{24})(?: \/\*[^\n]*\*\/)? = \{/gm)]
    .map((match) => match[1]);
  assert.equal(new Set(objectIds).size, objectIds.length, 'PBX object IDs must be unique');

  const targets = objectsInSection(pbx, 'PBXNativeTarget');
  assert.equal(targets.size, 2);
  const appTarget = objectWithField(targets, 'name', 'HazardManagement');
  const testTarget = objectWithField(targets, 'name', 'HazardManagementTests');
  assert.equal(field(appTarget.body, 'productType'), 'com.apple.product-type.application');
  assert.equal(field(testTarget.body, 'productType'), 'com.apple.product-type.bundle.unit-test');

  const projects = objectsInSection(pbx, 'PBXProject');
  assert.equal(projects.size, 1);
  const project = { id: [...projects.keys()][0], body: [...projects.values()][0] };
  const rootObject = pbx.match(/^\s*rootObject = ([A-F0-9]{24})(?: \/\*[^\n]*\*\/)?;$/m);
  assert.ok(rootObject, 'rootObject is missing or malformed');
  assert.equal(rootObject[1], project.id);
  assert.deepEqual(
    listField(project.body, 'targets').sort(),
    [appTarget.id, testTarget.id].sort()
  );

  const fileReferences = objectsInSection(pbx, 'PBXFileReference');
  const appProduct = objectWithField(fileReferences, 'path', '隐患管理.app');
  const testProduct = objectWithField(fileReferences, 'path', 'HazardManagementTests.xctest');
  assert.equal(field(appTarget.body, 'productReference').split(/\s+/)[0], appProduct.id);
  assert.equal(field(testTarget.body, 'productReference').split(/\s+/)[0], testProduct.id);

  const sourcePhases = objectsInSection(pbx, 'PBXSourcesBuildPhase');
  const resourcePhases = objectsInSection(pbx, 'PBXResourcesBuildPhase');
  const frameworkPhases = objectsInSection(pbx, 'PBXFrameworksBuildPhase');
  const appPhaseIds = listField(appTarget.body, 'buildPhases');
  const testPhaseIds = listField(testTarget.body, 'buildPhases');
  assert.ok(appPhaseIds.some((id) => sourcePhases.has(id)), 'app source phase is missing');
  assert.ok(appPhaseIds.some((id) => resourcePhases.has(id)), 'app resource phase is missing');
  assert.ok(appPhaseIds.some((id) => frameworkPhases.has(id)), 'app framework phase is missing');
  assert.ok(testPhaseIds.some((id) => sourcePhases.has(id)), 'test source phase is missing');
  assert.ok(testPhaseIds.some((id) => resourcePhases.has(id)), 'test resource phase is missing');
  assert.ok(testPhaseIds.some((id) => frameworkPhases.has(id)), 'test framework phase is missing');

  const appSourcePhaseId = appPhaseIds.find((id) => sourcePhases.has(id));
  const testSourcePhaseId = testPhaseIds.find((id) => sourcePhases.has(id));
  const appResourcePhaseId = appPhaseIds.find((id) => resourcePhases.has(id));
  const buildFiles = objectsInSection(pbx, 'PBXBuildFile');
  const appSourceNames = [
    'HazardManagementApp.swift',
    'RootView.swift',
    'ServerConfiguration.swift',
    'ServerConfigurationStore.swift',
    'APIClient.swift',
    'APIError.swift',
    'MultipartFormData.swift',
    'KeychainTokenStore.swift',
    'SessionStore.swift',
    'LoginView.swift',
    'ChangePasswordView.swift',
    'SettingsView.swift',
    'PointsStore.swift',
    'MapScreen.swift',
    'PointListScreen.swift',
    'PointDetailSheet.swift',
    'PointFormView.swift',
    'MediaPicker.swift',
    'APIModels.swift'
  ];
  const appSourceBuildIds = appSourceNames.map((fileName) => {
    const fileRef = objectWithField(fileReferences, 'path', fileName);
    return objectWithField(buildFiles, 'fileRef', fileRef.id).id;
  });
  const testSourceRefs = [
    'ServerConfigurationTests.swift',
    'TestSupport.swift',
    'APIClientTests.swift',
    'SessionStoreTests.swift',
    'RootFlowTests.swift',
    'PointsStoreTests.swift',
    'PointPresentationTests.swift',
    'PointFormTests.swift',
    'MultipartFormDataTests.swift'
  ].map((fileName) => objectWithField(fileReferences, 'path', fileName));
  const testSourceBuildIds = testSourceRefs
    .map((fileRef) => objectWithField(buildFiles, 'fileRef', fileRef.id).id);
  const assetsRef = objectWithField(fileReferences, 'path', 'Assets.xcassets');
  const assetsBuildId = objectWithField(buildFiles, 'fileRef', assetsRef.id).id;
  const appSourceBuildFiles = listField(sourcePhases.get(appSourcePhaseId), 'files');
  const testSourceBuildFiles = listField(sourcePhases.get(testSourcePhaseId), 'files');
  const appResourceBuildFiles = listField(resourcePhases.get(appResourcePhaseId), 'files');
  assert.deepEqual(appSourceBuildFiles.sort(), appSourceBuildIds.sort());
  assert.deepEqual(testSourceBuildFiles.sort(), testSourceBuildIds.sort());
  const swiftNamesBelow = directory => fs.readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => entry.isDirectory()
      ? swiftNamesBelow(path.join(directory, entry.name))
      : entry.name.endsWith('.swift') ? [entry.name] : []);
  assert.deepEqual(
    swiftNamesBelow(path.join(iosRoot, 'HazardManagement')).sort(),
    [...appSourceNames].sort(),
    'every app Swift source must be in the app target'
  );
  assert.deepEqual(
    swiftNamesBelow(path.join(iosRoot, 'HazardManagementTests')).sort(),
    testSourceRefs.map(fileRef => field(fileRef.body, 'path')).sort(),
    'every XCTest source must be in the test target'
  );
  assert.ok(testSourceBuildIds.every((id) => !appSourceBuildFiles.includes(id)));
  assert.ok(appSourceBuildIds.every((id) => !testSourceBuildFiles.includes(id)));
  assert.deepEqual(appResourceBuildFiles, [assetsBuildId]);
  for (const [phaseId, phase] of sourcePhases) {
    if (phaseId !== appSourcePhaseId) {
      assert.ok(appSourceBuildIds.every((id) => !listField(phase, 'files').includes(id)));
    }
    if (phaseId !== testSourcePhaseId) {
      assert.ok(testSourceBuildIds.every((id) => !listField(phase, 'files').includes(id)));
    }
  }
  for (const [phaseId, phase] of resourcePhases) {
    if (phaseId !== appResourcePhaseId) {
      assert.ok(!listField(phase, 'files').includes(assetsBuildId));
    }
  }

  const groups = objectsInSection(pbx, 'PBXGroup');
  const mainGroupId = field(project.body, 'mainGroup').split(/\s+/)[0];
  const reachableIds = new Set();
  const visitGroup = (groupId) => {
    if (reachableIds.has(groupId)) return;
    reachableIds.add(groupId);
    const group = groups.get(groupId);
    assert.ok(group, `missing group ${groupId}`);
    for (const childId of listField(group, 'children')) {
      if (groups.has(childId)) {
        visitGroup(childId);
      } else {
        reachableIds.add(childId);
      }
    }
  };
  visitGroup(mainGroupId);
  for (const fileRefId of fileReferences.keys()) {
    assert.ok(reachableIds.has(fileRefId), `unreachable file reference ${fileRefId}`);
  }

  const appGroup = objectWithField(groups, 'path', 'HazardManagement');
  const coreGroup = objectWithField(groups, 'path', 'Core');
  const configurationGroup = objectWithField(groups, 'path', 'Configuration');
  const networkingGroup = objectWithField(groups, 'path', 'Networking');
  const securityGroup = objectWithField(groups, 'path', 'Security');
  const featuresGroup = objectWithField(groups, 'path', 'Features');
  const authGroup = objectWithField(groups, 'path', 'Auth');
  const settingsGroup = objectWithField(groups, 'path', 'Settings');
  const pointsGroup = objectWithField(groups, 'path', 'Points');
  const modelsGroup = objectWithField(groups, 'path', 'Models');
  const testsGroup = objectWithField(groups, 'path', 'HazardManagementTests');
  assert.ok(listField(appGroup.body, 'children').includes(coreGroup.id));
  assert.ok(listField(appGroup.body, 'children').includes(modelsGroup.id));
  assert.deepEqual(
    listField(coreGroup.body, 'children').sort(),
    [configurationGroup.id, networkingGroup.id, securityGroup.id].sort()
  );
  assert.ok(listField(appGroup.body, 'children').includes(featuresGroup.id));
  assert.deepEqual(
    listField(featuresGroup.body, 'children').sort(),
    [authGroup.id, settingsGroup.id, pointsGroup.id].sort()
  );
  const configurationRefIds = ['ServerConfiguration.swift', 'ServerConfigurationStore.swift']
    .map((fileName) => objectWithField(fileReferences, 'path', fileName).id);
  assert.deepEqual(listField(configurationGroup.body, 'children').sort(), configurationRefIds.sort());
  const networkingRefIds = ['APIClient.swift', 'APIError.swift', 'MultipartFormData.swift']
    .map((fileName) => objectWithField(fileReferences, 'path', fileName).id);
  assert.deepEqual(listField(networkingGroup.body, 'children').sort(), networkingRefIds.sort());
  const securityRef = objectWithField(fileReferences, 'path', 'KeychainTokenStore.swift');
  assert.deepEqual(listField(securityGroup.body, 'children'), [securityRef.id]);
  const authRefIds = [
    'SessionStore.swift', 'LoginView.swift', 'ChangePasswordView.swift'
  ].map((fileName) => objectWithField(fileReferences, 'path', fileName).id);
  assert.deepEqual(listField(authGroup.body, 'children').sort(), authRefIds.sort());
  const settingsRef = objectWithField(fileReferences, 'path', 'SettingsView.swift');
  assert.deepEqual(listField(settingsGroup.body, 'children'), [settingsRef.id]);
  const pointsStoreRef = objectWithField(fileReferences, 'path', 'PointsStore.swift');
  const pointFeatureRefIds = [
    'PointsStore.swift', 'MapScreen.swift', 'PointListScreen.swift', 'PointDetailSheet.swift',
    'PointFormView.swift', 'MediaPicker.swift'
  ].map((fileName) => objectWithField(fileReferences, 'path', fileName).id);
  assert.deepEqual(listField(pointsGroup.body, 'children').sort(), pointFeatureRefIds.sort());
  const modelsRef = objectWithField(fileReferences, 'path', 'APIModels.swift');
  assert.deepEqual(listField(modelsGroup.body, 'children'), [modelsRef.id]);
  assert.deepEqual(
    listField(testsGroup.body, 'children').sort(),
    testSourceRefs.map((item) => item.id).sort()
  );

  const configs = objectsInSection(pbx, 'XCBuildConfiguration');
  const configLists = objectsInSection(pbx, 'XCConfigurationList');
  assertConfigurationList(configLists, configs, field(appTarget.body, 'buildConfigurationList').split(/\s+/)[0]);
  assertConfigurationList(configLists, configs, field(testTarget.body, 'buildConfigurationList').split(/\s+/)[0]);

  const appConfigIds = listField(
    configLists.get(field(appTarget.body, 'buildConfigurationList').split(/\s+/)[0]),
    'buildConfigurations'
  );
  const testConfigIds = listField(
    configLists.get(field(testTarget.body, 'buildConfigurationList').split(/\s+/)[0]),
    'buildConfigurations'
  );
  const appConfigs = appConfigIds.map((id) => configs.get(id));
  const testConfigs = testConfigIds.map((id) => configs.get(id));
  for (const config of appConfigs) {
    assert.match(config, /IPHONEOS_DEPLOYMENT_TARGET = 17\.0;/);
    assert.match(config, /SWIFT_VERSION = 5\.0;/);
    assert.match(config, /PRODUCT_BUNDLE_IDENTIFIER = com\.local\.HazardManagement;/);
    assert.match(config, /PRODUCT_NAME = "隐患管理";/);
    assert.match(config, /PRODUCT_MODULE_NAME = HazardManagement;/);
    assert.match(config, /INFOPLIST_FILE = HazardManagement\/Info\.plist;/);
    assert.match(config, /CODE_SIGN_ENTITLEMENTS = HazardManagement\/HazardManagement\.entitlements;/);
    assert.match(config, /ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;/);
    assert.match(config, /TARGETED_DEVICE_FAMILY = "1,2";/);
  }
  for (const config of testConfigs) {
    assert.match(config, /IPHONEOS_DEPLOYMENT_TARGET = 17\.0;/);
    assert.match(config, /SWIFT_VERSION = 5\.0;/);
    assert.match(config, /PRODUCT_BUNDLE_IDENTIFIER = com\.local\.HazardManagementTests;/);
    assert.match(config, /GENERATE_INFOPLIST_FILE = YES;/);
    assert.match(config, /TEST_HOST = "\$\(BUILT_PRODUCTS_DIR\)\/隐患管理\.app\/隐患管理";/);
    assert.match(config, /BUNDLE_LOADER = "\$\(TEST_HOST\)";/);
  }
  const moduleConfigIds = [...configs]
    .filter(([, config]) => /^\s*PRODUCT_MODULE_NAME = HazardManagement;$/m.test(config))
    .map(([id]) => id);
  assert.deepEqual(moduleConfigIds.sort(), [...appConfigIds].sort());
  assert.equal((pbx.match(/PRODUCT_MODULE_NAME = HazardManagement;/g) || []).length, 2);

  const dependencies = objectsInSection(pbx, 'PBXTargetDependency');
  const proxies = objectsInSection(pbx, 'PBXContainerItemProxy');
  const dependencyIds = listField(testTarget.body, 'dependencies');
  assert.equal(dependencyIds.length, 1);
  const dependency = dependencies.get(dependencyIds[0]);
  assert.ok(dependency, 'test target dependency is missing');
  assert.equal(field(dependency, 'target').split(/\s+/)[0], appTarget.id);
  const proxyId = field(dependency, 'targetProxy').split(/\s+/)[0];
  assert.equal(field(proxies.get(proxyId), 'remoteGlobalIDString'), appTarget.id);

  const buildActionEntries = scheme.match(/<BuildActionEntries>[\s\S]*?<\/BuildActionEntries>/);
  assert.ok(buildActionEntries, 'scheme BuildActionEntries is missing');
  assert.deepEqual(parseBuildableReferences(buildActionEntries[0]), [
    {
      id: appTarget.id,
      blueprintName: 'HazardManagement',
      buildableName: '隐患管理.app'
    },
    {
      id: testTarget.id,
      blueprintName: 'HazardManagementTests',
      buildableName: 'HazardManagementTests.xctest'
    }
  ]);
  const testAction = scheme.match(/<TestAction[\s\S]*?<\/TestAction>/);
  assert.ok(testAction, 'scheme TestAction is missing');
  assert.match(testAction[0], new RegExp(
    `<TestableReference[\\s\\S]*?BlueprintIdentifier = "${testTarget.id}"`
  ));

  assert.match(
    info,
    /<key>CFBundleDisplayName<\/key>\s*<string>隐患管理<\/string>/
  );
  assert.match(info, /<key>NSLocalNetworkUsageDescription<\/key>/);
  assert.match(info, /<key>NSLocationWhenInUseUsageDescription<\/key>/);
  assert.match(info, /<key>NSCameraUsageDescription<\/key>/);
  assert.match(info, /<key>NSPhotoLibraryUsageDescription<\/key>/);
  assert.match(info, /<key>NSMicrophoneUsageDescription<\/key>/);
  assert.match(info, /<key>NSAllowsLocalNetworking<\/key>\s*<true\/>/);
  assert.doesNotMatch(info, /<key>NSAllowsArbitraryLoads<\/key>\s*<true\/>/);
  for (const plist of [info, entitlements]) {
    assert.equal((plist.match(/<plist\b/g) || []).length, 1);
    assert.equal((plist.match(/<\/plist>/g) || []).length, 1);
    assert.equal((plist.match(/<dict>/g) || []).length, (plist.match(/<\/dict>/g) || []).length);
    assert.doesNotMatch(plist, /TODO|PLACEHOLDER|YOUR_/i);
  }

  assert.match(
    configurationSource,
    /enum ServerScheme: String, Codable, CaseIterable, Sendable\s*\{/
  );
  assert.match(configurationSource, /case http, https/);
  assert.match(
    configurationSource,
    /enum ServerConfigurationError: Error, Equatable\s*\{/
  );
  assert.match(configurationSource, /case invalidAddress, persistenceFailed/);
  assert.match(
    configurationSource,
    /struct ServerConfiguration: Codable, Equatable, Sendable\s*\{/
  );
  assert.match(configurationSource, /import Network/);
  assert.match(configurationSource, /init\(from decoder: Decoder\) throws/);
  assert.match(configurationSource, /DecodingError\.dataCorrupted/);
  assert.match(configurationSource, /IPv4Address\(normalizedHost\)/);
  assert.match(configurationSource, /IPv6Address\(normalizedHost\)/);
  assert.match(configurationSource, /isValidDNSHost\(normalizedHost\)/);
  assert.match(configurationSource, /var baseURL: URL\s*\{/);
  assert.match(storeSource, /@MainActor\s+final class ServerConfigurationStore: ObservableObject\s*\{/);
  assert.match(
    storeSource,
    /@Published private\(set\) var configuration: ServerConfiguration\?/
  );
  assert.match(storeSource, /"server_configuration"/);
  assert.match(apiModelsSource, /struct HealthResponse: Codable, Equatable, Sendable/);
  assert.match(apiModelsSource, /struct PointDTO: Codable, Equatable, Identifiable, Sendable/);
  assert.match(apiModelsSource, /enum ViewMode: String, Codable, CaseIterable, Sendable/);
  assert.match(apiModelsSource, /enum MediaStage: String, Codable, CaseIterable, Sendable/);
  assert.match(apiErrorSource, /enum APIError: Error, Equatable, LocalizedError/);
  assert.match(multipartSource, /struct MultipartFormData/);
  assert.match(apiClientSource, /protocol APIProviding: Sendable/);
  assert.match(apiClientSource, /actor APIClient: APIProviding/);
  assert.match(apiClientSource, /func setAuthorizationToken\(_ token: String\?\)/);
  for (const method of [
    'health', 'bootstrap', 'login', 'currentUser', 'changePassword', 'points',
    'point', 'createPoint', 'updatePoint', 'deletePoint', 'uploadMedia',
    'deleteMedia', 'parseWatermark'
  ]) {
    assert.match(apiClientSource, new RegExp(`func ${method}\\b`));
  }
  for (const source of [apiModelsSource, apiErrorSource, multipartSource, apiClientSource]) {
    assert.doesNotMatch(source, /fatalError\s*\(|\bTODO\b/);
  }
  assert.match(keychainSource, /import Security/);
  assert.match(keychainSource, /protocol TokenStoring: AnyObject/);
  for (const operation of ['SecItemCopyMatching', 'SecItemAdd', 'SecItemUpdate', 'SecItemDelete']) {
    assert.match(keychainSource, new RegExp(operation));
  }
  assert.match(sessionSource, /@MainActor\s+final class SessionStore: ObservableObject/);
  assert.match(sessionSource, /enum PendingProtectedAction: Equatable/);
  assert.match(sessionSource, /func serverDidChange\(\) async/);
  assert.match(loginSource, /struct LoginView: View/);
  assert.match(changePasswordSource, /struct ChangePasswordView: View/);
  assert.match(appSource, /@StateObject private var flow = RootFlowModel\(\)/);
  assert.match(rootSource, /enum RootDestination: Equatable/);
  assert.match(rootSource, /@MainActor\s+final class RootFlowModel: ObservableObject/);
  assert.doesNotMatch(
    rootSource,
    /configurationStore:\s*ServerConfigurationStore\s*=\s*ServerConfigurationStore\(\)/
  );
  assert.match(rootSource, /configurationStore:\s*ServerConfigurationStore\?\s*=\s*nil/);
  assert.match(rootSource, /struct MainTabView: View/);
  for (const tab of ['地图', '列表', '设置']) {
    assert.match(rootSource, new RegExp(`Text\\(\"${tab}\"\\)`));
  }
  assert.match(settingsSource, /struct SettingsView: View/);
  assert.match(settingsSource, /func testConnection\(\) async/);
  assert.match(settingsSource, /func saveAndConnect\(\) async/);
  assert.match(pointsStoreSource, /@MainActor\s+final class PointsStore: ObservableObject/);
  assert.match(pointsStoreSource, /@Published private\(set\) var points: \[PointDTO\]/);
  assert.match(pointsStoreSource, /var visiblePoints: \[PointDTO\]/);
  assert.match(pointsStoreSource, /func refresh\(\) async/);
  assert.match(pointsStoreSource, /func loadDetail\(id: String\) async throws -> PointDTO/);
  assert.match(mapSource, /import MapKit/);
  assert.match(mapSource, /struct MapScreen: View/);
  assert.match(mapSource, /struct MarkerStyle: Equatable/);
  assert.match(mapSource, /struct MapInitialViewport: Equatable/);
  assert.match(mapSource, /static let zoomLevel = 12/);
  assert.match(mapSource, /applyInitialViewportIfNeeded\(for: session\.user\?\.defaultRegion\)/);
  assert.match(mapSource, /position = \.region\(MapInitialViewport\.forDefaultRegion\(defaultRegion\)\.region\)/);
  assert.match(mapSource, /Annotation\(PointAnnotationTitle\.mapKitTitle\(for: point\), coordinate: point\.coordinate, anchor: \.bottom\)/);
  assert.doesNotMatch(mapSource, /Annotation\(point\.name, coordinate:/);
  assert.match(mapSource, /UserAnnotation\(\)/);
  assert.match(listSource, /struct PointListScreen: View/);
  assert.match(detailSource, /struct PointDetailSheet: View/);
  assert.match(detailSource, /struct MediaURLBuilder/);
  assert.match(detailSource, /struct MediaPreviewItem: Identifiable, Equatable/);
  assert.match(detailSource, /fullScreenCover\(item: \$previewItem\)/);
  assert.match(detailSource, /struct FullScreenMediaPreview: View/);
  assert.match(detailSource, /RemoteVideoView\(url: url\)\s*\.allowsHitTesting\(false\)/);
  assert.match(detailSource, /Button\(action: onClose\)/);
  assert.match(detailSource, /beforeImages/);
  assert.match(detailSource, /afterImages/);
  assert.match(detailSource, /acceptanceImages/);
  assert.match(formSource, /struct PointDraft: Equatable/);
  assert.match(formSource, /struct PointFormView: View/);
  assert.match(formSource, /acceptanceWorkload/);
  assert.match(formSource, /parseWatermark/);
  assert.match(detailSource, /confirmationDialog/);
  assert.match(detailSource, /role: \.destructive/);
  assert.match(mediaPickerSource, /import PhotosUI/);
  assert.match(mediaPickerSource, /import UIKit/);
  assert.match(mediaPickerSource, /struct MediaPicker: View/);
  assert.match(mediaPickerSource, /struct CameraPicker: UIViewControllerRepresentable/);
  assert.match(mediaPickerSource, /@MainActor\s+final class MediaUploadQueue: ObservableObject/);
  assert.match(mediaPickerSource, /func retryFailed\(\) async/);
  for (const source of [keychainSource, sessionSource, loginSource, changePasswordSource]) {
    assert.doesNotMatch(source, /fatalError\s*\(|\bTODO\b/);
  }
  for (const source of [
    appSource, rootSource, settingsSource, pointsStoreSource, mapSource, listSource, detailSource,
    formSource, mediaPickerSource
  ]) {
    assert.doesNotMatch(source, /fatalError\s*\(|\bTODO\b/);
  }

  const jsonByPath = new Map();
  for (const relativePath of requiredPaths.filter((item) => item.endsWith('Contents.json'))) {
    assert.doesNotThrow(() => {
      jsonByPath.set(
        relativePath,
        JSON.parse(fs.readFileSync(path.join(iosRoot, relativePath), 'utf8'))
      );
    });
  }
  const appIcon = jsonByPath.get(
    'HazardManagement/Resources/Assets.xcassets/AppIcon.appiconset/Contents.json'
  );
  assert.deepEqual(appIcon.images, [
    { filename: 'AppIcon-1024.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }
  ]);
  assert.deepEqual(appIcon.info, { author: 'xcode', version: 1 });
  assert.match(iosReadme, /xcodebuild -project HazardManagement\.xcodeproj/);
  assert.match(iosReadme, /iOS 17/);
  assert.match(iosReadme, /签名|Signing/);
  assert.match(iosReadme, /https:\/\/dt\.636096\.xyz:443/);
  assert.match(iosReadme, /HTTPS 443/);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'scripts', 'generate-ios-app-icon.js')));
});
