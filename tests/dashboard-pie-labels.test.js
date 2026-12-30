const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const admin = readFileSync(path.join(__dirname, '../public/js/admin.js'), 'utf8');
const css = readFileSync(path.join(__dirname, '../public/css/admin.css'), 'utf8');

function render(points, batches, { acceptance = false, view = 'pie' } = {}) {
    const fields = Object.fromEntries([
        'ColorGrid', 'UrgencyGrid', 'UrgencySection', 'BatchGrid', 'BatchSection', 'TrendGrid', 'TrendSection', 'ViewMode'
    ].map(name => [`dashboard${name}`, { innerHTML: '', style: {} }]));
    fields.dashboardViewMode.value = view;
    const ctx = vm.createContext({
        window: { addEventListener() {} },
        document: { addEventListener() {}, getElementById: id => fields[id] },
        points, acceptance
    });
    vm.runInContext(admin, ctx);
    vm.runInContext(`
        getVisiblePointsForCurrentMode = () => points;
        isAcceptanceMode = () => acceptance;
        adminBatches = ${JSON.stringify(batches)};
        renderDashboard();
    `, ctx);
    fields.__ctx = ctx;
    return fields;
}

function parseLabels(pie) {
    const labels = [];
    const pattern = /<div class="dashboard-pie-label([^"]*)" style="([^"]*)">([\s\S]*?)<\/div>/g;
    let match;
    while ((match = pattern.exec(pie)) !== null) {
        const classes = match[1];
        const style = match[2];
        const inner = match[3];
        labels.push({
            side: /--left/.test(classes) ? 'left' : /--right/.test(classes) ? 'right' : null,
            top: style.match(/top: ([\d.]+)%/)?.[1],
            color: style.match(/--pie-color: ([^;]+);/)?.[1],
            name: inner.match(/dashboard-pie-label-name"[^>]*>([^<]*)</)?.[1],
            share: inner.match(/dashboard-pie-label-share">([^<]*)</)?.[1],
            count: inner.match(/dashboard-card-count-btn"[^>]*>(\d+)<\/button>/)?.[1],
            group: inner.match(/data-group="([^"]*)"/)?.[1],
            value: inner.match(/data-value="([^"]*)"/)?.[1],
            ariaLabel: inner.match(/aria-label="([^"]*)"/)?.[1],
            hasButton: /<button type="button"/.test(inner)
        });
    }
    return labels;
}

function parseHeight(pie) {
    return Number(pie.match(/--pie-aspect: ([\d.]+)/)?.[1]);
}

function pointsForBatches(counts, batches) {
    const points = [];
    counts.forEach((count, index) => {
        for (let item = 0; item < count; item += 1) {
            points.push({ color: 'blue', urgency: 'minor', batch: batches[index], acceptance_status: 'pending_acceptance' });
        }
    });
    return points;
}

test('pie callouts carry each slice count and share and are linked by leader lines', () => {
    const batches = ['一期', '二期'];
    const points = [
        { color: 'red', batch: '一期' },
        { color: 'red', batch: '一期' },
        { color: 'green', batch: '二期' }
    ];
    const pie = render(points, batches).dashboardColorGrid.innerHTML;
    const labels = parseLabels(pie);
    const height = parseHeight(pie);

    assert.equal(labels.length, 2);
    assert.doesNotMatch(pie, /dashboard-chart-list|dashboard-chart-row|dashboard-share/);
    assert.match(pie, /data-pie-mode="callout"/);

    const red = labels.find(label => label.value === 'red');
    const green = labels.find(label => label.value === 'green');
    assert.deepEqual(
        { name: red.name, count: red.count, share: red.share },
        { name: '无法完工', count: '2', share: '66.7%' }
    );
    assert.deepEqual(
        { name: green.name, count: green.count, share: green.share },
        { name: '已完工', count: '1', share: '33.3%' }
    );
    labels.forEach(label => {
        assert.ok(label.side === 'left' || label.side === 'right');
        assert.equal(label.hasButton, true);
        assert.match(label.ariaLabel, /查看.+点位明细，\d+个，占\d+(\.\d+)?%/);
        assert.ok(Number(label.top) >= 0 && Number(label.top) <= 100);
    });

    const leaders = [...pie.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"[^>]*><\/circle>\s*<polyline class="dashboard-pie-link" points="([^"]+)"/g)];
    assert.equal(leaders.length, labels.length);
    leaders.forEach((leader, index) => {
        const pointsList = leader[3].split(' ').map(pair => pair.split(',').map(Number));
        assert.equal(pointsList.length, 4);
        assert.equal(pointsList[0][0], Number(leader[1]));
        assert.equal(pointsList[0][1], Number(leader[2]));
        const label = labels[index];
        const labelY = Number(label.top) / 100 * height;
        assert.ok(Math.abs(pointsList[3][1] - labelY) < 0.02, 'leader must meet the label centre');
        assert.equal(pointsList[3][0], label.side === 'left' ? 24.5 : 75.5);
    });
});

test('seven batch callouts stay separated and balanced across both sides', () => {
    const batches = ['一期', '二期', '三期', '四期', '五期', '六期', '七期'];
    const counts = [12, 8, 5, 3, 2, 1, 1];
    const points = pointsForBatches(counts, batches);
    const pie = render(points, batches).dashboardBatchGrid.innerHTML;
    const labels = parseLabels(pie);
    const height = parseHeight(pie);

    assert.equal(labels.length, 7);
    assert.equal(pie.match(/<polyline/g).length, 7);
    assert.ok(Math.abs(labels.filter(label => label.side === 'left').length
        - labels.filter(label => label.side === 'right').length) <= 1);

    ['left', 'right'].forEach(side => {
        const sideLabels = labels
            .filter(label => label.side === side)
            .sort((a, b) => Number(a.top) - Number(b.top));
        sideLabels.forEach((label, index) => {
            const y = Number(label.top) / 100 * height;
            assert.ok(y >= 0 && y <= height);
            if (index > 0) {
                const previousY = Number(sideLabels[index - 1].top) / 100 * height;
                assert.ok(y - previousY >= 10.99, `${side} labels must keep at least one row gap`);
            }
        });
    });

    const totalShare = labels.reduce((sum, label) => sum + Number(label.share.replace('%', '')), 0);
    assert.ok(Math.abs(totalShare - 100) < 0.2);
    labels.forEach(label => {
        assert.equal(label.group, 'batch');
        assert.ok(batches.includes(label.value));
        assert.match(label.ariaLabel, new RegExp(`占${label.share.replace('.', '\\.')}$`));
    });
});

test('twelve callouts remain separated before the compact fallback starts', () => {
    const batches = Array.from({ length: 12 }, (_, index) => `工单${index + 1}`);
    const points = pointsForBatches([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], batches);
    const pie = render(points, batches).dashboardBatchGrid.innerHTML;
    const labels = parseLabels(pie);
    const height = parseHeight(pie);

    assert.match(pie, /data-pie-mode="callout"/);
    assert.equal(labels.length, 12);
    ['left', 'right'].forEach(side => {
        const sideLabels = labels
            .filter(label => label.side === side)
            .sort((a, b) => Number(a.top) - Number(b.top));
        sideLabels.forEach((label, index) => {
            if (index === 0) return;
            const previousY = Number(sideLabels[index - 1].top) / 100 * height;
            const y = Number(label.top) / 100 * height;
            assert.ok(y - previousY >= 10.99, `${side} labels must not collide`);
        });
    });
});

test('many batch categories fall back to compact labels attached to the same figure', () => {
    const batches = Array.from({ length: 14 }, (_, index) => `批次${index + 1}`);
    const points = pointsForBatches([14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], batches);
    const pie = render(points, batches).dashboardBatchGrid.innerHTML;
    const labels = parseLabels(pie);

    assert.match(pie, /data-pie-mode="compact"/);
    assert.equal(labels.length, 14);
    assert.doesNotMatch(pie, /<polyline/);
    assert.doesNotMatch(pie, /top: [\d.]+%/);
    labels.forEach(label => {
        assert.ok(label.color);
        assert.equal(label.group, 'batch');
        assert.ok(batches.includes(label.value));
        assert.equal(label.hasButton, true);
        assert.match(label.ariaLabel, /占\d+(\.\d+)?%/);
    });
    assert.match(pie, /dashboard-pie-label-name/);
    assert.match(pie, /conic-gradient\(/);
    assert.match(css, /\.dashboard-pie-plot--compact/);
});

test('single-category pies still show one 100% callout and the total', () => {
    const pie = render([{ color: 'green', batch: '一期' }], ['一期']).dashboardColorGrid.innerHTML;
    const labels = parseLabels(pie);

    assert.equal(labels.length, 1);
    assert.equal(labels[0].share, '100%');
    assert.equal(labels[0].count, '1');
    assert.match(pie, /dashboard-pie-total"><b>1<\/b><small>总计<\/small>/);
    assert.match(pie, /conic-gradient\(#16a36d 0% 100%\)/);
});

test('pie labels escape user-controlled batch names and keep drill-down data intact', () => {
    const unsafe = '<img src=x onerror=alert(1)>';
    const pie = render([{ color: 'green', batch: unsafe }], [unsafe]).dashboardBatchGrid.innerHTML;

    assert.match(pie, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.doesNotMatch(pie, /<img src=x/);
    assert.match(pie, /data-group="batch" data-value="&lt;img src=x onerror=alert\(1\)&gt;"/);
    assert.match(css, /@media \(max-width: 480px\)/);
});

test('pie callout count buttons keep the native drill-down handler contract', () => {
    const fields = render([
        { color: 'red', batch: '一期' },
        { color: 'green', batch: '二期' }
    ], ['一期', '二期']);
    const ctx = fields.__ctx;

    vm.runInContext(`
        globalThis.__dashboardDetail = null;
        openDashboardDetailModal = (group, value, label) => {
            globalThis.__dashboardDetail = { group, value, label };
        };
        handleDashboardCardClick({
            target: {
                closest: selector => selector === '.dashboard-card-count-btn'
                    ? { dataset: { group: 'color', value: 'red', label: '无法完工' } }
                    : null
            }
        });
    `, ctx);

    assert.equal(ctx.__dashboardDetail.group, 'color');
    assert.equal(ctx.__dashboardDetail.value, 'red');
    assert.equal(ctx.__dashboardDetail.label, '无法完工');
});

test('bar view keeps the original detached list and never renders pie labels', () => {
    const fields = render([
        { color: 'red', batch: '一期' },
        { color: 'green', batch: '二期' }
    ], ['一期', '二期'], { view: 'bar' });
    const pie = fields.dashboardColorGrid.innerHTML;

    assert.match(pie, /dashboard-chart-bar/);
    assert.match(pie, /dashboard-chart-list/);
    assert.match(pie, /dashboard-bar-track/);
    assert.doesNotMatch(pie, /dashboard-pie-label|conic-gradient/);
});
