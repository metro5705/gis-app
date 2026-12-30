const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const scope = require('../public/js/admin-table-resize.js');
const SCRIPT = fs.readFileSync(path.join(__dirname, '../public/js/admin-table-resize.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '../public/css/admin-table-resize.css'), 'utf8');

/* ------------------------------------------------------------------------- *
 * Minimal DOM harness (no external deps) so the real drag / keyboard paths
 * run, not just source regexes.
 * ------------------------------------------------------------------------- */

class FakeClassList {
    constructor() { this.set = new Set(); }
    add(...names) { names.forEach(name => name && this.set.add(name)); }
    remove(...names) { names.forEach(name => this.set.delete(name)); }
    contains(name) { return this.set.has(name); }
    toggle(name, force) {
        const on = force === undefined ? !this.set.has(name) : !!force;
        if (on) this.set.add(name); else this.set.delete(name);
        return on;
    }
}

class FakeElement {
    constructor(tag, doc) {
        this.tagName = String(tag).toUpperCase();
        this.nodeType = 1;
        this.ownerDocument = doc;
        this.children = [];
        this.parentNode = null;
        this.style = {};
        this.dataset = {};
        this.attrs = {};
        this.listeners = {};
        this.classList = new FakeClassList();
        this._text = '';
        this._width = 0;
        this.clientWidth = 0;
        this.offsetWidth = 0;
        this.isConnected = true;
        this.tabIndex = -1;
    }

    get id() { return this.attrs.id || ''; }
    set id(value) { this.attrs.id = value; }

    get className() { return Array.from(this.classList.set).join(' '); }
    set className(value) {
        this.classList.set = new Set(String(value || '').split(/\s+/).filter(Boolean));
    }

    get textContent() {
        return this._text + this.children.map(child => child.textContent).join('');
    }
    set textContent(value) {
        this._text = String(value == null ? '' : value);
        this.children.forEach(child => { child.parentNode = null; });
        this.children = [];
    }

    appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
    }

    insertBefore(child, reference) {
        if (child.parentNode) child.parentNode.removeChild(child);
        const index = reference ? this.children.indexOf(reference) : -1;
        if (index === -1) this.children.push(child);
        else this.children.splice(index, 0, child);
        child.parentNode = this;
        return child;
    }

    removeChild(child) {
        const index = this.children.indexOf(child);
        if (index !== -1) this.children.splice(index, 1);
        child.parentNode = null;
        return child;
    }

    contains(node) {
        for (let current = node; current; current = current.parentNode) {
            if (current === this) return true;
        }
        return false;
    }

    setAttribute(name, value) { this.attrs[name] = String(value); }
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; }
    removeAttribute(name) { delete this.attrs[name]; }

    addEventListener(type, fn, options) {
        const capture = options === true || !!(options && options.capture);
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push({ fn, capture });
    }

    removeEventListener(type, fn, options) {
        const capture = options === true || !!(options && options.capture);
        const list = this.listeners[type];
        if (!list) return;
        this.listeners[type] = list.filter(entry => !(entry.fn === fn && entry.capture === capture));
    }

    dispatchEvent(event) {
        event.target = event.target || this;
        event.defaultPrevented = false;
        event._stopped = false;
        if (!event.preventDefault) event.preventDefault = () => { event.defaultPrevented = true; };
        if (!event.stopPropagation) event.stopPropagation = () => { event._stopped = true; };
        const path = [];
        for (let node = this; node; node = node.parentNode) path.push(node);

        const run = (node, capture) => {
            const list = (node.listeners[event.type] || [])
                .filter(entry => capture === null || entry.capture === capture);
            for (const entry of list) {
                node._pendingEvent = event;
                entry.fn.call(node, event);
                if (event._stopped) return;
            }
        };

        for (let i = path.length - 1; i > 0; i -= 1) {
            run(path[i], true);
            if (event._stopped) return !event.defaultPrevented;
        }
        run(path[0], null);
        if (event._stopped) return !event.defaultPrevented;
        for (let i = 1; i < path.length; i += 1) {
            run(path[i], false);
            if (event._stopped) return !event.defaultPrevented;
        }
        return !event.defaultPrevented;
    }

    getBoundingClientRect() {
        return { width: this._width, height: this._height || 30, left: 0, top: 0, right: this._width, bottom: 30 };
    }

    setPointerCapture() {}
    releasePointerCapture() {}

    matches(selector) {
        if (!selector) return false;
        if (selector.charAt(0) === '.') return this.classList.contains(selector.slice(1));
        if (selector.indexOf(' ') !== -1) {
            const parts = selector.split(/\s+/);
            let node = this;
            for (let i = parts.length - 1; i >= 0; i -= 1) {
                if (!node || !node.matches(parts[i])) return false;
                node = node.parentNode;
            }
            return true;
        }
        return this.tagName === selector.toUpperCase();
    }

    closest(selector) {
        for (let node = this; node; node = node.parentNode) {
            if (node.matches && node.matches(selector)) return node;
        }
        return null;
    }

    querySelectorAll(selector) {
        const found = [];
        const walk = node => {
            node.children.forEach(child => {
                if (child.matches(selector)) found.push(child);
                walk(child);
            });
        };
        walk(this);
        return found;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }
}

