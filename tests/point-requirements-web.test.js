const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const apiSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'api.js'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');

function createApiHarness(responder) {
    const calls = [];
    const localStorage = {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {}
    };
    const context = {
        console,
        URLSearchParams,
        FormData,
        Blob,
        File,
        Response,
        localStorage,
        window: { localStorage },
        fetch: async (url, options = {}) => {
            calls.push({ url, options });
            return responder(url, options, calls.length - 1);
        }
    };
    vm.createContext(context);
    vm.runInContext(
        `${apiSource}\nthis.__ApiClient = ApiClient; this.__ApiError = ApiError; this.__PointRequirements = PointRequirements;`,
        context
    );
    const client = new context.__ApiClient();
    return { client, calls, context, PointRequirements: context.__PointRequirements };
}

function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

const requirementErrorBody = {
    error: '缺少整改前图片/视频',
    code: 'POINT_REQUIREMENTS_UNMET',
    can_override: true,
    missing: [{ stage: 'before' }]
};

test('createPoint posts point and repeated before_media together as multipart with strict force flag', async () => {
    const harness = createApiHarness(() => jsonResponse({ id: 'point-1' }, 201));
    const fileA = new File(['a'], 'before-a.jpg', { type: 'image/jpeg' });
    const fileB = new File(['b'], 'before-b.mp4', { type: 'video/mp4' });

    const result = await harness.client.createPoint(
        { name: '点位 A', color: 'blue' },
        { beforeMedia: [fileA, fileB], forceRequirements: true }
    );

    assert.deepEqual(result, { id: 'point-1' });
    assert.equal(harness.calls.length, 1);
    const [{ url, options }] = harness.calls;
    assert.equal(url, '/api/points');
    assert.equal(options.method, 'POST');
    assert.ok(options.body instanceof FormData);
    assert.equal(options.headers['Content-Type'], undefined);

    const point = JSON.parse(options.body.get('point'));
    assert.equal(point.name, '点位 A');
    assert.equal(point.view_mode, 'construction');
    assert.equal(point.force_requirements, true);

    const uploaded = options.body.getAll('before_media');
    assert.equal(uploaded.length, 2);
    assert.deepEqual(uploaded.map(file => file.name), ['before-a.jpg', 'before-b.mp4']);
});

test('createPoint without media still uses JSON and does not send a force flag by default', async () => {
    const harness = createApiHarness(() => jsonResponse({ id: 'point-2' }, 201));

    await harness.client.createPoint({ name: '点位 B', color: 'green' });

    const [{ options }] = harness.calls;
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(typeof options.body, 'string');
    const payload = JSON.parse(options.body);
    assert.equal(payload.name, '点位 B');
    assert.equal(payload.view_mode, 'construction');
    assert.equal(Object.prototype.hasOwnProperty.call(payload, 'force_requirements'), false);
});

test('createPoint plain JSON supports the post-prompt force override without media', async () => {
    const harness = createApiHarness(() => jsonResponse({ id: 'point-3' }, 201));

    await harness.client.createPoint(
        { name: '点位 C', color: 'green', force_requirements: true },
        { forceRequirements: true }
    );

    const [{ options }] = harness.calls;
    assert.equal(options.body instanceof FormData, false);
    const payload = JSON.parse(options.body);
    assert.equal(payload.force_requirements, true);
});

test('422 requirement errors preserve code, can_override and missing for UI decisions', async () => {
    const harness = createApiHarness(() => jsonResponse(requirementErrorBody, 422));

    await assert.rejects(
        harness.client.updatePoint('point-1', { color: 'green' }),
        error => {
            assert.ok(error instanceof harness.context.__ApiError);
            assert.equal(error.status, 422);
            assert.equal(error.code, 'POINT_REQUIREMENTS_UNMET');
            assert.equal(error.isPointRequirementsUnmet, true);
            assert.equal(error.canOverride, true);
            assert.deepEqual(error.missing, [{ stage: 'before' }]);
            assert.equal(error.message, '缺少整改前图片/视频');
            return true;
        }
    );

    const unmet = { code: 'POINT_REQUIREMENTS_UNMET', data: { code: 'POINT_REQUIREMENTS_UNMET' } };
    assert.equal(harness.PointRequirements.isUnmet(unmet), true);
    assert.equal(harness.PointRequirements.canOverride(unmet), false);
    assert.equal(
        harness.PointRequirements.describeMissing([{ stage: 'before' }, { stage: 'acceptance_workload' }]),
        '缺少整改前图片/视频；缺少验收工作量'
    );
    assert.equal(
        harness.PointRequirements.describeMissing(['before', 'acceptance_workload']),
        '整改前图片/视频；验收工作量'
    );
    assert.match(
        harness.PointRequirements.buildConfirmMessage({
            message: '缺少整改前图片/视频',
            missing: [{ stage: 'before' }]
        }),
        /是否继续/
    );
});

