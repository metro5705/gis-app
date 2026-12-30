/**
 * 点位展示模型：状态文案、搜索、列表行。与 iOS PointsStore / PointListScreen 对齐。
 */

const markerStyle = require('./marker-style');

const FALLBACK_STATUSES = {
  constructionOrder: ['green', 'yellow', 'blue', 'temporary', 'red'],
  constructionLabels: {
    green: '已完工',
    yellow: '待割接',
    blue: '待施工',
    temporary: '临时处理',
    red: '无法完工'
  },
  urgencyLabels: {
    urgent: '建设派单',
    important: '维护派单',
    minor: '待派单'
  },
  acceptanceOrder: ['pending_acceptance', 'rectification_required', 'accepted'],
  acceptanceLabels: {
    pending_acceptance: '待验收',
    rectification_required: '验收需整改',
    accepted: '验收通过'
  }
};

const DEFAULT_MAP_DISPLAY = {
  zoom_indicator_visible: true,
  label_hide_zoom_threshold: 11,
  viewport_culling_threshold: 150,
  always_show_labels: false,
  default_zoom: 12
};

function arrayOr(value, fallback) {
  return Array.isArray(value) ? value.slice() : fallback.slice();
}

function objectOr(value, fallback) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return Object.assign({}, fallback);
  return Object.assign({}, value);
}

function readFirst(source, keys) {
  if (!source || typeof source !== 'object') return undefined;
  for (let index = 0; index < keys.length; index += 1) {
    if (source[keys[index]] !== undefined) return source[keys[index]];
  }
  return undefined;
}

function normalizeStatuses(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    constructionOrder: arrayOr(
      readFirst(source, ['construction_order', 'constructionOrder']),
      FALLBACK_STATUSES.constructionOrder
    ),
    constructionLabels: objectOr(
      readFirst(source, ['construction_labels', 'constructionLabels']),
      FALLBACK_STATUSES.constructionLabels
    ),
    urgencyLabels: objectOr(
      readFirst(source, ['urgency_labels', 'urgencyLabels']),
      FALLBACK_STATUSES.urgencyLabels
    ),
    acceptanceOrder: arrayOr(
      readFirst(source, ['acceptance_order', 'acceptanceOrder']),
      FALLBACK_STATUSES.acceptanceOrder
    ),
    acceptanceLabels: objectOr(
      readFirst(source, ['acceptance_labels', 'acceptanceLabels']),
      FALLBACK_STATUSES.acceptanceLabels
    )
  };
}

function normalizeMapDisplay(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const labelThreshold = Number(readFirst(source, ['label_hide_zoom_threshold', 'labelHideZoomThreshold']));
  const cullingThreshold = Number(readFirst(source, ['viewport_culling_threshold', 'viewportCullingThreshold']));
  const defaultZoom = Number(readFirst(source, ['default_zoom', 'defaultZoom']));
  const alwaysShow = readFirst(source, ['always_show_labels', 'alwaysShowLabels']);
  const zoomIndicator = readFirst(source, ['zoom_indicator_visible', 'zoomIndicatorVisible']);

  return {
    zoom_indicator_visible: zoomIndicator === undefined ? DEFAULT_MAP_DISPLAY.zoom_indicator_visible : !!zoomIndicator,
    label_hide_zoom_threshold: isFinite(labelThreshold)
      ? labelThreshold
      : DEFAULT_MAP_DISPLAY.label_hide_zoom_threshold,
    viewport_culling_threshold: isFinite(cullingThreshold)
      ? Math.max(0, Math.round(cullingThreshold))
      : DEFAULT_MAP_DISPLAY.viewport_culling_threshold,
    always_show_labels: alwaysShow === undefined ? DEFAULT_MAP_DISPLAY.always_show_labels : !!alwaysShow,
    default_zoom: isFinite(defaultZoom)
      ? Math.min(20, Math.max(3, Math.round(defaultZoom)))
      : DEFAULT_MAP_DISPLAY.default_zoom
  };
}

function normalizeMode(value) {
  if (value === 'construction' || value === 'acceptance') return value;
  return '';
}

