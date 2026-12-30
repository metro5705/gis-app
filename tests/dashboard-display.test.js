const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const admin = readFileSync(path.join(__dirname, '../public/js/admin.js'), 'utf8');
const html = readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');

function render(view, points, acceptance = false, batches = ['一期', '二期']) {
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
    return fields;
}

const points = [
    { color: 'red', urgency: 'urgent', batch: '一期', acceptance_status: 'pending_acceptance' },
    { color: 'red', urgency: 'urgent', batch: '一期', acceptance_status: 'pending_acceptance' },
    { color: 'green', urgency: 'minor', batch: '', acceptance_status: 'pending_acceptance' }
];

test('the dashboard offers Default, Bar and Pie, retaining the original card drill-down', () => {
    assert.match(html, /<select id="dashboardViewMode">\s*<option value="default">默认<\/option>\s*<option value="bar">条形图<\/option>\s*<option value="pie">饼图<\/option>/);
    const { dashboardColorGrid } = render('default', points);
    assert.match(dashboardColorGrid.innerHTML, /class="dashboard-card"/);
    assert.match(dashboardColorGrid.innerHTML, /data-group="color" data-value="red"[^>]*>2<\/button>/);
});

test('bars compare the same counts and preserve drill-down for every category', () => {
    const fields = render('bar', points);
    assert.match(fields.dashboardColorGrid.innerHTML, /style="width: 100%"/);
    assert.match(fields.dashboardColorGrid.innerHTML, /style="width: 50%"/);
    assert.match(fields.dashboardColorGrid.innerHTML, /data-group="color" data-value="red"[^>]*>2<\/button>/);
    assert.match(fields.dashboardUrgencyGrid.innerHTML, /data-group="urgency"/);
    assert.match(fields.dashboardBatchGrid.innerHTML, /data-group="batch" data-value="__unspecified__"/);
    assert.match(fields.dashboardTrendGrid.innerHTML, /本月日均点位数（个\/天）/);
});

test('pies attach count/share callouts to slices instead of a detached right-hand list', () => {
    const fields = render('pie', points);
    const pie = fields.dashboardColorGrid.innerHTML;
    assert.match(pie, /data-pie-mode="callout"/);
    assert.match(pie, /conic-gradient\(/);
    assert.match(pie, /66\.7%/);
    assert.match(pie, /33\.3%/);
    assert.match(pie, /dashboard-pie-label--left/);
    assert.match(pie, /dashboard-pie-label--right/);
    assert.match(pie, /dashboard-pie-link/);
    assert.doesNotMatch(pie, /dashboard-chart-list|dashboard-chart-row|dashboard-share/);
    assert.match(pie, /data-group="color" data-value="red"[^>]*>2<\/button>/);
    assert.doesNotMatch(fields.dashboardBatchGrid.innerHTML, /二期/);
    assert.match(fields.dashboardTrendGrid.innerHTML, /class="dashboard-card"/);
    assert.doesNotMatch(fields.dashboardTrendGrid.innerHTML, /conic-gradient/);
});

test('pie works for one status in acceptance mode and when there are no visible points', () => {
    const fields = render('pie', points, true);
    assert.match(fields.dashboardColorGrid.innerHTML, /100%/);
    assert.match(fields.dashboardColorGrid.innerHTML, /data-group="acceptance_status"/);
    assert.equal(fields.dashboardUrgencySection.style.display, 'none');
    assert.equal(fields.dashboardTrendSection.style.display, 'none');
    assert.match(render('pie', []).dashboardColorGrid.innerHTML, /暂无点位数据/);
});
