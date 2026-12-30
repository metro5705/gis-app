const test = require('node:test');
const assert = require('node:assert/strict');

const { buildPointMediaExportColumns } = require('../lib/point-export-media');

test('fills missing media export cells with 空', () => {
    const result = buildPointMediaExportColumns([]);
    assert.deepEqual(result, {
        '整治前照片1': '空',
        '整治前照片2': '空',
        '整治前照片3': '空',
        '整治后照片1': '空',
        '整治后照片2': '空',
        '整治后照片3': '空'
    });
});

test('uses the first three filenames per stage in created order', () => {
    const result = buildPointMediaExportColumns([
        { stage: 'before', filename: 'before-1.jpg' },
        { stage: 'before', filename: 'before-2.jpg' },
        { stage: 'before', filename: 'before-3.mp4' },
        { stage: 'before', filename: 'before-4.jpg' },
        { stage: 'after', filename: 'after-1.jpg' }
    ]);

    assert.deepEqual(Object.keys(result), [
        '整治前照片1',
        '整治前照片2',
        '整治前照片3',
        '整治后照片1',
        '整治后照片2',
        '整治后照片3'
    ]);

    assert.equal(result['整治前照片1'], 'before-1.jpg');
    assert.equal(result['整治前照片2'], 'before-2.jpg');
    assert.equal(result['整治前照片3'], 'before-3.mp4');
    assert.equal(result['整治后照片1'], 'after-1.jpg');
    assert.equal(result['整治后照片2'], '空');
    assert.equal(result['整治后照片3'], '空');
});

test('includes acceptance media columns only when requested', () => {
    const withoutAcceptance = buildPointMediaExportColumns([
        { stage: 'acceptance', filename: 'accept-1.jpg' }
    ]);

    assert.equal(withoutAcceptance['验收照片1'], undefined);

    const withAcceptance = buildPointMediaExportColumns([
        { stage: 'acceptance', filename: 'accept-1.jpg' },
        { stage: 'acceptance', filename: 'accept-2.jpg' },
        { stage: 'acceptance', filename: 'accept-3.jpg' },
        { stage: 'acceptance', filename: 'accept-4.jpg' },
        { stage: 'acceptance', filename: 'accept-5.jpg' },
        { stage: 'acceptance', filename: 'accept-6.jpg' },
        { stage: 'acceptance', filename: 'accept-7.jpg' },
        { stage: 'acceptance', filename: 'accept-8.jpg' },
        { stage: 'acceptance', filename: 'accept-9.jpg' },
        { stage: 'acceptance', filename: 'accept-10.jpg' }
    ], { includeAcceptance: true });

    assert.equal(Object.keys(withAcceptance).filter(key => key.startsWith('验收照片')).length, 9);

    assert.equal(withAcceptance['验收照片1'], 'accept-1.jpg');
    assert.equal(withAcceptance['验收照片9'], 'accept-9.jpg');
    assert.equal(Object.keys(withAcceptance).includes('验收照片10'), false);
});

test('fills missing acceptance media cells with 空 when included', () => {
    const result = buildPointMediaExportColumns([], { includeAcceptance: true });

    assert.equal(result['验收照片1'], '空');
    assert.equal(result['验收照片9'], '空');
});

test('ignores unknown media stages instead of falling back to 整治前', () => {
    const result = buildPointMediaExportColumns([
        { stage: 'unexpected', filename: 'mystery.jpg' }
    ], { includeAcceptance: true });

    assert.deepEqual(result, {
        '整治前照片1': '空',
        '整治前照片2': '空',
        '整治前照片3': '空',
        '整治后照片1': '空',
        '整治后照片2': '空',
        '整治后照片3': '空',
        '验收照片1': '空',
        '验收照片2': '空',
        '验收照片3': '空',
        '验收照片4': '空',
        '验收照片5': '空',
        '验收照片6': '空',
        '验收照片7': '空',
        '验收照片8': '空',
        '验收照片9': '空',
        '验收问题整改照片1': '空',
        '验收问题整改照片2': '空',
        '验收问题整改照片3': '空',
        '验收问题整改照片4': '空',
        '验收问题整改照片5': '空',
        '验收问题整改照片6': '空',
        '验收问题整改照片7': '空',
        '验收问题整改照片8': '空',
        '验收问题整改照片9': '空'
    });
});
