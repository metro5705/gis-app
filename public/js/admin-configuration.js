// Admin console role matrix and region directory (server enforces every grant).
(function () {
    'use strict';
    const E = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
    const modes = ['construction', 'acceptance'];
    const modeNames = { construction: '施工模式', acceptance: '验收模式' };
    const state = { roles: [], catalog: null, regions: [], root: null };

    function emptyPermissions() {
        return Object.fromEntries(modes.map(mode => [mode, {
            read: true, create: { enabled: false, fields: [] },
            update: { enabled: false, fields: [] }, delete: false,
            upload_media: [], delete_media: []
        }]));
    }

    function checked(value) { return value ? ' checked' : ''; }
    function disabled(value) { return value ? ' disabled' : ''; }

    function renderMode(role, mode) {
        const settings = role.permissions[mode];
        const lock = role.immutable;
        const toggle = (key, label) => `<label><input type="checkbox" data-mode="${mode}" data-operation="${E(key)}"${checked(settings[key])}${disabled(lock)}> ${E(label)}</label>`;
        const quickFill = mode === 'acceptance' && state.catalog.operations?.find(op => op.key === 'acceptance_workload_quick_fill');
        const fields = op => (state.catalog.fields || [])
            .filter(field => field.operations.includes(op) && field.modes.includes(mode))
            .filter(field => !field.admin_only || role.code === 'admin')
            .map(field => `<label><input type="checkbox" data-mode="${mode}" data-operation="${op}" data-field="${E(field.key)}"${checked(settings[op].fields.includes(field.key))}${disabled(lock)}> ${E(field.label)}</label>`).join('');
        const stages = op => (state.catalog.media_stages || [])
            .map(stage => `<label><input type="checkbox" data-mode="${mode}" data-operation="${op}" data-stage="${E(stage.key)}"${checked(settings[op].includes(stage.key))}${disabled(lock)}> ${E(stage.label)}</label>`).join('');
        return `<div class="role-permission-mode"><h4>${modeNames[mode]}</h4>
            <div class="role-permission-grid">
                <fieldset><legend>查看与删除</legend>${toggle('read', '允许查看点位')}${toggle('delete', '允许删除点位')}</fieldset>
                <fieldset><legend>新建点位</legend><label><input type="checkbox" data-mode="${mode}" data-operation="create_enabled"${checked(settings.create.enabled)}${disabled(lock)}> 允许新建</label><div>${fields('create')}</div></fieldset>
                <fieldset><legend>修改点位</legend><label><input type="checkbox" data-mode="${mode}" data-operation="update_enabled"${checked(settings.update.enabled)}${disabled(lock)}> 允许修改</label><div>${fields('update')}</div></fieldset>
                <fieldset><legend>上传图片/视频</legend>${stages('upload_media')}</fieldset>
                <fieldset><legend>删除图片/视频</legend>${stages('delete_media')}</fieldset>
                ${quickFill ? `<fieldset><legend>验收工作量</legend>${toggle(quickFill.key, quickFill.label)}</fieldset>` : ''}
            </div></div>`;
    }

    function renderRoles() {
        const container = document.getElementById('rolePermissionsList');
        if (!container || !state.catalog) return;
        container.innerHTML = state.roles.map(role => `<details class="role-card" data-code="${E(role.code)}">
            <summary>${E(role.name)} <small>(${E(role.code)} · ${E(role.tier)} · ${role.user_count} 人${role.immutable ? ' · 系统保留' : ''})</small></summary>
            <div class="role-card-body">
                ${role.immutable ? '<p class="hint">超级管理员角色仅内置 admin 账号拥有，不可修改、删除或分配。</p>' :
                    `<div class="role-fields">
                        <label class="role-field">角色名称 <input class="role-name" maxlength="40" value="${E(role.name)}" required></label>
                        <label class="role-field">基础级别 <select class="role-tier"${disabled(role.builtin)}><option value="normal"${role.tier === 'normal' ? ' selected' : ''}>普通</option><option value="advanced"${role.tier === 'advanced' ? ' selected' : ''}>高级</option></select></label>
                    </div>`}
                ${modes.map(mode => renderMode(role, mode)).join('')}
                ${role.immutable ? '' : `<div class="role-card-actions"><button class="action-btn role-delete" type="button"${disabled(role.builtin)}>删除角色</button><button class="submit-btn role-save" type="button">保存权限</button></div>`}
            </div></details>`).join('');
        const select = document.getElementById('userRole');
        if (select) {
            const selected = select.value;
            select.innerHTML = state.roles.map(role => `<option value="${E(role.code)}"${role.code === 'admin' && selected !== 'admin' ? ' hidden' : ''}>${E(role.name)}</option>`).join('');
            if (state.roles.some(role => role.code === selected)) select.value = selected;
        }
        if (typeof roleLabels !== 'undefined') {
            state.roles.forEach(role => { roleLabels[role.code] = role.name; });
        }
    }

    function readPermissions(card) {
        const result = emptyPermissions();
        modes.forEach(mode => {
            const part = result[mode];
            const input = operation => card.querySelector(`input[data-mode="${mode}"][data-operation="${operation}"]:not([data-field]):not([data-stage])`);
            part.read = input('read').checked;
            part.delete = input('delete').checked;
            const quickFill = input('acceptance_workload_quick_fill');
            if (quickFill) part.acceptance_workload_quick_fill = quickFill.checked;
            ['create', 'update'].forEach(op => {
                part[op].enabled = input(`${op}_enabled`).checked;
                part[op].fields = Array.from(card.querySelectorAll(`input[data-mode="${mode}"][data-operation="${op}"][data-field]:checked`)).map(el => el.dataset.field);
            });
            ['upload_media', 'delete_media'].forEach(op => {
                part[op] = Array.from(card.querySelectorAll(`input[data-mode="${mode}"][data-operation="${op}"][data-stage]:checked`)).map(el => el.dataset.stage);
            });
        });
        return result;
    }

    async function loadRoles() {
        const data = await api.request('/roles');
        state.roles = Array.isArray(data.roles) ? data.roles : [];
        state.catalog = data.permission_catalog;
        renderRoles();
        return data;
    }

    function getRegionGroups() {
        if (!state.root) return [];
        const parents = [state.root, ...state.regions.filter(region => region.level === 1)];
        const groups = new Map(parents.map(parent => [parent.id, { parent, children: [], isRoot: parent === state.root }]));
        const byId = new Map(state.regions.map(region => [region.id, region]));
        for (const region of state.regions) {
            if (region.level === 1) continue;
            let parentId = region.parent_id;
            // 历史多级数据展示在最近的一级标签下，不改动实际归属。
            const seen = new Set([region.id]);
            while (!groups.has(parentId) && byId.has(parentId) && !seen.has(parentId)) {
                seen.add(parentId);
                parentId = byId.get(parentId).parent_id;
            }
            (groups.get(parentId) || groups.get(state.root.id)).children.push(region);
        }
        return [...groups.values()];
    }

    function parentOptions(parents, selected = '') {
        return parents.map(({ id, name }) => `<option value="${E(id)}"${id === selected ? ' selected' : ''}>${E(name)}</option>`).join('');
    }

    function regionRow(region, parents) {
        const isSecond = region.level !== 1;
        const isRoot = region.id === state.root.id;
        const historicalParent = isSecond && !parents.some(parent => parent.id === region.parent_id);
        return `<form class="region-row region-fields" data-id="${E(region.id)}" data-parent-id="${E(region.parent_id)}" aria-label="编辑${E(region.name)}">
            <label class="region-field">地域名称 <input name="name" value="${E(region.name)}" maxlength="40"${isRoot ? ' readonly' : ' required'}></label>
            ${isSecond ? `<label class="region-field">归属一级标签
                <select name="parent_id" required>${historicalParent ? `<option value="${E(region.parent_id)}" selected>保留历史归属</option>` : ''}${parentOptions(parents, region.parent_id)}</select>
            </label>` : ''}
            <label class="region-field">中心经度 <input name="lng" type="number" step="any" min="-180" max="180" value="${E(region.center.lng)}" required></label>
            <label class="region-field">中心纬度 <input name="lat" type="number" step="any" min="-90" max="90" value="${E(region.center.lat)}" required></label>
            <div class="region-actions">
                <button class="action-btn" type="submit">保存</button>
                ${isRoot ? '' : '<button class="action-btn region-delete" type="button">删除</button>'}
            </div>
        </form>`;
    }

    function syncAddRegionParent(form) {
        const parent = form.elements.parent_id;
        const isSecond = form.elements.level.value === '2';
        parent.closest('label').hidden = !isSecond;
        parent.disabled = !isSecond;
        parent.required = isSecond;
    }

    function renderRegions(expandId, focusId) {
        const container = document.getElementById('regionsList');
        if (!container || !state.root) return;
        const openGroups = new Map(Array.from(container.querySelectorAll('.region-group'), group => [group.dataset.regionId, group.open]));
        const groups = getRegionGroups();
        const parents = groups.map(group => group.parent);
        container.innerHTML = groups.map(({ parent, children, isRoot }) => {
            const open = parent.id === expandId || (openGroups.get(parent.id) ?? isRoot);
            return `<details class="region-group" data-region-id="${E(parent.id)}"${open ? ' open' : ''}>
                <summary class="region-group-summary"><strong>${E(parent.name)}</strong>
                    <span class="region-level">${isRoot ? '一级 · 内置' : '一级'}</span>
                    <span class="region-count">${children.length} 个二级标签</span>
                </summary>
                <div class="region-group-body">
                    ${regionRow(parent, parents)}
                    ${children.length ? `<ul class="region-children" aria-label="二级地域标签">${children.map(child => `<li>${regionRow(child, parents)}</li>`).join('')}</ul>` : '<p class="region-empty">暂无二级标签</p>'}
                </div>
            </details>`;
        }).join('');

        const form = document.getElementById('addRegionForm');
        const select = form.elements.parent_id;
        const selected = select.value;
        select.innerHTML = '<option value="">请选择</option>' + parentOptions(parents, selected);
        form.querySelector('fieldset').disabled = false;
        syncAddRegionParent(form);
        if (focusId) {
            container.querySelector(`.region-row[data-id="${CSS.escape(focusId)}"] button[type="submit"]`)?.focus();
        }
    }

    async function loadRegions({ expandId, focusId } = {}) {
        let data;
        try {
            data = await api.request('/regions');
        } catch (err) {
            if (!state.root) document.getElementById('regionStatus').textContent = '地域标签加载失败，请刷新页面重试。';
            throw err;
        }
        state.root = { ...data.root, id: data.root.id || 'region-root', level: 1 };
        state.regions = Array.isArray(data.regions) ? data.regions : [];
        if (typeof REGION_OPTIONS !== 'undefined') {
            REGION_OPTIONS.splice(0, REGION_OPTIONS.length, ...state.regions.map(region => region.name));
        }
        renderRegions(expandId, focusId);
        document.getElementById('regionStatus').textContent = '';
        return data;
    }

    function regionFields(form) {
        return { lng: Number(form.elements.lng.value), lat: Number(form.elements.lat.value) };
    }

    let regionSaving = false;
    async function saveRegionAction(button, action) {
        if (regionSaving) return;
        regionSaving = true;
        if (button) button.disabled = true;
        const status = document.getElementById('regionStatus');
        status.classList.remove('region-status-error');
        status.textContent = '正在保存…';
        try {
            const message = await action();
            status.textContent = message;
        } catch (err) {
            status.textContent = err.message;
            status.classList.add('region-status-error');
            showToast(err.message, 'error');
        } finally {
            if (button) button.disabled = false;
            regionSaving = false;
        }
    }

    async function load() {
        const jobs = [loadRoles(), loadRegions()];
        const results = await Promise.allSettled(jobs);
        results.forEach((result, index) => {
            if (result.status === 'rejected') showToast(`加载${index ? '地域' : '角色'}配置失败：${result.reason.message}`, 'error');
        });
    }

    function init() {
        document.getElementById('rolePermissionsList')?.addEventListener('click', async event => {
            const card = event.target.closest('.role-card');
            if (!card) return;
            const code = card.dataset.code;
            if (event.target.closest('.role-save')) {
                try {
                    const name = card.querySelector('.role-name').value.trim();
                    if (!name) throw new Error('角色名称不能为空');
                    await api.request(`/roles/${encodeURIComponent(code)}`, {
                        method: 'PUT', body: JSON.stringify({ name, tier: card.querySelector('.role-tier').value, permissions: readPermissions(card) })
                    });
                    await loadRoles();
                    await loadUsers();
                    showToast('角色权限已保存', 'success');
                } catch (err) { showToast(err.message, 'error'); }
            }
            if (event.target.closest('.role-delete')) {
                if (!confirm(`确定删除角色“${card.querySelector('.role-name').value}”吗？已分配给用户的角色不能删除。`)) return;
                try {
                    await api.request(`/roles/${encodeURIComponent(code)}`, { method: 'DELETE' });
                    await loadRoles();
                    showToast('角色已删除', 'success');
                } catch (err) { showToast(err.message, 'error'); }
            }
        });
        const addRoleBtn = document.getElementById('addRoleBtn');
        addRoleBtn?.addEventListener('click', () => {
            if (document.getElementById('newRoleForm')) return;
            addRoleBtn.insertAdjacentHTML('afterend', `<form id="newRoleForm" class="role-create-form">
                <div class="role-fields">
                    <label class="role-field">角色代码 <input name="code" pattern="[a-z][a-z0-9_\\-]{1,31}" maxlength="32" required placeholder="inspector"></label>
                    <label class="role-field">角色名称 <input name="name" maxlength="40" required placeholder="巡检员"></label>
                    <label class="role-field">基础级别 <select name="tier"><option value="normal">普通</option><option value="advanced">高级</option></select></label>
                </div>
                <div class="role-card-actions">
                    <button type="button" class="action-btn role-create-cancel">取消</button>
                    <button type="submit" class="action-btn add-btn">创建角色</button>
                </div></form>`);
            document.getElementById('newRoleForm').querySelector('input').focus();
        });
        document.getElementById('settingsPanel')?.addEventListener('click', event => {
            if (event.target.closest('.role-create-cancel')) document.getElementById('newRoleForm')?.remove();
        });
        document.getElementById('settingsPanel')?.addEventListener('submit', async event => {
            if (event.target.id !== 'newRoleForm') return;
            event.preventDefault();
            const form = event.target;
            try {
                await api.request('/roles', { method: 'POST', body: JSON.stringify({
                    code: form.elements.code.value.trim(), name: form.elements.name.value.trim(),
                    tier: form.elements.tier.value, permissions: emptyPermissions()
                }) });
                form.remove();
                await loadRoles();
                showToast('角色已创建，默认无写权限', 'success');
            } catch (err) { showToast(err.message, 'error'); }
        });
        document.getElementById('regionsList')?.addEventListener('submit', event => {
            const form = event.target.closest('.region-row');
            if (!form) return;
            event.preventDefault();
            const payload = regionFields(form);
            if (form.dataset.id !== state.root.id) payload.name = form.elements.name.value.trim();
            const parent = form.elements.parent_id;
            if (parent && parent.value !== form.dataset.parentId) payload.parent_id = parent.value;
            saveRegionAction(event.submitter, async () => {
                await api.request(`/regions/${encodeURIComponent(form.dataset.id)}`, { method: 'PUT', body: JSON.stringify(payload) });
                await loadRegions({ expandId: payload.parent_id, focusId: form.dataset.id });
                return payload.parent_id ? '归属已更新。' : '地域配置已保存。';
            });
        });
        document.getElementById('regionsList')?.addEventListener('click', event => {
            const button = event.target.closest('.region-delete');
            if (!button || regionSaving) return;
            const form = button.closest('.region-row');
            if (!confirm(`确定删除“${form.elements.name.value}”吗？`)) return;
            saveRegionAction(button, async () => {
                await api.request(`/regions/${encodeURIComponent(form.dataset.id)}`, { method: 'DELETE' });
                await loadRegions();
                return '地域标签已删除。';
            });
        });
        const addRegionForm = document.getElementById('addRegionForm');
        addRegionForm?.elements.level.addEventListener('change', () => syncAddRegionParent(addRegionForm));
        addRegionForm?.addEventListener('submit', event => {
            event.preventDefault();
            const form = event.target;
            const level = Number(form.elements.level.value);
            const payload = { name: form.elements.name.value.trim(), level, ...regionFields(form) };
            if (level === 2) payload.parent_id = form.elements.parent_id.value;
            saveRegionAction(event.submitter, async () => {
                const { region } = await api.request('/regions', { method: 'POST', body: JSON.stringify(payload) });
                form.reset();
                form.elements.parent_id.value = '';
                syncAddRegionParent(form);
                await loadRegions({ expandId: payload.parent_id || region.id });
                return `已添加地域标签“${region.name}”。`;
            });
        });
    }
    window.AdminConfiguration = { init, load, loadRoles, loadRegions, getRegionGroups, state };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
