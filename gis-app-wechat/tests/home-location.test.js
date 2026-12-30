const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const geo = require('../miniprogram/lib/geo.js');

const point = { id: 'business-point', name: '施工点位', lng: 111.94, lat: 25.58, color: 'blue' };
const firstFix = { longitude: 111.95, latitude: 25.60 };
const nextFix = { longitude: 111.97, latitude: 25.62 };
const currentFix = page => page.data.markers.find(marker => marker.label?.content === '我的位置');
const lastFix = page => page.data.markers.find(marker => marker.label?.content === '上次位置');
const center = page => ({ longitude: page.data.longitude, latitude: page.data.latitude });
const markerTap = marker => ({ detail: { markerId: marker.id } });
const selection = dataset => ({ currentTarget: { dataset } });

function harness(t, { deferStop = false } = {}) {
  const starts = [], stops = [], moves = [], routes = [], patches = [];
  const fixes = new Set(), errors = new Set();
  const pages = [];
  const store = {};
  const create = { enabled: true, fields: ['name', 'lng', 'lat', 'color'] };
  const app = {
    globalData: { capabilities: { construction: { read: true, create }, acceptance: { read: true, create } } },
    requireSession: () => true
  };
  const oldWx = global.wx, oldGetApp = global.getApp, oldPage = global.Page;
  global.getApp = () => app;
  global.wx = {
    startLocationUpdate(options) {
      const call = {
        type: options.type,
        success() { call.done = true; options.success(); },
        fail(error) { call.done = true; options.fail(error); }
      };
      starts.push(call);
    },
    stopLocationUpdate(options) {
      const call = { complete() { call.done = true; options.complete?.(); } };
      stops.push(call);
      if (!deferStop) call.complete();
    },
    onLocationChange: callback => fixes.add(callback),
    offLocationChange: callback => assert.ok(fixes.delete(callback), 'remove only the exact location callback'),
    onLocationChangeError: callback => errors.add(callback),
    offLocationChangeError: callback => assert.ok(errors.delete(callback), 'remove only the exact error callback'),
    getLocation: () => assert.fail('the home toggle must not call one-shot getLocation'),
    createMapContext: () => ({ moveToLocation: options => moves.push(options) }),
    getStorageSync: key => store[key],
    setStorageSync(key, value) { store[key] = value; },
    navigateTo({ url }) { routes.push({ url, listeners: fixes.size, stops: stops.length }); }
  };
  t.after(() => {
    try {
      for (const page of pages) if (!page._destroyed) page.onUnload();
      for (const call of starts) if (!call.done) call.fail({ errMsg: 'cancel' });
      for (const call of stops) if (!call.done) call.complete();
    } finally {
      global.wx = oldWx;
      global.getApp = oldGetApp;
    }
  });
  const originalLoad = Module._load;
  let config;
  try {
    global.Page = value => { config = value; };
    Module._load = function (request) {
      if (request === '../../lib/api') return { request: async () => [point] };
      return originalLoad.apply(this, arguments);
    };
    const pagePath = require.resolve('../miniprogram/pages/home/index.js');
    delete require.cache[pagePath];
    require(pagePath);
  } finally {
    Module._load = originalLoad;
    global.Page = oldPage;
  }
  async function openHome() {
    const page = { ...config, data: structuredClone(config.data) };
    page.setData = changes => {
      assert.ok(!page._destroyed, 'no state changes after unload');
      patches.push(changes);
      for (const [key, value] of Object.entries(changes)) {
        const marker = /^markers\[(\d+)\]$/.exec(key);
        if (marker) page.data.markers[Number(marker[1])] = value;
        else page.data[key] = value;
      }
    };
    pages.push(page);
    page.onLoad();
    page.onShow();
    page.onReady?.();
    await page.refresh();
    page.rebuildMarkers();
    return page;
  }
  return { app, openHome, starts, stops, fixes, errors, moves, routes, patches };
}

