const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const adminSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');
const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');

test('admin log details expand acceptance workload changes into concrete numbers', () => {
    assert.match(adminSource, /function formatAcceptanceWorkloadChange\(from, to\)/);
    assert.match(adminSource, /if \(field === 'acceptance_workload'\)/);
    assert.match(adminSource, /formatAcceptanceWorkloadChange\(fromVal, toVal\)/);
    assert.match(adminSource, /acceptance_workload: '验收工作量'/);
});

test('acceptance workload labels come from the shared front-end config', () => {
    assert.match(adminSource, /function getAcceptanceWorkloadLabelMap\(\)/);
    assert.match(adminSource, /window\.AcceptanceWorkloadConfig/);
    assert.match(adminHtml, /js\/acceptance-workload\.js/);
});

test('acceptance workload diff renders only changed fields with old and new values', () => {
    // 只输出发生变化的字段，格式为 "标签: 旧值 → 新值"
    assert.match(adminSource, /if \(fromValue === toValue\) return;/);
    assert.match(adminSource, /parts\.push\(`\$\{labels\[key\] \|\| key\}: \$\{fromValue\} → \$\{toValue\}`\)/);
    assert.match(adminSource, /return parts\.length \? parts\.join\('; '\) : '无变化'/);
});
