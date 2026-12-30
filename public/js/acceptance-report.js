// The report shares the console's current point snapshot; the native embed is read-only.
(() => {
    'use strict';
    const stats = window.AcceptanceStats;
    const byId = id => document.getElementById(id);
    const report = byId('acceptanceReport');
    const list = byId('reviewList');
    const detail = byId('reviewPoint');
    const batchSelect = byId('materialsBatch');
    const monthPicker = byId('materialsMonths');
    const embedded = document.body.classList.contains('dashboard-embed');
    const label = batch => batch || '未指定批次';
    const money = value => value.replace(/\B(?=(\d{3})+\.)/g, ',');
    const quantities = window.AcceptanceWorkloadConfig.fields;
    let groups = [], alerts = [], points = [];
    let selectedBatch = 'grouped', months = new Set();
    let activeList = null, busy = false;

    function render(rows, configured) {
        report.hidden = !rows?.length;
        if (report.hidden) {
            if (detail.open) detail.close();
            if (list.open) list.close();
            points = groups = alerts = [];
            months.clear();
            selectedBatch = 'grouped';
            return;
        }
        if (!rows.every(p => p.acceptance_workload && p.construction_materials)) {
            report.hidden = true; // Older servers do not return quantities on the dashboard.
            return;
        }
        points = rows;
        groups = stats.byBatch(points, configured);
        alerts = stats.anomalies(points);
        renderFees();
        renderFilters();
        if (list.open) renderRows();
    }

    function renderFees() {
        byId('feeSummary').innerHTML = `
            <table class="ar-fees" aria-labelledby="feeHeading">
                <thead><tr><th>批次</th><th>全部段落施工费</th><th>不含待验收的施工费</th><th>未填工作量（段）</th></tr></thead>
                <tbody>${groups.map((row, i) => `<tr>
                    <th scope="row">${escapeHtml(label(row.batch))}</th>
                    <td data-caption="全部段落施工费">${money(row.total)}</td>
                    <td data-caption="不含待验收的施工费">${money(row.processed)}</td>
                    <td data-caption="未填工作量（段）"><button type="button" class="ar-count" data-missing="${i}"
                        aria-label="${escapeHtml(label(row.batch))}未填工作量 ${row.missing.length} 段" ${row.missing.length ? '' : 'disabled'}>${row.missing.length}</button></td>
                </tr>`).join('')}</tbody>
            </table>
            <div class="ar-alert"><span>异常施工费点位数量</span>
                <button type="button" id="anomalyCount" aria-label="异常施工费点位 ${alerts.length} 个" class="ar-count" ${alerts.length ? '' : 'disabled'}>${alerts.length}</button>
                <details><summary>判定规则</summary><p>跨批次比较当前范围内同一项工作量。至少有 5 个点位填了正数，且该项高于中位数的 2 倍、同时超过上四分位数加 1.5 倍四分位距时提示。多项异常只计 1 个点位。标记正常不改费用，工作量变化后重新判断。</p></details>
            </div>`;
    }
    byId('feeSummary').onclick = e => {
        const button = e.target.closest('.ar-count');
        if (!button || button.disabled) return;
        activeList = button.id === 'anomalyCount' ? { anomalies: true } : { batch: groups[button.dataset.missing].batch };
        note(list, '');
        renderRows();
        list.showModal();
        byId('reviewRows').scrollTop = 0;
    };

    function renderFilters() {
        const available = [...new Set(points.map(stats.monthOf))].sort().reverse();
        months = new Set([...months].filter(month => available.includes(month)));
        const options = [new Option('按批次分别统计', 'grouped'), new Option('全部批次合计', 'all'),
            ...groups.map(row => new Option(label(row.batch), 'batch:' + row.batch))];
        if (!options.some(o => o.value === selectedBatch)) selectedBatch = 'grouped';
        batchSelect.replaceChildren(...options);
        batchSelect.value = selectedBatch;
        monthPicker.innerHTML = ['全部月份', ...available].map((month, i) =>
            `<button type="button" data-month="${i ? month : ''}">${month}</button>`).join('');
        renderMaterials();
    }
    batchSelect.onchange = () => {
        selectedBatch = batchSelect.value;
        renderMaterials();
    };
    monthPicker.onclick = event => {
        const month = event.target.closest('[data-month]')?.dataset.month;
        if (month === undefined) return;
        if (!month) months.clear();
        else if (!months.delete(month)) months.add(month);
        renderMaterials();
    };
    function renderMaterials() {
        for (const button of monthPicker.querySelectorAll('button')) {
            const key = button.dataset.month;
            button.setAttribute('aria-pressed', String(key ? months.has(key) : !months.size));
        }
        const sections = selectedBatch === 'all' ? [{ batch: '全部批次合计', points }]
            : groups.filter(row => selectedBatch === 'grouped' || selectedBatch === 'batch:' + row.batch);
        byId('materialsTotals').innerHTML = sections.map(row => {
            const items = stats.materials(row.points, null, months);
            return `<section class="ar-materials"><h4>${escapeHtml(label(row.batch))}</h4>${items.length
                ? itemList(items.map(item => [item.label, item.total]))
                : '<p class="ar-hint">所选范围内暂无材料用量</p>'}</section>`;
        }).join('');
    }

    function itemList(entries) {
        return `<dl class="ar-values">${entries.map(([name, value]) =>
            `<div><dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`;
    }
    function note(dialog, message) {
        dialog.querySelector('.ar-note').textContent = message;
    }
    for (const dialog of [list, detail]) {
        dialog.querySelector('[data-close]').onclick = () => { if (!busy) dialog.close(); };
        dialog.oncancel = event => { if (busy) event.preventDefault(); };
    }

    function renderRows() {
        const abnormal = activeList.anomalies;
        const rows = abnormal ? alerts : (groups.find(g => g.batch === activeList.batch)?.missing || []).map(point => ({ point }));
        const title = abnormal ? '异常施工费点位' : `${label(activeList.batch)} · 未填施工工作量`;
        byId('reviewTitle').textContent = `${title}（${rows.length}）`;
        const body = byId('reviewRows');
        if (!rows.length) {
            list.close();
            return;
        }
        const writable = !embedded && canUpdateConsoleField('acceptance_workload');
        const canEdit = writable || (!abnormal && currentUser?.permissions?.acceptance?.acceptance_workload_quick_fill === true);
        body.innerHTML = rows.map(({point, items}, index) => {
            const reason = items?.map(item => `<p class="ar-reason">${escapeHtml(item.label)}：<b>${item.value}</b>（中位数 ${item.median}）</p>`).join('') || '';
            return `<article data-index="${index}"><div><strong>${escapeHtml(point.name)}</strong>
                <p class="ar-hint">${escapeHtml([point.region, label(point.batch), getAcceptanceStatusLabel(point.acceptance_status),
                    abnormal ? money(point.construction_fee) + ' 元' : ''].filter(Boolean).join(' · '))}</p>${reason}</div>
                <div class="ar-actions">
                    ${abnormal || !canEdit ? '<button type="button" data-action="view">查看</button>' : ''}
                    ${canEdit ? '<button type="button" class="ar-primary" data-action="edit">修改</button>' : ''}
                    ${abnormal && writable ? '<button type="button" data-action="normal">标记正常</button>' : ''}
                    ${embedded && document.body.dataset.nativeLocator === 'true' ? `<a href="/mobile-dashboard/locate?point_id=${encodeURIComponent(point.id)}">定位</a>` : ''}
                </div></article>`;
        }).join('');
        body.onclick = event => {
            const button = event.target.closest('[data-action]');
            if (!button || busy) return;
            const row = rows[button.closest('article').dataset.index];
            note(list, '');
            if (button.dataset.action === 'normal') {
                if (window.confirm(`将“${row.point.name}”标记正常？费用不变，修改工作量后会重新检查。`)) {
                    save(row.point, { mark_normal: true }, list);
                }
            } else openPoint(row, button.dataset.action === 'edit');
        };
    }

    function openPoint({point, items}, editing) {
        const body = byId('reviewBody');
        const footer = detail.querySelector('footer');
        byId('reviewPointTitle').textContent = `${editing ? '修改工作量' : '点位详情'} · ${point.name}`;
        note(detail, '');
        if (!editing) {
            const filled = (fields, data) => fields.filter(f => data[f.key] != null).map(f => [f.label, data[f.key]]);
            body.innerHTML = itemList([['点位编号', point.serial_id || '—'], ['地域', point.region], ['批次', label(point.batch)],
                ['验收状态', getAcceptanceStatusLabel(point.acceptance_status)], ['施工费（元）', formatConstructionFee(point.construction_fee)],
                ['完工时间', formatDateTime(point.completed_at)], ['创建时间', formatDateTime(point.created_at)],
                ['备注', point.remark || '—'], ['验收问题', point.acceptance_issue || '—']]) +
                '<h3>施工工作量</h3>' + itemList(filled(quantities, point.acceptance_workload)) +
                '<h3>施工材料</h3>' + itemList(filled(window.ConstructionMaterialConfig.fields, point.construction_materials));
            footer.innerHTML = embedded ? '' : '<button type="button">在地图查看</button>';
            if (!embedded) footer.firstChild.onclick = () => jumpToPoint(point.id);
        } else {
            const high = new Set(items?.map(i => i.key));
            const fields = [...quantities].sort((a,b) => Number(high.has(b.key)) - Number(high.has(a.key)));
            body.innerHTML = `<p class="ar-hint">至少填写一项。根、个、处、芯、座只填正整数，其他单位最多三位小数。此处不修改施工材料。</p>
                <form id="reviewForm">${fields.map(field => `<label class="${high.has(field.key) ? 'ar-reason' : ''}">
                    ${escapeHtml(field.label)}<input name="${field.key}" class="acceptance-workload-input"
                    ${window.QuantityInput.attributes(field, point.acceptance_workload[field.key])}
                    autocomplete="off" value="${escapeHtml(point.acceptance_workload[field.key] ?? '')}"></label>`).join('')}</form>`;
            footer.innerHTML = '<button type="button">取消</button><button class="ar-primary" type="submit" form="reviewForm">保存工作量</button>';
            footer.firstChild.onclick = () => { if (!busy) detail.close(); };
            const form = byId('reviewForm');
            form.oninput = event => window.QuantityInput.check(event.target);
            form.onsubmit = event => {
                event.preventDefault();
                const values = { ...point.acceptance_workload };
                for (const input of form.querySelectorAll('input')) {
                    const value = input.value.trim();
                    if (!window.QuantityInput.check(input)) {
                        input.reportValidity();
                        return;
                    }
                    if (value === '') delete values[input.name];
                    else values[input.name] = Number(value);
                }
                if (!Object.keys(values).length) return note(detail, '请至少填写一项施工工作量');
                save(point, { acceptance_workload: values }, detail);
            };
        }
        detail.showModal();
        body.scrollTop = 0;
        if (editing) body.querySelector('input')?.focus();
    }

    async function save(point, change, dialog) {
        if (busy || embedded || !isAcceptanceMode()) return;
        busy = true;
        const controls = dialog.querySelectorAll('button, input');
        controls.forEach(el => el.disabled = true);
        note(dialog, '正在保存…');
        try {
            await api.reviewConsoleWorkload(point.id, point.acceptance_workload, change, consoleRegions);
            if (detail.open) detail.close();
            note(list, '正在刷新统计…');
            await loadPoints();
            const message = change.mark_normal ? '已标记正常' : '工作量已保存';
            if (list.open) note(list, message);
            else showToast(message, 'success');
        } catch (error) {
            note(dialog, error.message || '保存失败，请重试');
        } finally {
            busy = false;
            controls.forEach(el => el.disabled = false);
        }
    }
    window.AcceptanceReport = { render };
})();