test('foreground toggle centers on the first valid GCJ-02 fix, then updates only its marker', async t => {
  const env = harness(t);
  const page = await env.openHome();
  const scale = page.data.scale;
  const pointMarker = page.data.markers[0];
  const mapped = geo.wgs84ToGcj02(point.lng, point.lat);
  assert.equal(pointMarker.longitude, mapped.lng);
  assert.equal(pointMarker.latitude, mapped.lat);
  assert.deepEqual(env.starts, []);
  assert.deepEqual(env.moves, [], 'opening the map does not invoke a location-authorized map API');

  page.locateMe();
  assert.equal(page.data.locationActive, true);
  assert.equal(env.starts.length, 1);
  assert.equal(env.starts[0].type, 'gcj02');
  assert.equal(env.fixes.size, 0, 'do not request listener permission before start succeeds');
  env.starts[0].success();
  const [receive] = env.fixes;
  const [receiveError] = env.errors;
  receive({ longitude: null, latitude: 25.60 });
  receive({ longitude: 111.95, latitude: 91 });
  assert.equal(currentFix(page), undefined);
  assert.deepEqual(env.moves, []);

  receive(firstFix);
  const markerId = currentFix(page).id;
  assert.notEqual(markerId, pointMarker.id);
  assert.deepEqual(center(page), firstFix);
  assert.equal(page.data.scale, scale);
  page.onMarkerTap(markerTap(currentFix(page)));
  assert.deepEqual(env.routes, [], 'the location marker is not a business point');

  page.rebuildMarkers();
  env.patches.length = 0;
  receive(nextFix);
  assert.deepEqual(center(page), firstFix);
  assert.equal(env.moves.length, 1);
  assert.equal(env.patches.length, 1);
  assert.match(Object.keys(env.patches[0]).join(','), /^markers\[\d+\]$/);
  assert.equal(currentFix(page).longitude, nextFix.longitude);
  assert.equal(currentFix(page).latitude, nextFix.latitude);
  assert.equal(currentFix(page).id, markerId);

  page.locateMe();
  assert.equal(page.data.locationActive, false);
  assert.equal(env.fixes.size, 0);
  assert.equal(env.errors.size, 0);
  assert.equal(env.stops.length, 1);
  const frozen = structuredClone(lastFix(page));
  assert.equal(frozen.id, markerId);
  assert.equal(frozen.longitude, nextFix.longitude);
  receive(firstFix);
  receiveError({ errMsg: 'auth deny' });
  assert.deepEqual(lastFix(page), frozen);
  assert.equal(page.data.errorMessage, '');

  page.locateMe();
  assert.equal(env.starts.length, 2);
  assert.deepEqual(lastFix(page), frozen, 'waiting for a new fix does not relabel the previous one');
  env.starts[1].success();
  receive(firstFix);
  assert.deepEqual(lastFix(page), frozen, 'an old callback cannot write into the new session');
  [...env.fixes][0](nextFix);
  assert.deepEqual(center(page), nextFix);
  assert.equal(currentFix(page).id, markerId);
  assert.equal(env.moves.length, 2);
});

test('canceling a pending start never registers its listeners or races a requested restart', async t => {
  const env = harness(t, { deferStop: true });
  const page = await env.openHome();
  page.locateMe();
  page.locateMe();
  page.locateMe();
  assert.equal(env.starts.length, 1);
  env.starts[0].success();
  assert.equal(env.fixes.size, 0);
  assert.equal(env.errors.size, 0);
  assert.equal(env.stops.length, 1);
  assert.equal(env.starts.length, 1, 'the next start waits for native stop to finish');
  env.stops[0].complete();
  assert.equal(env.starts.length, 2);
  env.starts[1].success();
  [...env.fixes][0](firstFix);
  assert.deepEqual(center(page), firstFix);
});