test('non-overridable 422 is not treated as an override permission', async () => {
    const harness = createApiHarness(() => jsonResponse({ ...requirementErrorBody, can_override: false }, 422));

    await assert.rejects(
        harness.client.createPoint({ name: '点位 C', color: 'green' }),
        error => {
            assert.equal(harness.PointRequirements.canOverride(error), false);
            return true;
        }
    );
});

test('update, batch status and import send top-level strictly boolean force_requirements only when requested', async () => {
    const harness = createApiHarness(() => jsonResponse({ success: true, updated_count: 1, imported_count: 1 }));

    await harness.client.updatePoint('point-1', { color: 'green' }, { forceRequirements: true });
    await harness.client.batchUpdatePointStatus(['point-1'], { color: 'green', force_requirements: true });
    await harness.client.importPoints([{ name: '点位 D' }], { forceRequirements: true });

    const updatePayload = JSON.parse(harness.calls[0].options.body);
    assert.equal(updatePayload.force_requirements, true);
    assert.equal(updatePayload.view_mode, 'construction');

    const batchPayload = JSON.parse(harness.calls[1].options.body);
    assert.equal(batchPayload.force_requirements, true);
    assert.deepEqual(batchPayload.ids, ['point-1']);
    assert.match(harness.calls[1].url, /\/api\/points\/batch\/status\?view_mode=construction/);

    const importPayload = JSON.parse(harness.calls[2].options.body);
    assert.equal(importPayload.force_requirements, true);
    assert.equal(importPayload.view_mode, 'construction');
});

