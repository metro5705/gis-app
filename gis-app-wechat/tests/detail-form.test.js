/* Focused tests for the WeChat point detail & form pages.
 * No external libraries: Node's assert + vm-free page harness.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function installGlobals(app, wx) {
  global.getApp = () => app;
  global.wx = wx;
}

function makeApp(options) {
  const opts = options || {};
  return {
    globalData: {
      bootstrap: opts.bootstrap || makeBootstrap(),
      user: opts.user || { default_region: '城区', role: 'admin' },
      capabilities: opts.capabilities || { watermark_parse: true }
    },
    requireSession: () => true
  };
}

function makeBootstrap(overrides) {
  const base = {
    limits: {
      image_mb: 20,
      video_mb: 50,
      media_stage_counts: { before: 3, after: 3, acceptance: 9, rectification: 9 }
    },
    statuses: {
      construction_order: ['green', 'yellow', 'blue', 'temporary', 'red'],
      construction_labels: {
        green: '已完工', yellow: '待割接', blue: '待施工', temporary: '临时处理', red: '无法完工'
      },
      urgency_labels: { urgent: '建设派单', important: '维护派单', minor: '待派单' },
      acceptance_order: ['pending_acceptance', 'rectification_required', 'accepted'],
      acceptance_labels: {
        pending_acceptance: '待验收',
        rectification_required: '验收需整改',
        accepted: '验收通过'
      }
    },
    settings: { batches: ['第一批', '第二批'] },
    capabilities: { watermark_parse: true }
  };
  return Object.assign(base, overrides || {});
}

function makeWx() {
  const calls = {
    setNavigationBarTitle: [],
    showToast: [],
    showModal: [],
    showActionSheet: [],
    navigateTo: [],
    navigateBack: [],
    reLaunch: [],
    previewImage: [],
    openLocation: [],
    chooseMedia: [],
    getLocation: [],
    stopPullDownRefresh: []
  };
  const wx = {
    calls,
    onShowModal: null,
    onActionSheet: null,
    onChooseMedia: null,
    onGetLocation: null,
    setNavigationBarTitle(options) { calls.setNavigationBarTitle.push(options); },
    showToast(options) { calls.showToast.push(options); },
    showModal(options) {
      calls.showModal.push(options);
      if (wx.onShowModal) wx.onShowModal(options);
    },
    showActionSheet(options) {
      calls.showActionSheet.push(options);
      if (wx.onActionSheet) wx.onActionSheet(options);
    },
    navigateTo(options) { calls.navigateTo.push(options); },
    navigateBack(options) { calls.navigateBack.push(options); },
    reLaunch(options) { calls.reLaunch.push(options); },
    previewImage(options) { calls.previewImage.push(options); },
    openLocation(options) { calls.openLocation.push(options); },
    chooseMedia(options) {
      calls.chooseMedia.push(options);
      if (wx.onChooseMedia) wx.onChooseMedia(options);
    },
    getLocation(options) {
      calls.getLocation.push(options);
      if (wx.onGetLocation) wx.onGetLocation(options);
    },
    stopPullDownRefresh() { calls.stopPullDownRefresh.push(true); }
  };
  return wx;
}

function makeApi() {
  return {
    requests: [],
    uploads: [],
    created: [],
    downloads: [],
    handler: async () => ({}),
    uploadHandler: null,
    downloadHandler: null,
    createHandler: null,
    async request(requestPath, options) {
      const opts = options || {};
      this.requests.push({ path: requestPath, opts });
      return this.handler(requestPath, opts);
    },
    async upload(requestPath, filePath, name, formData) {
      const record = { path: requestPath, filePath, name, formData };
      this.uploads.push(record);
      if (this.uploadHandler) {
        return this.uploadHandler(requestPath, filePath, name, formData);
      }
      return { success: true };
    },
    async downloadMedia(filename) {
      this.downloads.push(filename);
      if (this.downloadHandler) return this.downloadHandler(filename);
      return `wxfile:///cache/${filename}`;
    },
    async createPoint(point, files) {
      this.created.push({ point, files });
      if (this.createHandler) return this.createHandler(point, files);
      return { id: 'created-point' };
    }
  };
}

function makePermissions(config) {
  const source = config || {};
  const modeConfig = mode => (source.can && source.can[mode]) || {};
  const fieldConfig = mode => source.fields || {};
  const mediaConfig = mode => (source.media && source.media[mode]) || {};
  return {
    can(mode, action) { return Boolean(modeConfig(mode)[action]); },
    writableFields(mode, action) {
      const fields = fieldConfig(mode);
      return Array.isArray(fields[action]) ? fields[action].slice() : [];
    },
    canMedia(mode, stage, action) {
      const media = mediaConfig(mode);
      const stages = media[action] || [];
      return stages.indexOf(stage) !== -1;
    },
    canUseMode() { return source.canUseMode !== false; }
  };
}

function assignPath(target, dataPath, value) {
  const parts = String(dataPath).replace(/\[(\d+)\]/g, '.$1').split('.');
  let node = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    if (node[part] === undefined || node[part] === null) {
      node[part] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    }
    node = node[part];
  }
  node[parts[parts.length - 1]] = value;
}

function instantiate(config) {
  const instance = {};
  Object.keys(config).forEach(key => {
    if (key !== 'data') instance[key] = config[key];
  });
  instance.data = JSON.parse(JSON.stringify(config.data || {}));
  instance.setData = function setData(updates, callback) {
    Object.keys(updates || {}).forEach(key => assignPath(this.data, key, updates[key]));
    if (typeof callback === 'function') callback();
  };
  return instance;
}

function loadPage(relativePath, state) {
  const absolute = path.join(MINI, relativePath);
  let captured = null;
  const previousPage = global.Page;
  global.Page = config => { captured = config; };
  const originalLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (/lib\/api(\.js)?$/.test(request)) return state.api;
    if (/lib\/permissions(\.js)?$/.test(request)) return state.permissions;
    return originalLoad.apply(this, arguments);
  };
  try {
    delete require.cache[absolute];
    require(absolute);
  } finally {
    Module._load = originalLoad;
    global.Page = previousPage;
  }
  if (!captured) throw new Error(`Page() was not called for ${relativePath}`);
  return instantiate(captured);
}

function makePoint(overrides) {
  return Object.assign({
    id: 'point-1',
    name: '测试点位',
    color: 'green',
    urgency: 'urgent',
    lng: 120.123456,
    lat: 30.654321,
    reporter: '张三',
    remark: '备注内容',
    acceptance_status: 'pending_acceptance',
    visible_in_acceptance: true,
    visible_in_construction: true,
    region: '城区',
    batch: '第一批',
    acceptance_issue: '',
    acceptance_workload: { fiber_splicing_core_count: 12 },
    before_images: [{ id: 'm1', filename: 'before-1.jpg', stage: 'before' }],
    after_images: [],
    acceptance_images: [],
    rectification_images: []
  }, overrides || {});
}

function requirementsError(canOverride) {
  const error = new Error('请在「整改后图片/视频」上传至少一个文件');
  error.status = 422;
  error.code = 'POINT_REQUIREMENTS_UNMET';
  error.missing = ['after'];
  error.canOverride = Boolean(canOverride);
  return error;
}

async function waitFor(predicate, label, timeout) {
  const limit = timeout || 1200;
  const startedAt = Date.now();
  while (Date.now() - startedAt < limit) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`timed out waiting for ${label}`);
}

const fullUpdateFields = [
  'name', 'color', 'urgency', 'lng', 'lat', 'reporter', 'remark', 'batch',
  'acceptance_status', 'acceptance_issue', 'acceptance_workload',
  'visible_in_acceptance', 'visible_in_construction', 'region'
];

// ---------------------------------------------------------------- detail

test('detail loads point, renders rows and respects read-only permissions', async () => {
  const api = makeApi();
  const point = makePoint();
  api.handler = async () => point;
  const wx = makeWx();
  const app = makeApp();
  installGlobals(app, wx);
  const permissions = makePermissions({ can: { construction: { update: false, delete: false } } });
  const page = loadPage('pages/detail/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'construction' });

  assert.strictEqual(page.data.point.name, '测试点位');
  assert.strictEqual(page.data.statusLabel, '已完工');
  assert.strictEqual(page.data.statusColor, '#4CAF50');
  assert.strictEqual(page.data.canEdit, false);
  assert.strictEqual(page.data.canDelete, false);
  assert.strictEqual(page.data.canEditProgress, false);
  assert.deepStrictEqual(page.data.actionItems, []);
  const coordinateRow = page.data.detailRows.find(row => row.label === '坐标');
  assert.strictEqual(coordinateRow.value, '30.654321, 120.123456');
  assert.strictEqual(page.data.mediaSections.length, 2);
  assert.strictEqual(page.data.mediaSections[0].count, 1);
  assert.strictEqual(page.data.mediaSections[0].canUpload, false);
  assert.strictEqual(page.data.mediaSections[0].showAdd, false);
  assert.strictEqual(
    wx.calls.setNavigationBarTitle[wx.calls.setNavigationBarTitle.length - 1].title,
    '测试点位'
  );

  page.onOpenMap();
  assert.deepStrictEqual(app.globalData.focusPoint, {
    id: 'point-1', latitude: 30.654321, longitude: 120.123456
  });
  assert.strictEqual(wx.calls.reLaunch[0].url, '/pages/home/index');
  page.onUnload();
});

test('detail offers edit/delete actions and keeps stage upload permissions', async () => {
  const api = makeApi();
  api.handler = async () => makePoint({ before_images: [] });
  const wx = makeWx();
  wx.onActionSheet = options => options.success({ tapIndex: 0 });
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { construction: { update: true, delete: true } },
    fields: { update: fullUpdateFields },
    media: { construction: { upload: ['before'], delete: ['before'] } }
  });
  const page = loadPage('pages/detail/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'construction' });

  assert.strictEqual(page.data.canEdit, true);
  assert.strictEqual(page.data.canDelete, true);
  assert.strictEqual(page.data.canEditProgress, true);
  assert.deepStrictEqual(page.data.actionItems.map(item => item.label), ['编辑点位', '删除点位']);
  assert.strictEqual(page.data.statusOptions.length, 5);
  assert.strictEqual(page.data.mediaSections[0].showAdd, true);
  assert.strictEqual(page.data.mediaSections[0].limit, 3);

  page.onActions();
  assert.strictEqual(wx.calls.navigateTo[0].url, '/pages/form/index?id=point-1&mode=construction');
  page.onUnload();
});

test('detail status change retries once with force_requirements after admin confirm', async () => {
  const api = makeApi();
  const point = makePoint({ color: 'blue' });
  let putCount = 0;
  api.handler = async (requestPath, opts) => {
    if (opts.method === 'PUT') {
      putCount += 1;
      if (putCount === 1) throw requirementsError(true);
      return makePoint({ color: 'green' });
    }
    return point;
  };
  const wx = makeWx();
  wx.onShowModal = options => options.success({ confirm: true });
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { construction: { update: true } },
    fields: { update: fullUpdateFields }
  });
  const page = loadPage('pages/detail/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'construction' });
  await page.updateProgress('green');
  await waitFor(() => putCount === 2, 'forced status PUT');

  const puts = api.requests.filter(entry => entry.opts.method === 'PUT');
  assert.strictEqual(puts.length, 2);
  assert.strictEqual(puts[0].opts.data.force_requirements, undefined);
  assert.strictEqual(puts[1].opts.data.force_requirements, true);
  assert.strictEqual(puts[1].opts.data.color, 'green');
  assert.strictEqual(puts[1].opts.data.view_mode, 'construction');
  assert.ok(wx.calls.showModal[0].content.indexOf('当前账号为管理员') !== -1);
  assert.strictEqual(wx.calls.showModal[0].confirmText, '强制保存');
  page.onUnload();
});

test('detail offers the shared quantities only after a successful cutover and can save zero materials alone', async () => {
  const api = makeApi();
  let point = makePoint({ color: 'blue', acceptance_workload: {} });
  api.handler = async (_, opts) => {
    if (opts.method === 'PUT') point = Object.assign({}, point, opts.data);
    return point;
  };
  installGlobals(makeApp(), makeWx());
  const permissions = makePermissions({ can: { construction: { update: true } }, fields: { update: fullUpdateFields } });
  const page = loadPage('pages/detail/index.js', { api, permissions });
  await page.onLoad({ id: 'point-1', mode: 'construction' });
  await page.updateProgress('yellow');
  assert.strictEqual(page.data.completionOpen, true);
  assert.strictEqual(page.data.completionMaterials.length, 20);
  assert.strictEqual(page.data.completionHasEntry, false);
  await page.saveCompletionQuantities();
  page.onCompletionInput({ currentTarget: { dataset: { group: 'materials', index: 0 } }, detail: { value: '0' } });
  await page.saveCompletionQuantities();
  assert.strictEqual(page.data.completionOpen, false);
  assert.deepStrictEqual(api.requests.filter(entry => entry.opts.method === 'PUT').map(entry => entry.opts.data), [
    { color: 'yellow', view_mode: 'construction' }, { construction_materials: { pole_7m: 0 } }
  ]);
  await page.updateProgress('green');
  assert.strictEqual(page.data.completionMaterials[0].value, '0');
  page.skipCompletionQuantities();
  assert.strictEqual(api.requests.filter(entry => entry.opts.method === 'PUT').length, 3);
});

test('detail saves the acceptance issue in construction without sending other point fields', async () => {
  const api = makeApi();
  let point = makePoint({ acceptance_status: 'rectification_required', acceptance_issue: '原问题' });
  api.handler = async (_, opts) => {
    if (opts.method === 'PUT') point = Object.assign({}, point, opts.data);
    return point;
  };
  installGlobals(makeApp(), makeWx());
  const permissions = makePermissions({ can: { construction: { update: true } }, fields: { update: fullUpdateFields } });
  const page = loadPage('pages/detail/index.js', { api, permissions });
  await page.onLoad({ id: 'point-1', mode: 'construction' });
  assert.strictEqual(page.data.canEditAcceptanceIssue, true);
  page.onAcceptanceIssueInput({ detail: { value: ' 复核接头盒 ' } });
  await page.saveAcceptanceIssue();
  const put = api.requests.find(entry => entry.opts.method === 'PUT');
  assert.strictEqual(put.requestPath || put.path, '/api/points/point-1/acceptance-issue?view_mode=construction');
  assert.deepStrictEqual(put.opts.data, { acceptance_issue: '复核接头盒' });
  assert.strictEqual(page.data.point.acceptance_issue, '复核接头盒');
  page.applyPoint(makePoint());
  assert.strictEqual(page.data.canEditAcceptanceIssue, false);
});

test('acceptance edit prefills materials and can clear them', async () => {
  const api = makeApi();
  api.handler = async () => makePoint({ construction_materials: { pole_7m: 0 } });
  installGlobals(makeApp(), makeWx());
  const permissions = makePermissions({ can: { acceptance: { update: true } }, fields: { update: fullUpdateFields } });
  const page = loadPage('pages/form/index.js', { api, permissions });
  await page.onLoad({ id: 'point-1', mode: 'acceptance' });
  assert.strictEqual(page.data.materialFields[0].value, '0');
  page.onMaterialInput({ currentTarget: { dataset: { index: 0 } }, detail: { value: '' } });
  await page.save(false);
  assert.deepStrictEqual(api.requests.find(entry => entry.opts.method === 'PUT').opts.data.construction_materials, {});
});

test('construction full edit waits for the quantities dialog before going back', async () => {
  const api = makeApi();
  const point = makePoint({ color: 'blue', acceptance_workload: { new_overhead_km: 1 }, construction_materials: { pole_7m: 2 } });
  api.handler = async (_, opts) => opts.method === 'PUT' ? Object.assign({}, point, opts.data) : point;
  const wx = makeWx();
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({ can: { construction: { update: true } }, fields: { update: fullUpdateFields } });
  const page = loadPage('pages/form/index.js', { api, permissions });
  await page.onLoad({ id: 'point-1', mode: 'construction' });
  page.onColorChange({ detail: { value: page.data.colorOptions.findIndex(option => option.value === 'yellow') } });
  await page.save(false);
  assert.strictEqual(page.data.completionOpen, true);
  assert.strictEqual(page.data.completionMaterials[0].value, '2');
  const writes = api.requests.filter(entry => entry.opts.method === 'PUT');
  assert.strictEqual(writes.length, 1);
  assert.strictEqual(writes[0].opts.data.acceptance_workload, undefined);
  assert.strictEqual(wx.calls.navigateBack.length, 0);
  page.skipCompletionQuantities();
  assert.strictEqual(wx.calls.navigateBack.length, 1);
});

test('detail shows requirement error without force when server says can_override false', async () => {
  const api = makeApi();
  let putCount = 0;
  api.handler = async (requestPath, opts) => {
    if (opts.method === 'PUT') {
      putCount += 1;
      throw requirementsError(false);
    }
    return makePoint({ color: 'blue' });
  };
  const wx = makeWx();
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { construction: { update: true } },
    fields: { update: fullUpdateFields }
  });
  const page = loadPage('pages/detail/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'construction' });
  await page.updateProgress('green');

  assert.strictEqual(putCount, 1);
  assert.strictEqual(wx.calls.showModal.length, 0);
  assert.ok(page.data.operationError.indexOf('整改后') !== -1);
  page.onUnload();
});

test('detail validates media size, uploads valid files and records queue state', async () => {
  const api = makeApi();
  api.handler = async () => makePoint({ before_images: [] });
  const wx = makeWx();
  wx.onChooseMedia = options => options.success({
    tempFiles: [
      { tempFilePath: 'wxfile:///big.jpg', size: 21 * 1024 * 1024, fileType: 'image' },
      { tempFilePath: 'wxfile:///ok.jpg', size: 2048, fileType: 'image' }
    ]
  });
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { construction: { update: true } },
    fields: { update: fullUpdateFields },
    media: { construction: { upload: ['before'], delete: ['before'] } }
  });
  const page = loadPage('pages/detail/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'construction' });
  page.onAddMedia({ currentTarget: { dataset: { stage: 'before' } } });

  assert.ok(page.data.operationError.indexOf('文件不能超过 20 MB') !== -1);
  await waitFor(() => page.data.uploadItems[0] && page.data.uploadItems[0].state === 'done', 'upload done');
  assert.strictEqual(api.uploads.length, 1);
  assert.strictEqual(api.uploads[0].path, '/api/points/point-1/images?view_mode=construction');
  assert.strictEqual(api.uploads[0].name, 'image');
  assert.strictEqual(api.uploads[0].formData.stage, 'before');
  assert.strictEqual(api.uploads[0].filePath, 'wxfile:///ok.jpg');
  page.onUnload();
});

test('detail keeps failed uploads visible and retries them', async () => {
  const api = makeApi();
  api.handler = async () => makePoint({ before_images: [] });
  let attempts = 0;
  api.uploadHandler = async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('网络中断');
    return { id: 'uploaded' };
  };
  const wx = makeWx();
  wx.onChooseMedia = options => options.success({
    tempFiles: [{ tempFilePath: 'wxfile:///retry.jpg', size: 2048, fileType: 'image' }]
  });
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    media: { construction: { upload: ['before'], delete: ['before'] } }
  });
  const page = loadPage('pages/detail/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'construction' });
  page.onAddMedia({ currentTarget: { dataset: { stage: 'before' } } });
  await waitFor(
    () => page.data.hasFailedUploads && page.data.uploadItems[0].state === 'failed',
    'failed upload state'
  );
  assert.strictEqual(page.data.uploadItems[0].stateText, '网络中断');

  page.onRetryUploads();
  await waitFor(() => page.data.uploadItems[0].state === 'done', 'retried upload');
  assert.strictEqual(attempts, 2);
  page.onUnload();
});

test('detail previews authenticated images/videos and deletes media', async () => {
  const api = makeApi();
  api.handler = async (requestPath, opts) => {
    if (opts.method === 'DELETE') return { success: true };
    return makePoint({
      before_images: [
        { id: 'm1', filename: 'a.jpg', stage: 'before' },
        { id: 'm2', filename: 'b.jpg', stage: 'before' }
      ],
      after_images: [{ id: 'v1', filename: 'clip.mp4', stage: 'after' }]
    });
  };
  api.downloadHandler = filename => `wxfile:///local/${filename}`;
  const wx = makeWx();
  wx.onShowModal = options => options.success({ confirm: true });
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    media: { construction: { upload: ['before'], delete: ['before', 'after'] } }
  });
  const page = loadPage('pages/detail/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'construction' });
  await waitFor(() => page.data.mediaSections[0].items[0].localPath !== '', 'image hydration');

  await page.onPreviewMedia({ currentTarget: { dataset: { stage: 'before', id: 'm2' } } });
  assert.strictEqual(wx.calls.previewImage.length, 1);
  assert.deepStrictEqual(
    wx.calls.previewImage[0].urls,
    ['wxfile:///local/a.jpg', 'wxfile:///local/b.jpg']
  );
  assert.strictEqual(wx.calls.previewImage[0].current, 'wxfile:///local/b.jpg');

  await page.onPreviewMedia({ currentTarget: { dataset: { stage: 'after', id: 'v1' } } });
  assert.strictEqual(page.data.videoVisible, true);
  assert.strictEqual(page.data.videoSrc, 'wxfile:///local/clip.mp4');

  page.onDeleteMedia({ currentTarget: { dataset: { stage: 'before', id: 'm1' } } });
  await waitFor(() => api.requests.some(entry => entry.opts.method === 'DELETE'), 'media delete');
  const deletion = api.requests.find(entry => entry.opts.method === 'DELETE');
  assert.strictEqual(deletion.path, '/api/points/point-1/images/m1?view_mode=construction');
  page.onUnload();
});

// ------------------------------------------------------------------ form

test('form creates a construction point with whitelisted fields and initial media', async () => {
  const api = makeApi();
  const wx = makeWx();
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { construction: { create: true } },
    fields: {
      create: [
        'name', 'lng', 'lat', 'color', 'reporter', 'remark', 'batch', 'urgency',
        'acceptance_status', 'acceptance_workload'
      ]
    },
    media: { construction: { upload: ['before'] } }
  });
  const page = loadPage('pages/form/index.js', { api, permissions });

  await page.onLoad({ mode: 'construction' });
  assert.strictEqual(page.data.isCreate, true);
  assert.strictEqual(page.data.canAction, true);
  assert.strictEqual(page.data.draft.region, '城区');
  assert.strictEqual(page.data.disabled.region, true);
  assert.strictEqual(page.data.canUploadBefore, true);
  assert.strictEqual(page.data.colorLabel, '待施工');
  assert.strictEqual(page.data.batchLabel, '未指定批次');

  page.onInput({ currentTarget: { dataset: { field: 'name' } }, detail: { value: '  新点位  ' } });
  page.onInput({ currentTarget: { dataset: { field: 'reporter' } }, detail: { value: '李四' } });
  page.onInput({ currentTarget: { dataset: { field: 'remark' } }, detail: { value: '备注' } });
  page.onLngInput({ detail: { value: '120.5' } });
  page.onLatInput({ detail: { value: '30.25' } });
  page.setData({
    pendingMedia: [{ path: 'wxfile:///before.jpg', type: 'image', size: 4096 }]
  });

  await page.save(false);

  assert.strictEqual(api.created.length, 1);
  const payload = api.created[0].point;
  assert.strictEqual(payload.name, '新点位');
  assert.strictEqual(payload.lng, 120.5);
  assert.strictEqual(payload.lat, 30.25);
  assert.strictEqual(payload.view_mode, 'construction');
  assert.strictEqual(payload.force_requirements, undefined);
  assert.strictEqual('region' in payload, false);
  assert.strictEqual('visible_in_acceptance' in payload, false);
  assert.deepStrictEqual(api.created[0].files, [
    { path: 'wxfile:///before.jpg', type: 'image', size: 4096 }
  ]);
  assert.strictEqual(wx.calls.navigateBack.length, 1);
  page.onUnload();
});

test('construction form picks a video as initial evidence', async () => {
  const api = makeApi();
  const wx = makeWx();
  wx.chooseMedia = options => {
    assert.deepStrictEqual(options.mediaType, ['video']);
    options.success({tempFiles:[{tempFilePath:'wxfile:///before.mp4',size:4096}]});
  };
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can:{construction:{create:true}}, fields:{create:['name','lng','lat','color']},
    media:{construction:{upload:['before']}}
  });
  const page = loadPage('pages/form/index.js', { api, permissions });
  await page.onLoad({ mode:'construction' });
  assert.strictEqual(page.data.canUploadBefore, true);
  page.onAddVideo();
  assert.deepStrictEqual(page.data.pendingMedia,[{path:'wxfile:///before.mp4',type:'video',size:4096}]);
  page.onUnload();
});

test('form blocks invalid workload and force-retries an acceptance update', async () => {
  const api = makeApi();
  const point = makePoint({
    acceptance_status: 'pending_acceptance',
    acceptance_workload: { fiber_splicing_core_count: 12 }
  });
  let putCount = 0;
  api.handler = async (requestPath, opts) => {
    if (opts.method === 'PUT') {
      putCount += 1;
      if (putCount === 1) throw requirementsError(true);
      return point;
    }
    return point;
  };
  const wx = makeWx();
  wx.onShowModal = options => options.success({ confirm: true });
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { acceptance: { update: true } },
    fields: { update: fullUpdateFields }
  });
  const page = loadPage('pages/form/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'acceptance' });
  assert.strictEqual(page.data.loading, false);
  assert.strictEqual(page.data.showWorkload, true);
  assert.strictEqual(page.data.draft.acceptance_status, 'pending_acceptance');
  assert.strictEqual(page.data.acceptanceLabel, '待验收');
  const workloadIndex = page.data.workloadFields
    .findIndex(field => field.key === 'fiber_splicing_core_count');
  assert.strictEqual(page.data.workloadFields[workloadIndex].value, '12');

  page.setData({ [`workloadFields[${workloadIndex}].value`]: '1.2345' });
  page.recomputeValidation();
  assert.ok(page.data.validationMessage.indexOf('工作量须为') !== -1);
  await page.save(false);
  assert.strictEqual(putCount, 0);

  page.setData({ [`workloadFields[${workloadIndex}].value`]: '12' });
  const zeroIndex = page.data.workloadFields
    .findIndex(field => field.key === 'new_overhead_km');
  page.setData({ [`workloadFields[${zeroIndex}].value`]: '0' });
  const acceptedIndex = page.data.acceptanceOptions.findIndex(option => option.value === 'accepted');
  page.onAcceptanceStatusChange({ detail: { value: String(acceptedIndex) } });
  await page.save(false);
  await waitFor(() => putCount === 2 && wx.calls.navigateBack.length === 1, 'forced form PUT');

  const puts = api.requests.filter(entry => entry.opts.method === 'PUT');
  assert.strictEqual(puts.length, 2);
  assert.strictEqual(puts[0].opts.data.acceptance_status, 'accepted');
  assert.deepStrictEqual(puts[0].opts.data.acceptance_workload, {
    new_overhead_km: 0,
    fiber_splicing_core_count: 12
  });
  assert.strictEqual(puts[1].opts.data.force_requirements, true);
  assert.strictEqual(wx.calls.navigateBack.length, 1);
  page.onUnload();
});

test('form create force-retries with force_requirements inside the point JSON', async () => {
  const api = makeApi();
  let attempts = 0;
  api.createHandler = async () => {
    attempts += 1;
    if (attempts === 1) throw requirementsError(true);
    return { id: 'created-point' };
  };
  const wx = makeWx();
  wx.onShowModal = options => options.success({ confirm: true });
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { construction: { create: true } },
    fields: { create: ['name', 'lng', 'lat', 'color', 'batch'] }
  });
  const page = loadPage('pages/form/index.js', { api, permissions });

  await page.onLoad({ mode: 'construction' });
  page.onInput({ currentTarget: { dataset: { field: 'name' } }, detail: { value: '无附件点位' } });
  page.onLngInput({ detail: { value: '120.1' } });
  page.onLatInput({ detail: { value: '30.1' } });
  await page.save(false);
  await waitFor(() => attempts === 2, 'forced create');

  assert.strictEqual(api.created.length, 2);
  assert.strictEqual(api.created[0].point.force_requirements, undefined);
  assert.strictEqual(api.created[1].point.force_requirements, true);
  assert.deepStrictEqual(api.created[1].files, []);
  assert.ok(wx.calls.showModal[0].content.indexOf('当前账号为管理员') !== -1);
  page.onUnload();
});

const watermarkPhoto = { path: 'wxfile:///watermark.jpg', type: 'image', size: 2048 };

async function makeWatermarkForm(uploadHandler) {
  const api = makeApi();
  api.uploadHandler = uploadHandler;
  const wx = makeWx();
  wx.onChooseMedia = options => options.success({
    tempFiles: [{ tempFilePath: watermarkPhoto.path, size: watermarkPhoto.size }]
  });
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { construction: { create: true } },
    fields: { create: ['name', 'lng', 'lat', 'color'] },
    media: { construction: { upload: ['before'] } }
  });
  const page = loadPage('pages/form/index.js', { api, permissions });

  await page.onLoad({ mode: 'construction' });
  return { page, api };
}

test('form watermark opts into partial OCR and still accepts the legacy full response', async () => {
  const { page, api } = await makeWatermarkForm(async () => ({
    success: true, name: '水印点', lng: 120.111111, lat: 30.222222
  }));
  page.onAddWatermark();
  await waitFor(() => !page.data.isParsingWatermark, 'watermark parsing');

  assert.strictEqual(page.data.draft.name, '水印点');
  assert.strictEqual(page.data.lngText, '120.111111');
  assert.strictEqual(page.data.latText, '30.222222');
  assert.deepStrictEqual(page.data.pendingMedia, [watermarkPhoto]);
  assert.deepStrictEqual(api.uploads, [{
    path: '/api/points/parse-watermark-image?view_mode=construction&partial=1',
    filePath: watermarkPhoto.path,
    name: 'image',
    formData: { view_mode: 'construction' }
  }]);
  page.onUnload();
});

test('name-only OCR preserves both coordinate fields and their GCJ conversion state', async () => {
  const { page } = await makeWatermarkForm(async () => ({
    data: { success: true, name: '  识别名称  ', lng: null }
  }));
  page.onLngInput({ detail: { value: '112.123456' } });
  page.onLatInput({ detail: { value: '25.123456' } });
  page.onToggleGcj({ detail: { value: true } });
  const previous = [page.data.lngText, page.data.latText];

  await page.parseWatermark(watermarkPhoto);

  assert.strictEqual(page.data.draft.name, '识别名称');
  assert.deepStrictEqual([page.data.lngText, page.data.latText], previous);
  assert.strictEqual(page.data.convertGcj, true);
  assert.deepStrictEqual(page.data.pendingMedia, [watermarkPhoto]);
  page.onToggleGcj({ detail: { value: false } });
  assert.deepStrictEqual([page.data.lngText, page.data.latText], ['112.123456', '25.123456']);
  page.onUnload();
});

test('coordinate-only OCR accepts zero and WGS84 decimal strings without changing the name', async () => {
  const { page } = await makeWatermarkForm(async () => ({ success: true, name: null, lng: '0', lat: -30.5 }));
  page.onInput({ currentTarget: { dataset: { field: 'name' } }, detail: { value: '手动名称' } });
  page.onLngInput({ detail: { value: '112.123456' } });
  page.onLatInput({ detail: { value: '25.123456' } });
  page.onToggleGcj({ detail: { value: true } });

  await page.parseWatermark(watermarkPhoto);

  assert.strictEqual(page.data.draft.name, '手动名称');
  assert.deepStrictEqual([page.data.lngText, page.data.latText], ['0.000000', '-30.500000']);
  assert.strictEqual(page.data.convertGcj, false);
  assert.deepStrictEqual(page.data.pendingMedia, [watermarkPhoto]);
  page.onUnload();
});

test('OCR never combines a single or malformed coordinate with an existing coordinate', async () => {
  for (const [lng, lat] of [[111, null], [' ', 0], [false, 30], ['0x70', 30], [181, 30], [111, -91]]) {
    const { page } = await makeWatermarkForm(async () => ({ success: true, name: '新名称', lng, lat }));
    page.onLngInput({ detail: { value: '112.123456' } });
    page.onLatInput({ detail: { value: '25.123456' } });

    await page.parseWatermark(watermarkPhoto);

    assert.strictEqual(page.data.draft.name, '新名称');
    assert.deepStrictEqual([page.data.lngText, page.data.latText], ['112.123456', '25.123456'], `${lng}, ${lat}`);
    assert.deepStrictEqual(page.data.pendingMedia, [watermarkPhoto]);
    page.onUnload();
  }
});

test('unrecognized OCR (422) leaves the draft editable and submits the selected photo as evidence', async () => {
  const { page, api } = await makeWatermarkForm(async () => {
    throw Object.assign(new Error('未识别到有效水印'), { status: 422 });
  });
  page.onInput({ currentTarget: { dataset: { field: 'name' } }, detail: { value: '现有名称' } });
  page.onLngInput({ detail: { value: '112.123456' } });

  page.onAddWatermark();
  await waitFor(() => !page.data.isParsingWatermark, 'watermark parsing');

  assert.strictEqual(page.data.draft.name, '现有名称');
  assert.deepStrictEqual([page.data.lngText, page.data.latText], ['112.123456', '']);
  assert.match(page.data.error, /手动填写/);
  assert.deepStrictEqual(page.data.pendingMedia, [watermarkPhoto]);
  assert.strictEqual(api.requests.length, 0, 'do not follow a QR/link');
  assert.strictEqual(api.uploads.length, 1);

  page.onInput({ currentTarget: { dataset: { field: 'name' } }, detail: { value: '改正名称' } });
  page.onLatInput({ detail: { value: '25.123456' } });
  await page.save(false);
  assert.deepStrictEqual(api.created[0].files, [watermarkPhoto]);
  assert.strictEqual(api.created[0].point.name, '改正名称');
  assert.strictEqual(api.created[0].point.lat, 25.123456);
  page.onUnload();
});

test('form edit preserves unlisted status/batch values as picker options', async () => {
  const api = makeApi();
  api.handler = async () => makePoint({
    acceptance_status: 'legacy_status',
    batch: '历史批次',
    region: '历史区域'
  });
  const wx = makeWx();
  installGlobals(makeApp(), wx);
  const permissions = makePermissions({
    can: { acceptance: { update: true } },
    fields: { update: fullUpdateFields }
  });
  const page = loadPage('pages/form/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'acceptance' });

  assert.ok(page.data.acceptanceOptions.some(option => option.value === 'legacy_status'));
  assert.ok(page.data.batchOptions.some(option => option.value === '历史批次'));
  assert.ok(page.data.regionOptions.indexOf('历史区域') !== -1);
  assert.strictEqual(page.data.regionPicker, true);
  page.onUnload();
});

// -------------------------------------------------------------- geo/static

test('detail hides upload affordances when server disables media_upload', async () => {
  const api = makeApi();
  api.handler = async () => makePoint({ before_images: [] });
  const wx = makeWx();
  const app = makeApp({
    bootstrap: makeBootstrap({ capabilities: { media_upload: false, watermark_parse: false } })
  });
  installGlobals(app, wx);
  const permissions = makePermissions({
    media: { construction: { upload: ['before'], delete: ['before'] } }
  });
  const page = loadPage('pages/detail/index.js', { api, permissions });

  await page.onLoad({ id: 'point-1', mode: 'construction' });

  assert.strictEqual(page.data.mediaSections[0].canUpload, false);
  assert.strictEqual(page.data.mediaSections[0].showAdd, false);
  page.onUnload();
});

test('detail refuses a mode the account cannot read', async () => {
  const api = makeApi();
  const wx = makeWx();
  installGlobals(makeApp(), wx);
  const page = loadPage('pages/detail/index.js', {
    api,
    permissions: makePermissions({ canUseMode: false })
  });

  await page.onLoad({ id: 'point-1', mode: 'acceptance' });

  assert.strictEqual(api.requests.length, 0);
  assert.strictEqual(page.data.error, '当前账号无权访问该模式');
  assert.strictEqual(page.data.loading, false);
  page.onUnload();
});

test('form converts GCJ-02 input to WGS84 and restores on toggle off', async () => {
  const coords = require(path.join(MINI, 'pages/shared/coords.js'));
  const api = makeApi();
  const wx = makeWx();
  installGlobals(makeApp(), wx);
  const page = loadPage('pages/form/index.js', {
    api,
    permissions: makePermissions({
      can: { construction: { create: true } },
      fields: { create: ['name', 'lng', 'lat', 'color'] }
    })
  });

  await page.onLoad({ mode: 'construction' });
  page.onLngInput({ detail: { value: '116.397428' } });
  page.onLatInput({ detail: { value: '39.90923' } });
  page.onToggleGcj({ detail: { value: true } });
  assert.strictEqual(page.data.convertGcj, true);

  const expected = coords.gcjToWgs(39.90923, 116.397428);
  assert.ok(Math.abs(Number(page.data.lngText) - expected.longitude) < 1e-6);
  assert.ok(Math.abs(Number(page.data.latText) - expected.latitude) < 1e-6);

  page.onToggleGcj({ detail: { value: false } });
  assert.strictEqual(page.data.convertGcj, false);
  assert.strictEqual(page.data.lngText, '116.397428');
  assert.strictEqual(page.data.latText, '39.90923');
  page.onUnload();
});

test('coordinate helpers convert WGS84 -> GCJ-02 and invert closely', () => {
  const coords = require(path.join(MINI, 'pages/shared/coords.js'));
  const wgs = { latitude: 39.90923, longitude: 116.397428 };
  const gcj = coords.wgsToGcj(wgs.latitude, wgs.longitude);
  assert.ok(Math.abs(gcj.longitude - wgs.longitude) > 0.001);
  assert.ok(Math.abs(gcj.latitude - wgs.latitude) > 0.001);
  const back = coords.gcjToWgs(gcj.latitude, gcj.longitude);
  assert.ok(Math.abs(back.latitude - wgs.latitude) < 0.0002);
  assert.ok(Math.abs(back.longitude - wgs.longitude) < 0.0002);
});

test('detail navigation converts WGS84 before wx.openLocation', async () => {
  const coords = require(path.join(MINI, 'pages/shared/coords.js'));
  const api = makeApi();
  const point = makePoint();
  api.handler = async () => point;
  const wx = makeWx();
  installGlobals(makeApp(), wx);
  const page = loadPage('pages/detail/index.js', {
    api,
    permissions: makePermissions({})
  });

  await page.onLoad({ id: 'point-1', mode: 'construction' });
  page.onNavigate();

  const expected = coords.wgsToGcj(point.lat, point.lng);
  assert.strictEqual(wx.calls.openLocation.length, 1);
  assert.ok(Math.abs(wx.calls.openLocation[0].latitude - expected.latitude) < 1e-9);
  assert.ok(Math.abs(wx.calls.openLocation[0].longitude - expected.longitude) < 1e-9);
  page.onUnload();
});

test('app.json registers the detail and form pages', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MINI, 'app.json'), 'utf8'));
  assert.ok(appJson.pages.indexOf('pages/detail/index') !== -1);
  assert.ok(appJson.pages.indexOf('pages/form/index') !== -1);
  assert.ok(fs.existsSync(path.join(MINI, 'pages/detail/index.json')));
  assert.ok(fs.existsSync(path.join(MINI, 'pages/form/index.json')));
});

test('all WXML bind handlers exist on their page configs', () => {
  const state = { api: makeApi(), permissions: makePermissions({}) };
  const detail = loadPage('pages/detail/index.js', state);
  const form = loadPage('pages/form/index.js', state);

  const pairs = [
    [detail, 'pages/detail/index.wxml'],
    [form, 'pages/form/index.wxml']
  ];
  pairs.forEach(([page, relative]) => {
    const wxml = fs.readFileSync(path.join(MINI, relative), 'utf8');
    const regex = /(?:bind|catch)(?:tap|input|change|submit|confirm)="([A-Za-z0-9_]+)"/g;
    let match = regex.exec(wxml);
    while (match) {
      assert.strictEqual(
        typeof page[match[1]],
        'function',
        `${relative} references missing handler ${match[1]}`
      );
      match = regex.exec(wxml);
    }
  });
});

// ------------------------------------------------------------------ runner

(async () => {
  let failed = 0;
  for (let i = 0; i < tests.length; i += 1) {
    const entry = tests[i];
    try {
      await entry.fn();
      console.log(`ok ${i + 1} - ${entry.name}`);
    } catch (error) {
      failed += 1;
      console.error(`not ok ${i + 1} - ${entry.name}`);
      console.error(error && error.stack ? error.stack : error);
    }
  }
  console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
  if (failed) process.exit(1);
})();
