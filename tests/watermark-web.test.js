const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = (file) => fs.readFileSync(require('node:path').join(__dirname, '../public', file));

test('map offers a third 水印照片 option and loads its versioned script', () => {
    const html = read('index.html').toString();
    const options = html.match(/<select[^>]*id="modeToggleBtn"[^>]*>([\s\S]*?)<\/select>/)[1];
    assert.deepEqual([...options.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map(m => m.slice(1)),
        [['construction', '施工模式'], ['acceptance', '验收模式'], ['watermark', '水印照片']]);
    assert.match(html, /src="js\/watermark-map\.js\?v=[^"]+"/);
});

test('watermark pin is an exact copy, on a distinct asset path', () => {
    assert.deepEqual(read('assets/markers/pin_shuiying.svg'), read('assets/markers/pin_yellow.svg'));
});

test('watermark requests use owner and cursor filters, separate from hazard modes', async () => {
    const calls = [];
    const context = vm.createContext({
        window: {}, localStorage: { getItem: () => null }, URLSearchParams,
        calls
    });
    vm.runInContext(read('js/api.js').toString(), context);
    await vm.runInContext(`
        api.request = async (endpoint, options = {}) => calls.push([endpoint, options.method || 'GET']);
        (async () => {
            await api.getWatermarkOwners();
            await api.getWatermarkPoints('a&b');
            await api.getWatermarkPhotos('p/1', 'next=1');
            await api.deleteWatermarkPhoto('photo/1');
        })();
    `, context);
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
        ['/watermarks/owners', 'GET'], ['/watermarks/points?owner_id=a%26b', 'GET'],
        ['/watermarks/points/p%2F1/photos?limit=12&before=next%3D1', 'GET'], ['/watermarks/photos/photo%2F1', 'DELETE']
    ]);
});

test('a concurrent marker reload cannot discard photographer options', async () => {
    const owner = { value: '', addEventListener() {}, replaceChildren(...options) { this.options = options; } };
    const element = { addEventListener() {}, querySelector() { return this; } };
    const pendingOwners = Promise.withResolvers();
    const context = vm.createContext({
        document: { getElementById: id => id === 'watermarkOwner' ? owner : element },
        Option: class { constructor(text, value) { this.text = text; this.value = value; } },
        api: { getWatermarkOwners: () => pendingOwners.promise, getWatermarkPoints: async () => ({ points: [] }) }
    });
    vm.runInContext(read('js/watermark-map.js').toString(), context);
    const controller = vm.runInContext('createWatermarkMap({ api, getMap: () => null })', context);
    const startup = controller.load();
    await controller.load();
    pendingOwners.resolve({ owners: [{ id: 'owner', username: 'photographer' }] });
    await startup;
    assert.deepEqual(owner.options.map(option => option.value), ['', 'owner']);
    assert.equal(owner.disabled, false);
});
