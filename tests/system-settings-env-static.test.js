const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'lib', 'system-settings.js'),
    'utf8'
);

test('Amap Web credentials are read from environment variables', () => {
    assert.match(source, /process\.env\.AMAP_WEB_KEY/);
    assert.match(source, /process\.env\.AMAP_WEB_SECURITY_CODE/);
    assert.doesNotMatch(source, /\*\*\*REMOVED\*\*\*/);
    assert.doesNotMatch(
        source,
        /const\s+DEFAULT_AMAP_(?:KEY|SECURITY_CODE)\s*=\s*['"][A-Za-z0-9_-]{20,}['"]/
    );
});