class FakeDocument extends FakeElement {
    constructor() {
        super('#document', null);
        this.nodeType = 9;
        this.ownerDocument = this;
        this.readyState = 'complete';
        this.body = new FakeElement('body', this);
        this.appendChild(this.body);
        this.createElement = tag => new FakeElement(tag, this);
        this.defaultView = {
            document: this,
            localStorage: new FakeStorage(),
            getComputedStyle: element => ({
                display: element.style.display || (element.classList.contains('is-hidden') ? 'none' : 'table-cell'),
                overflowX: element.style.overflowX || 'visible'
            })
        };
    }
}

class FakeStorage {
    constructor() { this.map = new Map(); }
    getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
    setItem(key, value) { this.map.set(key, String(value)); }
    removeItem(key) { this.map.delete(key); }
}

function makeTable(doc, { id, labels, widths = [], hidden = [] }) {
    const table = new FakeElement('table', doc);
    table.className = 'data-table';
    if (id) table.id = id;
    const thead = table.appendChild(new FakeElement('thead', doc));
    const row = thead.appendChild(new FakeElement('tr', doc));
    labels.forEach((label, index) => {
        const cell = row.appendChild(new FakeElement('th', doc));
        cell.textContent = label;
        cell._width = widths[index] || 0;
        cell.offsetWidth = widths[index] || 0;
        if (hidden.includes(index)) cell.classList.add('is-hidden');
    });
    const tbody = table.appendChild(new FakeElement('tbody', doc));
    tbody.appendChild(new FakeElement('tr', doc));
    return table;
}

function setup(options = {}) {
    const doc = new FakeDocument();
    const panel = doc.createElement('div');
    panel.className = 'panel-body';
    panel.clientWidth = options.containerWidth || 400;
    doc.body.appendChild(panel);

    const tables = (options.tables || [{ id: 'pointsTable', labels: ['名称', '进度', '经度', '维度'], widths: [100, 100, 100, 100] }])
        .map(config => {
            const table = makeTable(doc, config);
            panel.appendChild(table);
            return table;
        });

    const resizer = scope.createResizer(doc.defaultView, doc, {
        storage: options.storage || doc.defaultView.localStorage
    });
    if (options.autoStart !== false) resizer.start();

    return { doc, panel, tables, resizer, storage: doc.defaultView.localStorage };
}

function handlesOf(table) {
    return table.querySelectorAll('th')
        .map(cell => cell.children.find(child => child.classList.contains('table-resize-handle')))
        .filter(Boolean);
}

function pointer(type, props = {}) {
    return Object.assign({
        type,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        isPrimary: true,
        clientX: 0,
        clientY: 0,
        cancelable: true
    }, props);
}

function drag(handle, doc, fromX, toX) {
    handle.dispatchEvent(pointer('pointerdown', { clientX: fromX }));
    doc.dispatchEvent(pointer('pointermove', { clientX: (fromX + toX) / 2 }));
    doc.dispatchEvent(pointer('pointermove', { clientX: toX }));
    doc.dispatchEvent(pointer('pointerup', { clientX: toX }));
}

/* ------------------------------------------------------------------------- *
 * Pure helpers
 * ------------------------------------------------------------------------- */