test('a hidden page cancels a queued restart and never re-prompts on return', async t => {
  const env = harness(t, { deferStop: true });
  const page = await env.openHome();
  page.locateMe();
  page.locateMe();
  page.locateMe();
  page.onHide();
  env.starts[0].success();
  env.stops[0].complete();
  page.locateMe();
  assert.equal(env.starts.length, 1);
  assert.equal(env.fixes.size, 0);
  assert.equal(page.data.locationActive, false);
  env.app.globalData.focusPoint = { lng: point.lng, lat: point.lat };
  page.onShow();
  assert.equal(env.starts.length, 1);
  assert.deepEqual(env.moves, [], 'returning and focusing a stored point needs no personal-location API');
  assert.equal(page.data.longitude, geo.wgs84ToGcj02(point.lng, point.lat).lng);
});

test('an unloaded home does not stop or mutate its replacement page stream', async t => {
  const env = harness(t, { deferStop: true });
  const oldHome = await env.openHome();
  oldHome.locateMe();
  oldHome.onUnload();
  const newHome = await env.openHome();
  newHome.locateMe();
  assert.equal(env.starts.length, 1);
  env.starts[0].success();
  assert.equal(env.fixes.size, 0);
  env.stops[0].complete();
  assert.equal(env.starts.length, 2);
  env.starts[1].success();
  [...env.fixes][0](firstFix);
  assert.deepEqual(center(newHome), firstFix);
  assert.equal(env.stops.length, 1);
});

test('location denial and stream failure reset the toggle without requesting authorization again', async t => {
  const env = harness(t);
  const page = await env.openHome();
  page.locateMe();
  env.starts[0].fail({ errMsg: 'startLocationUpdate:fail auth deny', errno: 103 });
  assert.match(page.data.errorMessage, /小程序设置.*位置信息/);
  assert.equal(page.data.locationActive, false);
  assert.equal(env.fixes.size, 0);

  page.locateMe();
  page.locateMe();
  env.starts[1].fail({ errMsg: 'late privacy denial', errno: 104 });
  assert.doesNotMatch(page.data.errorMessage, /隐私/);
  assert.equal(env.starts.length, 2);

  page.locateMe();
  env.starts[2].fail({ errno: 104 });
  assert.match(page.data.errorMessage, /隐私/);
  assert.equal(page.data.locationActive, false);

  page.locateMe();
  env.starts[3].success();
  [...env.fixes][0](firstFix);
  [...env.errors][0]({ errCode: 2 });
  assert.equal(page.data.locationActive, false);
  assert.equal(env.fixes.size, 0);
  assert.equal(env.errors.size, 0);
  assert.equal(env.stops.length, 1);
  assert.equal(env.starts.length, 4);
  assert.equal(lastFix(page).longitude, firstFix.longitude);
});

const lifecycle = [
  ['switch to list', page => page.switchTab(selection({ view: 'list' }))],
  ['change mode', page => page.changeMode(selection({ mode: 'acceptance' }))],
  ['open settings', page => page.openSettings(), '/pages/settings/index'],
  ['open form', page => page.createPoint(), '/pages/form/index?mode=construction'],
  ['open point', page => page.onMarkerTap(markerTap(page.data.markers[0])), '/pages/detail/index?id=business-point&mode=construction'],
  ['hide', page => page.onHide()],
  ['unload', page => page.onUnload()]
];

test('map view, mode, and route boundaries stop foreground location', async t => {
  for (const [event, leave, url] of lifecycle) {
    await t.test(event, async sub => {
      const env = harness(sub);
      const page = await env.openHome();
      page.locateMe();
      env.starts[0].success();
      const [receive] = env.fixes;
      receive(firstFix);
      leave(page);
      receive(nextFix);
      assert.equal(env.fixes.size, 0);
      assert.equal(env.errors.size, 0);
      assert.equal(env.stops.length, 1);
      assert.deepEqual(center(page), firstFix);
      if (!page._destroyed) assert.equal(lastFix(page).longitude, firstFix.longitude);
      if (url) assert.deepEqual(env.routes, [{ url, listeners: 0, stops: 1 }]);
    });
  }
});
