// One region per draft and PUT; the revision and per-point limit are shared.
async function openPointTagEditor() {
    const dialog = document.getElementById('pointTagsDialog');
    if (!canManageConsoleOperations() || dialog.open) return;
    const fields = document.getElementById('pointTagFields');
    const rows = document.getElementById('pointTagRows');
    const region = document.getElementById('pointTagRegion');
    const limit = document.getElementById('pointTagLimit');
    const status = document.getElementById('pointTagMessage');
    const add = document.getElementById('addPointTag');
    const save = document.getElementById('savePointTags');
    const cancel = document.getElementById('cancelPointTags');
    const draft = new Set();
    let config;
    let draftRegion;
    let saving = false;

    function appendTag(original) {
        const tag = original ? { id: original.id, name: original.name, color: original.color }
            : { name: '', color: config.palette[draft.size % config.palette.length] };
        draft.add(tag);
        const row = document.createElement('div');
        row.className = 'tag-editor-row';
        const name = document.createElement('input');
        name.type = 'text';
        name.value = tag.name;
        name.placeholder = '标签名称';
        name.setAttribute('aria-label', '标签名称');
        name.oninput = () => { tag.name = name.value; };
        const color = document.createElement('button');
        color.type = 'button';
        color.textContent = '底色';
        window.PointTags.colorize(color, tag.color);
        const palette = document.createElement('div');
        palette.className = 'tag-palette';
        palette.hidden = true;
        function togglePalette() {
            palette.hidden = !palette.hidden;
            color.setAttribute('aria-expanded', String(!palette.hidden));
            if (palette.hidden) return;
            palette.replaceChildren(...config.palette.map(hex => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'tag-swatch';
                button.setAttribute('aria-label', `底色 ${hex}`);
                button.setAttribute('aria-pressed', String(tag.color === hex));
                if (tag.color === hex) button.textContent = '✓';
                window.PointTags.colorize(button, hex);
                button.onclick = () => {
                    tag.color = hex;
                    window.PointTags.colorize(color, hex);
                    togglePalette();
                    color.focus();
                };
                return button;
            }));
        }
        color.setAttribute('aria-expanded', 'false');
        color.onclick = togglePalette;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'tag-remove';
        remove.textContent = '删除';
        remove.onclick = () => {
            if (original && !window.confirm(`删除“${original.name}”？保存后将解除${draftRegion ? `“${draftRegion}”内` : ''}所有点位与该标签的关联，无法撤销。`)) return;
            draft.delete(tag);
            row.remove();
            add.disabled = false;
            add.focus();
        };
        row.append(name, color, remove, palette);
        rows.append(row);
        add.disabled = draft.size >= 200;
        if (!original) name.focus();
    }

    region.replaceChildren();
    region.onchange = null;
    rows.replaceChildren();
    limit.value = '';
    fields.disabled = save.disabled = true;
    cancel.disabled = false;
    status.textContent = '正在读取标签…';
    cancel.onclick = () => dialog.close();
    dialog.oncancel = event => { if (saving) event.preventDefault(); };
    dialog.showModal();
    const request = api.getPointTagConfig();
    dialog.pendingRequest = request;
    try {
        config = await request;
        if (!dialog.open || dialog.pendingRequest !== request) return;
        const { regions, tags, defaultRegion } = window.PointTags.directory(config);
        if (regions && !regions.length) throw new Error('没有可管理的地域');
        if (!Array.isArray(config.palette) || !config.palette.length || !config.palette.every(window.PointTags.isTagColor)) {
            throw new Error('标签色板不可用');
        }
        window.PointTags.regionOptions(region, regions || ['旧版共享目录'], defaultRegion || '旧版共享目录');
        region.disabled = !regions || regions.length === 1;
        limit.value = config.max_per_point;
        let snapshot;
        function loadRegion(name) {
            draftRegion = name;
            if (regions) region.value = name;
            draft.clear();
            rows.replaceChildren();
            tags.filter(tag => !regions || tag.region === name).forEach(appendTag);
            snapshot = JSON.stringify([...draft]);
            add.disabled = draft.size >= 200;
            status.textContent = '';
        }
        loadRegion(regions?.includes(defaultRegion) ? defaultRegion : regions?.[0]);
        region.onchange = () => {
            if (!regions?.includes(region.value) || save.disabled ||
                (JSON.stringify([...draft]) !== snapshot && !window.confirm(`放弃“${draftRegion}”未保存的标签修改并切换地域？`))) {
                region.value = draftRegion;
                return;
            }
            loadRegion(region.value);
        };
        add.onclick = () => { if (draft.size < 200) appendTag(); };
        fields.disabled = save.disabled = false;
        status.textContent = '';
    } catch (err) {
        if (dialog.pendingRequest === request) status.textContent = `加载失败：${err.message}。请关闭后重试。`;
        return;
    }

    save.onclick = async () => {
        if (save.disabled || !canManageConsoleOperations()) return;
        const tags = [...draft].map(tag => ({ ...tag, name: tag.name.trim() }));
        const max = Number(limit.value);
        if (!Number.isInteger(max) || max < 1 || max > 24) {
            status.textContent = '每点最多标签数须为 1–24 的整数。';
            limit.focus();
            return;
        }
        const names = new Set();
        for (const [index, tag] of tags.entries()) {
            const name = tag.name.toLowerCase();
            if (!name || [...tag.name].length > 24 || names.has(name)) {
                status.textContent = names.has(name) ? `第 ${index + 1} 个标签与其他标签重名。`
                    : `第 ${index + 1} 个标签名称须为 1–24 个字符。`;
                rows.children[index].querySelector('input').focus();
                return;
            }
            names.add(name);
        }
        const payload = { revision: config.revision, region: draftRegion, max_per_point: max, tags };
        saving = save.disabled = fields.disabled = cancel.disabled = true;
        status.textContent = '正在保存…';
        try {
            await api.updatePointTagConfig(payload);
        } catch (err) {
            const conflict = err.status === 409;
            status.textContent = conflict ? '标签已被他人修改。请记录草稿，关闭后重新打开再编辑。' : `保存失败：${err.message}`;
            save.disabled = conflict;
            fields.disabled = false;
            return;
        } finally {
            saving = cancel.disabled = false;
        }
        dialog.close();
        showToast('点位标签已保存', 'success');
        await loadPoints();
    };
}