test('clampWidth enforces the 60px minimum and rejects junk', () => {
    assert.equal(scope.MIN_WIDTH, 60);
    assert.equal(scope.clampWidth(10), 60);
    assert.equal(scope.clampWidth(-500), 60);
    assert.equal(scope.clampWidth('120'), 120);
    assert.equal(scope.clampWidth(999999), scope.MAX_WIDTH);
    assert.equal(scope.clampWidth('abc'), null);
    assert.equal(scope.clampWidth(NaN), null);
});

test('stored widths are only reused when the column signature matches', () => {
    const labels = ['名称', '进度'];
    assert.deepEqual(scope.parseStoredWidths({ labels, widths: [120, 80] }, labels), [120, 80]);
    // different column count / labels => ignore (protects against table redesigns)
    assert.equal(scope.parseStoredWidths({ labels, widths: [120] }, labels), null);
    assert.equal(scope.parseStoredWidths({ labels: ['进度', '名称'], widths: [120, 80] }, labels), null);
    // corrupt widths => ignore instead of applying NaN
    assert.equal(scope.parseStoredWidths({ labels, widths: [120, null] }, labels), null);
    assert.equal(scope.parseStoredWidths(null, labels), null);
});

test('stored widths tolerate one renamed header (dynamic modal column)', () => {
    const labels = ['名称', '进度', '创建时间'];
    assert.deepEqual(
        scope.parseStoredWidths({ labels: ['名称', '进度', '完工时间'], widths: [120, 80, 160] }, labels),
        [120, 80, 160]
    );
    assert.deepEqual(
        scope.parseStoredWidths({ labels: ['名称', '完成时间', '完工时间'], widths: [120, 80, 160] }, labels),
        null
    );
});

test('storage read/write never throws on corrupt or blocked storage', () => {
    const doc = new FakeDocument();
    assert.deepEqual(scope.readStoredMap(doc.defaultView.localStorage), {});
    doc.defaultView.localStorage.setItem(scope.STORAGE_KEY, '{not json');
    assert.deepEqual(scope.readStoredMap(doc.defaultView.localStorage), {});
    doc.defaultView.localStorage.setItem(scope.STORAGE_KEY, '[1,2,3]');
    assert.deepEqual(scope.readStoredMap(doc.defaultView.localStorage), {});

    const blocked = {
        getItem() { throw new Error('blocked'); },
        setItem() { throw new Error('blocked'); }
    };
    assert.deepEqual(scope.readStoredMap(blocked), {});
    assert.equal(scope.writeStoredMap(blocked, { a: 1 }), false);
});

/* ------------------------------------------------------------------------- *
 * Behaviour
 * ------------------------------------------------------------------------- */

test('attaches a divider handle to every column except the last', () => {
    const { tables } = setup();
    const cells = tables[0].querySelectorAll('th');
    assert.equal(cells.length, 4);
    assert.equal(handlesOf(tables[0]).length, 3);
    cells.slice(0, 3).forEach(cell => {
        const handle = cell.children.find(child => child.classList.contains('table-resize-handle'));
        assert.equal(handle.getAttribute('role'), 'separator');
        assert.equal(handle.getAttribute('aria-orientation'), 'vertical');
        assert.equal(handle.tabIndex, 0);
        assert.match(handle.getAttribute('aria-label'), /列宽/);
    });
    assert.ok(tables[0].classList.contains('is-column-resizable'));
});

test('mouse drag resizes only the dragged column and persists per table', () => {
    const { tables, doc, storage } = setup();
    const table = tables[0];
    const cells = table.querySelectorAll('th');
    const handle = handlesOf(table)[0];

    drag(handle, doc, 200, 280);

    assert.equal(cells[0].style.width, '180px');
    assert.equal(cells[1].style.width, '100px');
    assert.equal(table.style.tableLayout, 'fixed');

    const stored = JSON.parse(storage.getItem(scope.STORAGE_KEY));
    assert.deepEqual(stored['id:pointsTable'].widths, [180, 100, 100, 100]);
});

test('drag cannot shrink a column below 60px', () => {
    const { tables, doc } = setup();
    const cells = tables[0].querySelectorAll('th');
    drag(handlesOf(tables[0])[0], doc, 400, 5);
    assert.equal(cells[0].style.width, '60px');
});

