const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const logsRoute = fs.readFileSync(path.join(__dirname, '..', 'routes', 'logs.js'), 'utf8');
const apiSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'api.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');
const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');

test('logs API supports keyword search across user, type and details', () => {
    assert.match(logsRoute, /function logMatchesSearch\(log, searchText\)/);
    assert.match(logsRoute, /const \{ page = 1, limit = 20, type, search \} = req\.query/);
    assert.match(logsRoute, /candidates\.filter\(log => logMatchesSearch\(log, searchText\)\)/);
    // 搜索时按展示文本（中文标签）匹配，并在内存过滤后分页
    assert.match(logsRoute, /formatLogTypeLabel\(log\.type\)/);
    assert.match(logsRoute, /records = matched\.slice\(skip, skip \+ pageSize\)/);
});

test('logs API client forwards the search keyword', () => {
    assert.match(apiSource, /async getLogs\(page = 1, limit = 50, type = '', search = ''\)/);
    assert.match(apiSource, /if \(search\) params\.append\('search', search\)/);
});

test('admin logs panel exposes a search box wired to the loader', () => {
    assert.match(adminHtml, /id="logSearchInput"/);
    assert.match(adminSource, /const search = searchInput \? searchInput\.value\.trim\(\) : ''/);
    assert.match(adminSource, /api\.getLogs\(requestedPage, LOGS_PAGE_SIZE, type, search\)/);
    assert.match(adminSource, /logSearchInput\.addEventListener\('input'/);
    assert.match(adminSource, /setTimeout\(\(\) => loadLogs\(1\), 300\)/);
});
