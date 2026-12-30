// Shared by the point map and the desktop console. Never interpolate names into markup.
(function () {
    'use strict';

    // Only the legacy response has no region information at all. An empty scope
    // is not a legacy catalog and must not allow an unscoped replacement.
    function directory(config) {
        if (!Array.isArray(config.tags)) throw new Error('标签目录格式错误');
        if (config.regions === undefined && !config.default_region && !config.tags.some(tag => tag.region)) {
            return { tags: config.tags, regions: null };
        }
        if (!Array.isArray(config.regions)) throw new Error('缺少标签地域范围');
        const regions = [...new Set(config.regions.filter(name => typeof name === 'string' && name.trim()))];
        const tags = config.tags.filter(tag => regions.includes(tag.region));
        return { tags, regions, defaultRegion: config.default_region };
    }

    function regionOptions(select, regions, selected) {
        select.replaceChildren(...regions.map(name => {
            const option = document.createElement('option');
            option.value = option.textContent = name;
            return option;
        }));
        select.value = selected;
    }

    function isTagColor(color) {
        return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
    }

    function colorize(node, color) {
        const hex = isTagColor(color) ? color : '#E2E8F0';
        // WCAG relative luminance: choose whichever of black and white has higher contrast.
        const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
            const value = parseInt(pair, 16) / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        node.style.backgroundColor = hex;
        const blackContrast = (luminance + 0.05) / 0.05;
        const whiteContrast = 1.05 / (luminance + 0.05);
        node.style.color = blackContrast > whiteContrast ? '#000' : '#fff';
    }

    function chip(tag) {
        const node = document.createElement('span');
        node.className = 'point-tag';
        node.textContent = tag.name;
        colorize(node, tag.color);
        return node;
    }

    function inRegion(tags, region) {
        return (tags || []).filter(tag => !tag.region || tag.region === region);
    }

    function matchesFilter(point, selected) {
        // A resolved list takes precedence over old associations retained after a move.
        if (!Array.isArray(point.tags)) return point.tag_ids?.some(id => selected.has(id));
        return inRegion(point.tags, point.region).some(tag => selected.has(tag.id));
    }

    function render(container, tags, region) {
        container.replaceChildren(...inRegion(tags, region).map(chip));
    }

    function node(type, className, text) {
        const item = document.createElement(type);
        item.className = className;
        if (text) item.textContent = text;
        return item;
    }

    // Filters are unbounded; editing compares sets rather than checkbox order.
    function picker(host, tags, { selected = [], limit = Infinity, onChange, regions, region }) {
        const original = new Set(selected);
        const ids = new Set(original);
        const details = node('details', 'tag-picker');
        const summary = node('summary', 'tag-summary');
        const panel = node('div', 'tag-options');
        const search = node('input', 'tag-search');
        search.type = 'search';
        search.placeholder = '搜索标签';
        search.setAttribute('aria-label', search.placeholder);
        const clear = node('button', 'tag-clear', '清空');
        clear.type = 'button';
        const list = node('div', 'tag-list');
        const empty = node('div', 'tag-empty', '无匹配标签');
        const preview = node('div', 'point-tags');
        const groups = new Map();
        if (regions?.length > 1) {
            search.placeholder = '搜索地域或标签';
            search.setAttribute('aria-label', search.placeholder);
            for (const name of regions) {
                if (!tags.some(tag => tag.region === name)) continue;
                const group = node('details', 'tag-region');
                group.open = true;
                group.append(node('summary', 'tag-region-name', name));
                groups.set(name, group);
                list.append(group);
            }
        }
        const options = tags.map(tag => {
            const label = node('label', 'tag-option');
            const input = node('input', 'tag-checkbox');
            input.type = 'checkbox';
            input.value = tag.id;
            input.onchange = () => {
                if (!input.checked) ids.delete(tag.id);
                else if (ids.size < limit) ids.add(tag.id);
                update();
                onChange?.([...ids]);
            };
            label.append(input, chip(tag));
            const group = groups.get(tag.region);
            if (group) input.setAttribute('aria-label', `${tag.region}：${tag.name}`);
            (group || list).append(label);
            return { tag, label, input };
        });
        function update() {
            for (const { tag, input } of options) {
                input.checked = ids.has(tag.id);
                input.disabled = !input.checked && ids.size >= limit;
            }
            clear.disabled = ids.size === 0;
            summary.dataset.active = String(ids.size > 0);
            if (onChange) {
                summary.textContent = ids.size ? `标签 ${ids.size}` : '标签';
            } else {
                summary.textContent = `已选 ${ids.size} 个，最多 ${limit} 个`;
                if (ids.size > limit) summary.textContent += '（保留原值或减至上限）';
                render(preview, tags.filter(tag => ids.has(tag.id)), region);
            }
        }
        search.oninput = () => {
            const query = search.value.trim().toLowerCase();
            const visibleRegions = new Set();
            for (const { tag, label } of options) {
                label.hidden = !tag.name.toLowerCase().includes(query) &&
                    !(groups.has(tag.region) && tag.region.toLowerCase().includes(query));
                if (!label.hidden) visibleRegions.add(tag.region);
            }
            for (const [name, group] of groups) {
                group.hidden = !visibleRegions.has(name);
                if (query && !group.hidden) group.open = true;
            }
            empty.hidden = options.some(({ label }) => !label.hidden);
        };
        clear.onclick = () => {
            ids.clear();
            update();
            onChange?.([]);
        };
        details.onkeydown = event => {
            if (event.key === 'Enter' && event.target === search) event.preventDefault();
            if (event.key === 'Escape' && details.open) {
                event.preventDefault();
                event.stopPropagation();
                details.open = false;
                summary.focus();
            }
        };
        empty.hidden = true;
        panel.append(search, clear, list, empty);
        details.append(summary, panel);
        host.replaceChildren(details, preview);
        update();
        return () => {
            if (ids.size === original.size && [...ids].every(id => original.has(id))) return;
            if (ids.size > limit) throw new Error(`每个点位最多选择 ${limit} 个标签`);
            return [...ids];
        };
    }

    document.addEventListener('click', event => {
        document.querySelectorAll('.tag-picker[open]').forEach(details => {
            if (!details.contains(event.target)) details.open = false;
        });
    });
    // Directory names are shared. If unavailable, only use tags on already authorized points.
    async function populateFilter(host, points, selected, onChange, isCurrent) {
        host.hidden = true;
        let tags, regions;
        try {
            ({ tags, regions } = directory(await api.getPointTagConfig()));
        } catch { /* keep point search and filtering available without the directory */ }
        if (!isCurrent()) return;
        if (!Array.isArray(tags)) {
            const available = new Map();
            for (const point of points) {
                for (const tag of inRegion(point.tags, point.region)) {
                    available.set(tag.id, { ...tag, region: point.region });
                }
            }
            tags = [...available.values()];
            regions = [...new Set(tags.map(tag => tag.region).filter(Boolean))];
        }
        const retained = selected.filter(id => tags.some(tag => tag.id === id));
        if (tags.length) {
            picker(host, tags, { selected: retained, onChange, regions });
            host.hidden = false;
        } else {
            host.replaceChildren();
        }
        if (retained.length !== selected.length) onChange(retained);
    }

    window.PointTags = { directory, regionOptions, inRegion, matchesFilter, render, colorize, isTagColor, picker, populateFilter };
})();