test('a drag does not fire the header sort click handler', () => {
    const { tables, doc } = setup();
    const table = tables[0];
    const headerCell = table.querySelectorAll('th')[0];
    let sortCalls = 0;
    table.addEventListener('click', event => {
        if (event.target.closest && event.target.closest('th')) sortCalls += 1;
    });
    headerCell.addEventListener('click', () => { sortCalls += 1; });

    const handle = handlesOf(table)[0];
    drag(handle, doc, 200, 260);
    // Browsers emit a click after pointerup on the handle / header.
    handle.dispatchEvent({ type: 'click', cancelable: true, bubbles: true });
    headerCell.dispatchEvent({ type: 'click', cancelable: true, bubbles: true });

    assert.equal(sortCalls, 0);
});

test('keyboard arrows resize and are announced through ARIA', () => {
    const { tables, doc } = setup();
    const table = tables[0];
    const cells = table.querySelectorAll('th');
    const handle = handlesOf(table)[0];

    handle.dispatchEvent({ type: 'keydown', key: 'ArrowRight', shiftKey: false, cancelable: true });
    assert.equal(cells[0].style.width, '112px');
    assert.equal(handle.getAttribute('aria-valuenow'), '112');

    handle.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', shiftKey: true, cancelable: true });
    assert.equal(cells[0].style.width, '64px');
    assert.equal(handle.getAttribute('aria-valuenow'), '64');

    // ArrowLeft again would go below the minimum and stays clamped.
    handle.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', shiftKey: true, cancelable: true });
    assert.equal(cells[0].style.width, '60px');

    // Other keys are left alone (no preventDefault semantics to assert here).
    const widthsBefore = cells.map(cell => cell.style.width);
    handle.dispatchEvent({ type: 'keydown', key: 'Enter', cancelable: true });
    assert.deepEqual(cells.map(cell => cell.style.width), widthsBefore);
    assert.equal(doc.body.classList.contains('is-column-resizing'), false);
});

test('two tables keep independent widths', () => {
    const { tables, doc, storage } = setup({
        tables: [
            { id: 'pointsTable', labels: ['名称', '进度', '经度'], widths: [100, 100, 100] },
            { id: 'logsTable', labels: ['时间', '类型', '用户'], widths: [100, 100, 100] }
        ]
    });

    drag(handlesOf(tables[0])[0], doc, 100, 180);
    drag(handlesOf(tables[1])[1], doc, 300, 260);

    assert.equal(tables[0].querySelectorAll('th')[0].style.width, '180px');
    assert.equal(tables[0].querySelectorAll('th')[1].style.width, '100px');
    assert.equal(tables[1].querySelectorAll('th')[1].style.width, '60px');

    const stored = JSON.parse(storage.getItem(scope.STORAGE_KEY));
    assert.deepEqual(stored['id:pointsTable'].widths, [180, 100, 100]);
    assert.deepEqual(stored['id:logsTable'].widths, [100, 60, 100]);
});

test('saved widths are restored for the same table on the next load', () => {
    const first = setup();
    drag(handlesOf(first.tables[0])[0], first.doc, 100, 190);
    const savedMap = JSON.parse(first.storage.getItem(scope.STORAGE_KEY));

    // Simulate a reload: new document, same localStorage payload.
    const doc = new FakeDocument();
    Object.entries(savedMap).forEach(([key, value]) => {
        doc.defaultView.localStorage.map.set(key, value);
    });
    doc.defaultView.localStorage.setItem(scope.STORAGE_KEY, JSON.stringify(savedMap));
    const panel = doc.createElement('div');
    panel.clientWidth = 400;
    doc.body.appendChild(panel);
    const table = makeTable(doc, { id: 'pointsTable', labels: ['名称', '进度', '经度', '维度'], widths: [100, 100, 100, 100] });
    panel.appendChild(table);

    scope.createResizer(doc.defaultView, doc).start();

    const cells = table.querySelectorAll('th');
    assert.equal(cells[0].style.width, '190px');
    assert.equal(cells[1].style.width, '100px');
    assert.equal(table.style.tableLayout, 'fixed');
});

