const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
const adminJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');
const adminCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'admin.css'), 'utf8');
const apiJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'api.js'), 'utf8');

test('point management exposes an admin-only batch status button and modal', () => {
    assert.match(adminHtml, /id="batchStatusBtn"/);
    assert.match(adminHtml, /批量修改/);
    assert.match(adminHtml, /id="batchStatusModal"/);
    assert.match(adminHtml, /id="batchStatusProgressEnabled"/);
    assert.match(adminHtml, /id="batchStatusProgress"/);
    assert.match(adminHtml, /id="batchStatusUrgencyGroup"/);
    assert.match(adminHtml, /id="batchStatusUrgencyEnabled"/);
    assert.match(adminHtml, /id="batchStatusUrgency"/);
});

test('admin script hides batch status controls from non-admin users', () => {
    assert.match(adminJs, /function updateAdminOnlyPointActions/);
    assert.match(adminJs, /batchStatusBtn\.hidden = !currentUser \|\| currentUser\.role !== 'admin'/);
    assert.match(adminJs, /if \(!currentUser \|\| currentUser\.role !== 'admin'\)[\s\S]*openBatchStatusModal/);
});

test('batch status modal checkboxes default to opt-in updates', () => {
    assert.match(adminHtml, /<input type="checkbox" id="batchStatusProgressEnabled"/);
    assert.match(adminHtml, /<input type="checkbox" id="batchStatusUrgencyEnabled"/);
    assert.match(adminHtml, /<select id="batchStatusProgress" required disabled>/);
    assert.match(adminHtml, /<select id="batchStatusUrgency" required disabled>/);
    assert.match(adminHtml, /for="batchStatusProgressEnabled"[\s\S]*修改进度状态/);
    assert.match(adminHtml, /for="batchStatusUrgencyEnabled"[\s\S]*修改派单状态/);
    assert.doesNotMatch(adminHtml, /id="batchStatusProgressEnabled"[^>]*checked/);
    assert.doesNotMatch(adminHtml, /id="batchStatusUrgencyEnabled"[^>]*checked/);
    assert.match(adminJs, /batchStatusProgressEnabled'[\s\S]*\.checked = false/);
    assert.match(adminJs, /batchStatusUrgencyEnabled'[\s\S]*\.checked = false/);
    assert.match(adminJs, /function updateBatchStatusSelectDisabled/);
    assert.match(adminJs, /batchStatusProgress[\s\S]*\.disabled = !progressEnabled/);
    assert.match(adminJs, /batchStatusUrgency[\s\S]*\.disabled = !urgencyEnabled/);
    assert.match(adminJs, /batchStatusProgressEnabled'[\s\S]*addEventListener\('change', updateBatchStatusSelectDisabled\)/);
    assert.match(adminJs, /batchStatusUrgencyEnabled'[\s\S]*addEventListener\('change', updateBatchStatusSelectDisabled\)/);
});

test('batch status button follows selected point state and submit only sends checked statuses', () => {
    assert.match(adminJs, /const batchStatusBtn = document\.getElementById\('batchStatusBtn'\)/);
    assert.match(adminJs, /batchStatusBtn\.disabled = !hasSelectedPoints/);
    assert.match(adminJs, /const progressEnabled = [\s\S]*batchStatusProgressEnabled[\s\S]*\.checked/);
    assert.match(adminJs, /const urgencyEnabled = [\s\S]*batchStatusUrgencyEnabled[\s\S]*\.checked/);
    assert.match(adminJs, /if \(progressEnabled && acceptanceMode\)[\s\S]*statusUpdate\.acceptance_status = color/);
    assert.match(adminJs, /if \(progressEnabled && !acceptanceMode\)[\s\S]*statusUpdate\.color = color/);
    assert.match(adminJs, /if \(urgencyEnabled && !acceptanceMode\)[\s\S]*statusUpdate\.urgency = urgency/);
    assert.match(adminJs, /Object\.keys\(statusUpdate\)\.length === 0[\s\S]*请至少选择一项要修改的状态/);
    assert.match(adminJs, /api\.batchUpdatePointStatus\(ids,\s*statusUpdate\)/);
    assert.match(apiJs, /async batchUpdatePointStatus\(ids,\s*data = \{\}\)/);
    assert.match(apiJs, /\/points\/batch\/status/);
});

test('mobile point management hides the batch status action with other selection actions', () => {
    const mediaStart = adminCss.indexOf('@media (max-width: 768px)');
    const mobileBlock = adminCss.slice(
        mediaStart,
        adminCss.indexOf('#pointsPanel .panel-body', mediaStart)
    );
    assert.match(mobileBlock, /#batchStatusBtn/);
});
