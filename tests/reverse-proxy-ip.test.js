const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');

const projectRoot = path.join(__dirname, '..');

async function withProxyAwareServer(run) {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.get('/ip', (req, res) => res.json({ ip: req.ip }));

    const server = await new Promise((resolve, reject) => {
        const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
        listeningServer.on('error', reject);
    });

    try {
        const { port } = server.address();
        await run(`http://127.0.0.1:${port}`);
    } finally {
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
}

test('server only trusts client IP headers from the local reverse proxy', () => {
    const serverSource = fs.readFileSync(path.join(projectRoot, 'server.js'), 'utf8');
    assert.match(serverSource, /app\.set\('trust proxy', 'loopback'\)/);
});

test('Express resolves the forwarded client address through local Nginx', async () => {
    await withProxyAwareServer(async baseUrl => {
        const response = await fetch(`${baseUrl}/ip`, {
            headers: { 'X-Forwarded-For': '198.51.100.42' }
        });

        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { ip: '198.51.100.42' });
    });
});

test('only the login audit log records the proxy-resolved request IP', () => {
    const authSource = fs.readFileSync(path.join(projectRoot, 'routes', 'auth.js'), 'utf8');
    const pointSource = fs.readFileSync(path.join(projectRoot, 'routes', 'points.js'), 'utf8');
    const settingsSource = fs.readFileSync(path.join(projectRoot, 'routes', 'settings.js'), 'utf8');

    // 仅登录操作记录 IP，其它操作不记录 IP
    assert.equal((authSource.match(/ip:\s*req\.ip/g) || []).length, 1);
    assert.equal((pointSource.match(/ip:\s*req\.ip/g) || []).length, 0);
    assert.equal((settingsSource.match(/ip:\s*req\.ip/g) || []).length, 0);

    // 登录操作额外记录操作系统与浏览器版本
    assert.match(authSource, /parseUserAgent\(req\.headers\['user-agent'\]\)/);
    assert.match(authSource, /os:\s*uaInfo\.os/);
    assert.match(authSource, /browser:\s*uaInfo\.browser/);
});