test('corrupt persisted data is ignored and does not break initialization', () => {
    const doc = new FakeDocument();
    doc.defaultView.localStorage.setItem(scope.STORAGE_KEY, '{"id:pointsTable": {"labels":');
    const panel = doc.createElement('div');
    panel.clientWidth = 400;
    doc.body.appendChild(panel);
    const table = makeTable(doc, { id: 'pointsTable', labels: ['名称', '进度'], widths: [120, 120] });
    panel.appendChild(table);

    assert.doesNotThrow(() => scope.createResizer(doc.defaultView, doc).start());
    assert.ok(!table.querySelectorAll('th')[0].style.width);
    assert.equal(handlesOf(table).length, 1);
});

test('wide resized tables get a horizontal scroll container', () => {
    const { tables, doc, panel } = setup({ containerWidth: 400 });
    const table = tables[0];
    drag(handlesOf(table)[0], doc, 100, 300); // 100 -> 300, total 600 > 400

    const wrapper = panel.querySelector('.table-resize-scroll');
    assert.ok(wrapper, 'expected a scroll wrapper');
    assert.equal(table.parentNode, wrapper);
    assert.equal(table.style.width, '600px');
});

test('a table that already lives in a horizontal scroll wrapper is not wrapped twice', () => {
    const doc = new FakeDocument();
    const wrap = doc.createElement('div');
    wrap.className = 'recycle-table-wrap';
    wrap.style.overflowX = 'auto';
    wrap.clientWidth = 300;
    doc.body.appendChild(wrap);
    const table = makeTable(doc, { id: 'recycleBinTable', labels: ['类型', '内容', '操作'], widths: [200, 200, 100] });
    wrap.appendChild(table);

    scope.createResizer(doc.defaultView, doc).start();
    const handle = handlesOf(table)[0];
    drag(handle, doc, 100, 300);

    assert.equal(table.parentNode, wrap);
    assert.equal(wrap.querySelectorAll('.table-resize-scroll').length, 0);
});

test('hidden columns do not contribute to the table width', () => {
    const doc = new FakeDocument();
    const panel = doc.createElement('div');
    panel.clientWidth = 500;
    doc.body.appendChild(panel);
    const table = makeTable(doc, {
        id: 'pointsTable',
        labels: ['名称', '进度', '经度', '维度'],
        widths: [100, 100, 100, 100],
        hidden: [1]
    });
    panel.appendChild(table);
    doc.defaultView.localStorage.setItem(scope.STORAGE_KEY, JSON.stringify({
        'id:pointsTable': {
            labels: ['名称', '进度', '经度', '维度'],
            widths: [100, 100, 100, 100]
        }
    }));

    scope.createResizer(doc.defaultView, doc).start();
    assert.equal(table.style.width, '300px');
    assert.equal(table.querySelectorAll('th')[1].style.width, '100px');
});

test('refresh re-applies widths when columns are hidden or shown again', () => {
    const { tables, resizer } = setup();
    const table = tables[0];
    resizer.setColumnWidth(table, 0, 200); // [200,100,100,100] => 500px
    assert.equal(table.style.width, '500px');

    const cells = table.querySelectorAll('th');
    cells[1].classList.add('is-hidden');
    resizer.refresh();
    assert.equal(table.style.width, '400px');
    assert.deepEqual(resizer.getWidths(table), [200, 100, 100, 100]);

    cells[1].classList.remove('is-hidden');
    resizer.refresh();
    assert.equal(table.style.width, '500px');
});

test('re-rendered table headers get their handles back along with the widths', () => {
    const { tables, doc, resizer } = setup();
    const table = tables[0];
    drag(handlesOf(table)[0], doc, 100, 200);
    assert.equal(table.querySelectorAll('th')[0].style.width, '200px');

    // Simulate admin.js rebuilding <thead> (same columns, new nodes).
    const thead = table.querySelector('thead');
    thead.children.slice().forEach(child => thead.removeChild(child));
    const row = thead.appendChild(doc.createElement('tr'));
    ['名称', '进度', '经度', '维度'].forEach(label => {
        const cell = row.appendChild(doc.createElement('th'));
        cell.textContent = label;
        cell._width = 100;
    });

    resizer.refresh();

    const cells = table.querySelectorAll('th');
    assert.equal(handlesOf(table).length, 3);
    assert.equal(cells[0].style.width, '200px');
    assert.equal(cells[1].style.width, '100px');
});