test('map submit uploads pending stage media before PUT and sends before media with create', () => {
    const submitStart = appSource.indexOf('async function handlePointSubmit()');
    const submitEnd = appSource.indexOf('// Handle delete point', submitStart);
    const submitSource = appSource.slice(submitStart, submitEnd);

    const editUploadIndex = submitSource.indexOf('await uploadPendingMediaEntries(allPendingFiles, targetPointId)');
    const editPutIndex = submitSource.indexOf('api.updatePoint(currentPointId, pointData, { forceRequirements })');
    assert.ok(editUploadIndex > -1, 'edit path should upload pending media explicitly');
    assert.ok(editPutIndex > -1, 'edit path should PUT through the requirement override helper');
    assert.ok(editUploadIndex < editPutIndex, 'pending stage media must be uploaded before PUT');

    assert.match(submitSource, /api\.createPoint\(pointData,\s*\{[\s\S]*?beforeMedia: beforeMediaFiles[\s\S]*?forceRequirements/);
    assert.match(submitSource, /const bundleBeforeMedia = !isAcceptanceMode\(\)/);
    assert.match(submitSource, /pendingMediaFiles\.before = \[\]/);
    assert.match(
        submitSource,
        /const remainingPendingEntries = allPendingFiles\.filter\(\s*entry => !\(bundleBeforeMedia && entry\.stage === 'before'\)/
    );
    assert.doesNotMatch(
        submitSource,
        /await api\.uploadImage\(targetPointId, file, mediaEntry\.stage\)/,
        'create must not upload before media again after POST'
    );
});

test('detail progress select confirms override, retries once and rolls back on cancel/failure', () => {
    const start = appSource.indexOf('function renderDetailProgressControl(');
    const end = appSource.indexOf('function renderDetailBatchControl(', start);
    const source = appSource.slice(start, end);

    assert.match(source, /requestPointWriteWithRequirementOverride/);
    assert.match(appSource, /\{ color: nextValue \}\)/);
    assert.match(source, /select\.value = previousValue/);
    assert.match(source, /if \(!isRequirementErrorHandled\(err\)\)/);
    assert.match(source, /showToast\('更新进度失败:/);
});

test('requirement override helper retries only when approved and never retries non-overridable errors', async () => {
    const start = appSource.indexOf('function markRequirementErrorHandled');
    const end = appSource.indexOf('function recordUploadedEditMedia', start);
    const helperSource = appSource.slice(start, end);
    const toasts = [];
    let confirmAnswer = true;
    const context = {
        PointRequirements: {
            isUnmet: error => error && error.code === 'POINT_REQUIREMENTS_UNMET',
            canOverride: error => !!(error && error.code === 'POINT_REQUIREMENTS_UNMET' && error.canOverride === true),
            formatError: error => `${error.message}（缺项：整改前图片/视频）`,
            buildConfirmMessage: error => `${error.message}\n是否继续？`
        },
        window: { confirm: () => confirmAnswer },
        showToast: (message, type) => toasts.push({ message, type })
    };
    vm.createContext(context);
    vm.runInContext(`${helperSource}\nthis.__run = requestPointWriteWithRequirementOverride;`, context);
    const run = context.__run;

    const calls = [];
    const retried = await run(force => {
        calls.push(force);
        if (calls.length === 1) {
            const error = new Error('缺少整改前图片/视频');
            error.code = 'POINT_REQUIREMENTS_UNMET';
            error.canOverride = true;
            throw error;
        }
        return { ok: true };
    }, { hasPendingFiles: true });
    assert.deepEqual(calls, [false, true]);
    assert.deepEqual(retried, { ok: true });

    confirmAnswer = false;
    const cancelledCalls = [];
    await assert.rejects(
        run(force => {
            cancelledCalls.push(force);
            const error = new Error('缺少整改前图片/视频');
            error.code = 'POINT_REQUIREMENTS_UNMET';
            error.canOverride = true;
            throw error;
        }, { hasPendingFiles: true }),
        error => error.requirementsHandled === true
    );
    assert.deepEqual(cancelledCalls, [false]);
    assert.equal(toasts.at(-1).type, 'info');

    const deniedCalls = [];
    await assert.rejects(
        run(force => {
            deniedCalls.push(force);
            const error = new Error('缺少整改前图片/视频');
            error.code = 'POINT_REQUIREMENTS_UNMET';
            error.canOverride = false;
            throw error;
        }),
        error => error.requirementsHandled === true
    );
    assert.deepEqual(deniedCalls, [false], 'non-overridable 422 must never retry');
    assert.match(toasts.at(-1).message, /请先上传对应阶段/);
});

test('admin batch status and construction import prompt admins, retry with force, and reject other users', () => {
    const batchStart = adminSource.indexOf('async function handleBatchStatusSubmit()');
    const batchEnd = adminSource.indexOf('async function handleBatchDelete()', batchStart);
    const batchSource = adminSource.slice(batchStart, batchEnd);
    assert.match(batchSource, /PointRequirements\.isUnmet\(err\)/);
    assert.match(batchSource, /PointRequirements\.canOverride\(err\)/);
    assert.match(batchSource, /window\.confirm|confirm\(/);
    assert.match(batchSource, /api\.batchUpdatePointStatus\(ids, \{ \.\.\.statusUpdate, force_requirements: true \}\)/);
    assert.match(batchSource, /return;/);

    const importStart = adminSource.indexOf('async function handleImport(file)');
    const importEnd = adminSource.indexOf('async function handleExport(', importStart);
    const importSource = adminSource.slice(importStart, importEnd);
    assert.match(importSource, /!PointRequirements\.isUnmet\(err\)/);
    assert.match(importSource, /isAcceptanceMode\(\)/);
    assert.match(importSource, /currentUser\.role === 'admin'/);
    assert.match(importSource, /api\.importPoints\(pointsToImport, \{ forceRequirements: true \}\)/);
    assert.match(importSource, /强制导入后，新建点位将不包含任何图片\/视频附件/);
    assert.doesNotMatch(importSource, /删除失败/);
});
