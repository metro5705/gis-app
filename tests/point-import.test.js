const test = require('node:test');
const assert = require('node:assert/strict');

const { ACCEPTANCE_WORKLOAD_FIELDS } = require('../lib/acceptance-workload');
const {
    getImportedAcceptanceStatus,
    buildAcceptanceWorkloadFromImport,
    buildAcceptanceImportFields
} = require('../lib/point-import');

test('maps imported acceptance progress labels to acceptance status values', () => {
    assert.equal(getImportedAcceptanceStatus({ progress: '验收需整改' }), 'rectification_required');
    assert.equal(getImportedAcceptanceStatus({ 进度: '验收通过' }), 'accepted');
    assert.equal(getImportedAcceptanceStatus({ acceptance_status: 'pending_acceptance' }), 'pending_acceptance');
    assert.equal(getImportedAcceptanceStatus({}), 'pending_acceptance');
});

test('imports acceptance workload by field label and machine key', () => {
    const [first, second] = ACCEPTANCE_WORKLOAD_FIELDS;
    const workload = buildAcceptanceWorkloadFromImport({
        [first.label]: '12.345',
        [second.key]: 2
    });

    assert.deepEqual(workload, {
        [first.key]: 12.345,
        [second.key]: 2
    });
});

test('imports acceptance workload from nested object and ignores blank cells', () => {
    const [first, second] = ACCEPTANCE_WORKLOAD_FIELDS;
    const workload = buildAcceptanceWorkloadFromImport({
        acceptance_workload: {
            [first.key]: '0',
            [second.key]: ''
        }
    });

    assert.deepEqual(workload, {
        [first.key]: 0
    });
});

test('buildAcceptanceImportFields returns status and workload together', () => {
    const [first] = ACCEPTANCE_WORKLOAD_FIELDS;
    assert.deepEqual(buildAcceptanceImportFields({
        进度: '验收需整改',
        [first.label]: '1.25'
    }), {
        acceptance_status: 'rectification_required',
        acceptance_workload: {
            [first.key]: 1.25
        },
        batch: '',
        acceptance_issue: ''
    });
});

test('buildAcceptanceImportFields reads batch and acceptance issue columns', () => {
    assert.deepEqual(buildAcceptanceImportFields({
        进度: '验收需整改',
        批次: '一期',
        验收问题: '杆路倾斜需整改'
    }), {
        acceptance_status: 'rectification_required',
        acceptance_workload: {},
        batch: '一期',
        acceptance_issue: '杆路倾斜需整改'
    });
});