function normalizeStringList(value) {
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

function normalizePoint(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const acceptanceRaw = source.acceptance_status !== undefined
    ? source.acceptance_status
    : source.acceptanceStatus;
  return {
    id: String(source.id !== undefined ? source.id : (source._id || '')),
    name: String(source.name === undefined || source.name === null ? '' : source.name),
    color: String(source.color === undefined || source.color === null ? 'blue' : source.color).trim().toLowerCase(),
    urgency: markerStyle.normalizeUrgency(source.urgency),
    lng: Number(source.lng !== undefined ? source.lng : source.longitude),
    lat: Number(source.lat !== undefined ? source.lat : source.latitude),
    reporter: String(source.reporter === undefined || source.reporter === null ? '' : source.reporter),
    remark: String(source.remark === undefined || source.remark === null ? '' : source.remark),
    acceptanceStatus: markerStyle.normalizeAcceptanceStatus(acceptanceRaw),
    batch: String(source.batch === undefined || source.batch === null ? '' : source.batch),
    region: String(source.region === undefined || source.region === null ? '' : source.region),
    imageCount: Math.max(0, Number(source.image_count !== undefined ? source.image_count : source.imageCount) || 0),
    createdAt: String(source.created_at !== undefined ? source.created_at : (source.createdAt || ''))
  };
}

function isMappable(point) {
  return !!point && isFinite(point.lng) && isFinite(point.lat) &&
    point.lng >= -180 && point.lng <= 180 && point.lat >= -90 && point.lat <= 90;
}

function statusLabel(point, mode, statuses) {
  const table = statuses || FALLBACK_STATUSES;
  if (mode === 'acceptance') {
    const key = markerStyle.normalizeAcceptanceStatus(point && point.acceptanceStatus);
    return table.acceptanceLabels[key] || key;
  }
  const color = point && point.color ? point.color : '';
  return table.constructionLabels[color] || color;
}

function urgencyLabel(point, statuses) {
  const table = statuses || FALLBACK_STATUSES;
  const key = markerStyle.normalizeUrgency(point && point.urgency);
  return table.urgencyLabels[key] || key;
}

function searchableText(point, mode, statuses) {
  return [
    point.name,
    point.reporter,
    point.remark,
    statusLabel(point, mode, statuses),
    urgencyLabel(point, statuses)
  ].filter(function (item) {
    return !!item;
  }).join(' ');
}

function normalizeSearch(text) {
  return String(text === undefined || text === null ? '' : text).trim().toLowerCase();
}

function filterPoints(points, searchText, mode, statuses) {
  const list = Array.isArray(points) ? points : [];
  const term = normalizeSearch(searchText);
  if (!term) return list.slice();
  return list.filter(function (point) {
    return searchableText(point, mode, statuses).toLowerCase().indexOf(term) >= 0;
  });
}

function sortByCreatedDescending(points) {
  return points.slice().sort(function (left, right) {
    return (right.createdAt || '') > (left.createdAt || '') ? 1 : ((right.createdAt || '') < (left.createdAt || '') ? -1 : 0);
  });
}

function searchResults(points, searchText, mode, statuses, limit) {
  const term = normalizeSearch(searchText);
  if (!term) return [];
  const max = isFinite(Number(limit)) ? Number(limit) : 50;
  return sortByCreatedDescending(filterPoints(points, term, mode, statuses)).slice(0, max);
}

// 地图搜索下拉：iOS 固定展示“派单状态 · 进度/验收状态”。
function searchMeta(point, mode, statuses) {
  return [urgencyLabel(point, statuses), statusLabel(point, mode, statuses)]
    .filter(function (item) { return !!item; })
    .join(' · ');
}

// 列表行：施工模式展示“进度状态 · 派单状态”，验收模式只展示验收状态。
function listMeta(point, mode, statuses) {
  const values = [statusLabel(point, mode, statuses)];
  if (mode === 'construction') values.push(urgencyLabel(point, statuses));
  return values.filter(function (item) { return !!item; }).join(' · ');
}

function toSearchResult(point, mode, statuses) {
  return {
    id: point.id,
    name: point.name,
    meta: searchMeta(point, mode, statuses)
  };
}

function toListRow(point, mode, statuses, colors, rules) {
  const key = markerStyle.markerKey(point, mode, rules);
  const style = markerStyle.resolveMarkerStyle(key, colors);
  return {
    id: point.id,
    name: point.name,
    meta: listMeta(point, mode, statuses),
    reporterText: point.reporter || '',
    imageCount: point.imageCount || 0,
    statusColor: style.outerHex
  };
}

module.exports = {
  FALLBACK_STATUSES: FALLBACK_STATUSES,
  DEFAULT_MAP_DISPLAY: DEFAULT_MAP_DISPLAY,
  normalizeStatuses: normalizeStatuses,
  normalizeMapDisplay: normalizeMapDisplay,
  normalizeMode: normalizeMode,
  normalizeStringList: normalizeStringList,
  normalizePoint: normalizePoint,
  isMappable: isMappable,
  statusLabel: statusLabel,
  urgencyLabel: urgencyLabel,
  searchableText: searchableText,
  filterPoints: filterPoints,
  searchResults: searchResults,
  searchMeta: searchMeta,
  listMeta: listMeta,
  toSearchResult: toSearchResult,
  toListRow: toListRow
};