test('reset clears inline widths and persisted data', () => {
    const { tables, doc, resizer, storage } = setup();
    drag(handlesOf(tables[0])[0], doc, 100, 200);
    assert.notEqual(tables[0].style.width, '');

    resizer.reset();

    const cells = tables[0].querySelectorAll('th');
    cells.forEach(cell => {
        assert.equal(cell.style.width, '');
        assert.equal(cell.style.maxWidth, '');
    });
    assert.equal(tables[0].style.width, '');
    assert.equal(tables[0].style.tableLayout, '');
    assert.deepEqual(JSON.parse(storage.getItem(scope.STORAGE_KEY)), {});
});

test('setColumnWidth clamps programmatic updates', () => {
    const { tables, resizer } = setup();
    assert.equal(resizer.setColumnWidth(tables[0], 1, 5), true);
    assert.equal(tables[0].querySelectorAll('th')[1].style.width, '60px');
    assert.equal(resizer.setColumnWidth(tables[0], 1, 250), true);
    assert.equal(tables[0].querySelectorAll('th')[1].style.width, '250px');
    assert.deepEqual(resizer.getWidths(tables[0]), [100, 250, 100, 100]);
});

test('autoInit waits for DOMContentLoaded while the document is loading', () => {
    const doc = new FakeDocument();
    doc.readyState = 'loading';
    let starts = 0;
    scope.autoInit(doc.defaultView, doc, { start: () => { starts += 1; } });
    assert.equal(starts, 0);
    doc.dispatchEvent({ type: 'DOMContentLoaded' });
    assert.equal(starts, 1);

    doc.readyState = 'complete';
    scope.autoInit(doc.defaultView, doc, { start: () => { starts += 1; } });
    assert.equal(starts, 2);
});

/* ------------------------------------------------------------------------- *
 * Integration contract / regressions
 * ------------------------------------------------------------------------- */

test('module auto-publishes on window and initializes on DOMContentLoaded', () => {
    assert.match(SCRIPT, /root\.AdminTableResize\s*=/);
    assert.match(SCRIPT, /DOMContentLoaded/);
    assert.match(SCRIPT, /readyState === 'loading'/);
    assert.match(SCRIPT, /querySelectorAll\('\.data-table'\)/);
});

test('drag is pointer based (mouse + touch + pen) and never sorts', () => {
    assert.match(SCRIPT, /'pointerdown'/);
    assert.match(SCRIPT, /'pointermove'/);
    assert.match(SCRIPT, /'pointerup'/);
    assert.match(SCRIPT, /'pointercancel'/);
    assert.match(SCRIPT, /setPointerCapture/);
    assert.match(SCRIPT, /stopPropagation\(\)/);
    assert.match(SCRIPT, /suppressUntil/);
    assert.match(CSS, /touch-action:\s*none/);
    assert.match(CSS, /cursor:\s*col-resize/);
    assert.match(CSS, /var\(--primary\)/);
    assert.match(CSS, /table-resize-scroll/);
});

test('dynamic tables and header changes are discovered', () => {
    assert.match(SCRIPT, /MutationObserver/);
    assert.match(SCRIPT, /subtree:\s*true/);
    assert.match(SCRIPT, /syncHeaders/);
});

test('localStorage access is fully guarded', () => {
    assert.match(SCRIPT, /STORAGE_KEY = 'gisApp\.adminTableColumns\.v1'/);
    assert.match(SCRIPT, /try\s*{[\s\S]*?localStorage[\s\S]*?}\s*catch/);
    assert.match(SCRIPT, /JSON\.parse/);
    assert.match(SCRIPT, /catch \(err\)/);
});

test('standalone classic script: IIFE, no imports/requires, no admin.js coupling', () => {
    assert.match(SCRIPT, /^\(function \(root, factory\)/m);
    assert.doesNotMatch(SCRIPT, /^\s*import\s/m);
    assert.doesNotMatch(SCRIPT, /\brequire\(/);
    assert.doesNotMatch(SCRIPT, /\bdocument\.(getElementById|addEventListener)\(/);
    assert.match(CSS, /\.table-resize-handle/);
    assert.match(CSS, /\.table-resize-scroll/);
    assert.match(CSS, /@media \(max-width: 768px\)/);
});
