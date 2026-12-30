/**
 * 筛选状态与持久化。键名与 iOS PointsStore 的 UserDefaults 键保持一致，
 * 筛选按施工/验收模式分别保存；派单状态只在施工模式生效。
 */

const STORAGE_KEYS = {
  colorsConstruction: 'gis_filter_colors_construction',
  colorsAcceptance: 'gis_filter_colors_acceptance',
  urgencies: 'gis_filter_urgencies',
  batches: 'gis_filter_batches',
  owner: 'gis_filter_owner',
  mode: 'gis.viewMode.v1'
};

const URGENCY_KEYS = ['urgent', 'important', 'minor'];

function normalizeStringArray(value) {
  if (!Array.isArray(value)) return [];
  const seen = {};
  const result = [];
  value.forEach(function (item) {
    const text = String(item === undefined || item === null ? '' : item).trim();
    if (!text || seen[text]) return;
    seen[text] = true;
    result.push(text);
  });
  return result;
}

function emptySelection() {
  return { colors: [], urgencies: [], batches: [] };
}

function normalizeSelection(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    colors: normalizeStringArray(source.colors),
    urgencies: normalizeStringArray(source.urgencies),
    batches: normalizeStringArray(source.batches)
  };
}

function colorsKey(mode) {
  return mode === 'acceptance' ? STORAGE_KEYS.colorsAcceptance : STORAGE_KEYS.colorsConstruction;
}

function defaultStorage() {
  if (typeof wx !== 'undefined' && wx &&
      typeof wx.getStorageSync === 'function' && typeof wx.setStorageSync === 'function') {
    return {
      get: function (key) {
        try { return wx.getStorageSync(key); } catch (error) { return undefined; }
      },
      set: function (key, value) {
        try { wx.setStorageSync(key, value); } catch (error) { /* 存储失败不阻塞页面 */ }
      }
    };
  }
  return {
    get: function () { return undefined; },
    set: function () {}
  };
}

function loadFilters(mode, storage) {
  const store = storage || defaultStorage();
  const selection = emptySelection();
  selection.colors = normalizeStringArray(store.get(colorsKey(mode)));
  selection.urgencies = mode === 'construction'
    ? normalizeStringArray(store.get(STORAGE_KEYS.urgencies))
    : [];
  selection.batches = normalizeStringArray(store.get(STORAGE_KEYS.batches));
  return selection;
}

function persistFilters(mode, selection, storage) {
  const store = storage || defaultStorage();
  const normalized = normalizeSelection(selection);
  store.set(colorsKey(mode), normalized.colors);
  // 验收模式不覆盖施工模式的派单筛选。
  if (mode === 'construction') {
    store.set(STORAGE_KEYS.urgencies, normalized.urgencies);
  }
  store.set(STORAGE_KEYS.batches, normalized.batches);
}

function clearFilters(storage) {
  const store = storage || defaultStorage();
  store.set(STORAGE_KEYS.colorsConstruction, []);
  store.set(STORAGE_KEYS.colorsAcceptance, []);
  store.set(STORAGE_KEYS.urgencies, []);
  store.set(STORAGE_KEYS.batches, []);
}

/**
 * 筛选偏好按账号隔离：同一台设备换账号登录时，旧账号的筛选不能继续隐藏新账号的点位。
 * 返回 true 表示检测到账号切换并已清空。
 */
function ensureFilterOwner(userId, storage) {
  const store = storage || defaultStorage();
  const id = String(userId === undefined || userId === null ? '' : userId).trim();
  if (!id) return false;
  const previous = String(store.get(STORAGE_KEYS.owner) || '').trim();
  if (previous && previous !== id) {
    clearFilters(store);
    store.set(STORAGE_KEYS.owner, id);
    return true;
  }
  if (!previous) store.set(STORAGE_KEYS.owner, id);
  return false;
}

function loadStoredMode(fallback) {
  const stored = defaultStorage().get(STORAGE_KEYS.mode);
  if (stored === 'construction' || stored === 'acceptance') return stored;
  return fallback || '';
}

function persistMode(mode) {
  if (mode === 'construction' || mode === 'acceptance') {
    defaultStorage().set(STORAGE_KEYS.mode, mode);
  }
}

function activeFilterCount(selection) {
  const normalized = normalizeSelection(selection);
  return normalized.colors.length + normalized.urgencies.length + normalized.batches.length;
}

function statusOptions(mode, statuses, selectedColors) {
  const table = statuses || {};
  const order = mode === 'acceptance'
    ? (table.acceptanceOrder || [])
    : (table.constructionOrder || []);
  const labels = mode === 'acceptance'
    ? (table.acceptanceLabels || {})
    : (table.constructionLabels || {});
  return order.map(function (key) {
    return {
      key: key,
      label: labels[key] || key,
      selected: selectedColors.indexOf(key) >= 0
    };
  });
}

function buildSections(mode, statuses, batches, selection) {
  const normalized = normalizeSelection(selection);
  const sections = [{
    key: 'colors',
    title: mode === 'acceptance' ? '验收状态' : '进度状态',
    options: statusOptions(mode, statuses, normalized.colors)
  }];

  if (mode === 'construction') {
    const urgencyLabels = (statuses && statuses.urgencyLabels) || {};
    sections.push({
      key: 'urgencies',
      title: '派单状态',
      options: URGENCY_KEYS.map(function (key) {
        return {
          key: key,
          label: urgencyLabels[key] || key,
          selected: normalized.urgencies.indexOf(key) >= 0
        };
      })
    });
  }

  const batchKeys = normalizeStringArray(batches);
  if (batchKeys.length > 0) {
    sections.push({
      key: 'batches',
      title: '批次',
      options: batchKeys.map(function (key) {
        return {
          key: key,
          label: key,
          selected: normalized.batches.indexOf(key) >= 0
        };
      })
    });
  }
  return sections;
}

function selectionFromSections(sections) {
  const selection = emptySelection();
  const list = Array.isArray(sections) ? sections : [];
  list.forEach(function (section) {
    if (!section || !Array.isArray(section.options)) return;
    const target = section.key === 'colors'
      ? selection.colors
      : (section.key === 'urgencies' ? selection.urgencies : selection.batches);
    section.options.forEach(function (option) {
      if (option && option.selected) target.push(String(option.key));
    });
  });
  return selection;
}

function buildQuery(selection, mode) {
  const normalized = normalizeSelection(selection);
  const params = ['view_mode=' + encodeURIComponent(mode === 'acceptance' ? 'acceptance' : 'construction')];
  if (normalized.colors.length > 0) {
    params.push('color=' + encodeURIComponent(normalized.colors.join(',')));
  }
  if (mode === 'construction' && normalized.urgencies.length > 0) {
    params.push('urgency=' + encodeURIComponent(normalized.urgencies.join(',')));
  }
  if (normalized.batches.length > 0) {
    params.push('batch=' + encodeURIComponent(normalized.batches.join(',')));
  }
  return params.join('&');
}

module.exports = {
  STORAGE_KEYS: STORAGE_KEYS,
  URGENCY_KEYS: URGENCY_KEYS,
  normalizeStringArray: normalizeStringArray,
  emptySelection: emptySelection,
  normalizeSelection: normalizeSelection,
  loadFilters: loadFilters,
  persistFilters: persistFilters,
  clearFilters: clearFilters,
  ensureFilterOwner: ensureFilterOwner,
  loadStoredMode: loadStoredMode,
  persistMode: persistMode,
  activeFilterCount: activeFilterCount,
  statusOptions: statusOptions,
  buildSections: buildSections,
  selectionFromSections: selectionFromSections,
  buildQuery: buildQuery
};
