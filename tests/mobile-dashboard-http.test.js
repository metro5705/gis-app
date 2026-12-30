'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const express = require('express');
const jwt = require('jsonwebtoken');
const Datastore = require('nedb-promises');

process.env.JWT_SECRET = 'test-only-mobile-dashboard-key';
const db = Object.fromEntries(['points', 'images', 'users', 'logs', 'settings', 'recycleBin']
    .map(key => [key, Datastore.create({ inMemoryOnly: true })]));
const dbModule = require.resolve('../db/database');
require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: db };

let server, base;
const bearer = userId => ({ Authorization: `Bearer ${jwt.sign({ userId }, process.env.JWT_SECRET)}` });
const get = (suffix = '', headers = {}, method = 'GET') => fetch(base + suffix, { headers, method });

test.before(async () => {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use('/mobile-dashboard', require('../routes/mobile-dashboard'));
    await db.users.insert([
        { _id: 'advanced', role: 'advanced', username: 'advanced', regions: ['宁远'], default_region: '宁远', must_change_password: false },
        { _id: 'normal', role: 'normal', username: 'normal', must_change_password: false },
        { _id: 'locked', role: 'admin', username: 'locked', must_change_password: true }
    ]);
    await db.points.insert([
        { name: '施工点', region: '宁远', visible_in_construction: true },
        { name: '验收点', region: '宁远', visible_in_construction: false, visible_in_acceptance: true },
        { name: '其他地域', region: '江华', visible_in_acceptance: true }
    ]);
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}/mobile-dashboard`;
});
test.after(async () => { if (server) await new Promise(resolve => server.close(resolve)); });

test('dashboard denies guests, normal roles and accounts that must change password', async () => {
    for (const suffix of ['', '/points']) {
        for (const [headers, status] of [[{}, 401], [bearer('normal'), 403], [bearer('locked'), 403]]) {
            const res = await get(suffix, headers);
            assert.equal(res.status, status);
            assert.equal(res.headers.get('cache-control'), 'private, no-store');
            assert.equal(res.headers.get('set-cookie'), null);
        }
    }
});

test('native entry serves the console charts and establishes a scoped, read-only session', async () => {
    const auth = bearer('advanced');
    const res = await get('', { ...auth, 'X-Forwarded-Proto': 'https' });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /<html[^>]+data-theme="light"/);
    assert.doesNotMatch(html, /localStorage|\/js\/api\.js/);
    assert.match(html, /dashboard-embed/);
    assert.match(html, /id="dashboardViewMode"/);
    assert.match(html, /id="dashboardDetailModal"/);
    assert.doesNotMatch(html, /id="pointsPanel"|id="settingsPanel"/);
    assert.ok(!html.includes(auth.Authorization.slice(7)));
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    const setCookie = res.headers.get('set-cookie');
    assert.match(setCookie, /Path=\/mobile-dashboard;.*HttpOnly; Secure; SameSite=Lax/);
    const headers = { Cookie: setCookie.split(';')[0] };
    for (const [mode, name] of [['construction', '施工点'], ['acceptance', '验收点']]) {
        const points = await get(`/points?view_mode=${mode}`, headers);
        assert.equal(points.status, 200);
        assert.equal(points.headers.get('cache-control'), 'private, no-store');
        assert.deepEqual((await points.json()).map(point => point.name), [name]);
    }
    assert.equal((await get('/points', headers, 'POST')).status, 404);
    assert.equal((await get('/points/export', headers)).status, 404);
    await db.users.update({ _id: 'advanced' }, { $inc: { tokenVersion: 1 } });
    assert.equal((await get('/points', headers)).status, 401);
});

test('embedded bootstrap renders both modes when WebView denies DOM storage', async () => {
    const listeners = {}, requests = [], themes = [];
    const element = () => ({style: {}, dataset: {}, classList: { remove() {} }, addEventListener(name, fn) { this[name] = fn; }, querySelector: () => element()});
    const nodes = new Map();
    const getElementById = id => { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); };
    const storage = { getItem() { throw new Error('WebView storage unavailable'); }, setItem() { throw new Error('WebView storage unavailable'); } };
    const context = vm.createContext({
        window: { addEventListener: (name, fn) => { listeners[name] = fn; } },
        document: {
            body: { classList: { contains: klass => klass === 'dashboard-embed' }, dataset: {acceptance: 'true', construction: 'true'} },
            documentElement: { setAttribute: (key, value) => { if (key === 'data-theme') themes.push(value); } },
            addEventListener: (name, fn) => { listeners[name] = fn; }, getElementById, querySelector: getElementById,
        },
        localStorage: storage, sessionStorage: storage, URLSearchParams,
        fetch: async url => { requests.push(url); return {ok: true, json: async () => []}; },
    });
    for (const file of ['view-mode.js', 'admin.js']) {
        vm.runInContext(fs.readFileSync(require.resolve(`../public/js/${file}`), 'utf8'), context);
    }
    await listeners.DOMContentLoaded();
    await getElementById('modeToggleBtn').click();
    listeners.pageshow();
    assert.deepEqual(requests, ['/mobile-dashboard/points?view_mode=construction', '/mobile-dashboard/points?view_mode=acceptance']);
    assert.equal(getElementById('dashboardEmbedStatus').textContent, '');
    assert.equal(getElementById('#dashboardPanel .panel-body').hidden, false);
    assert.ok(themes.length && themes.every(theme => theme === 'light'));
});
