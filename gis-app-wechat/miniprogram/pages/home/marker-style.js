/**
 * 点位图标样式解析，逐行对齐 iOS MarkerStyle。
 * 先匹配服务端 marker_rules，再回退到进度颜色 / 验收状态 / 派单状态。
 */

const MARKER_KEYS = ['green', 'yellow', 'blue', 'orange', 'magenta', 'gray'];

// 与 lib/system-settings.js DEFAULT_MARKER_COLORS 保持一致。
const DEFAULT_MARKER_COLORS = {
  green: { outer: '#4CAF50', inner: '#7BC67E' },
  yellow: { outer: '#F0C830', inner: '#F5DC60' },
  blue: { outer: '#3B82F6', inner: '#93C5FD' },
  orange: { outer: '#F07830', inner: '#F5A060' },
  magenta: { outer: '#F40BDC', inner: '#FA8FEF' },
  gray: { outer: '#8E98A3', inner: '#B6BEC6' }
};

// iOS MarkerStyle.resolve 在自定义颜色缺失时使用的灰色兜底。
const FALLBACK_MARKER_STYLE = { outerHex: '#6B7280', innerHex: '#D1D5DB' };

const URGENCY_MARKER_KEYS = {
  urgent: 'magenta',
  important: 'orange',
  minor: 'yellow'
};

const ACCEPTANCE_MARKER_KEYS = {
  pending_acceptance: 'yellow',
  rectification_required: 'orange',
  accepted: 'green'
};

function normalizeUrgency(value) {
  const text = String(value === undefined || value === null ? '' : value).trim().toLowerCase();
  if (text === 'urgent' || text === 'important' || text === 'minor') return text;
  return 'minor';
}

function normalizeAcceptanceStatus(value) {
  const text = String(value === undefined || value === null ? '' : value).trim().toLowerCase();
  if (text === 'pending_acceptance' || text === '待验收') return 'pending_acceptance';
  if (text === 'rectification_required' || text === '验收需整改') return 'rectification_required';
  if (text === 'accepted' || text === '验收通过') return 'accepted';
  return text || 'pending_acceptance';
}

function pointColor(point) {
  return String(point && point.color ? point.color : '').trim().toLowerCase();
}

function pointAcceptanceStatus(point) {
  if (!point) return 'pending_acceptance';
  return normalizeAcceptanceStatus(
    point.acceptanceStatus !== undefined ? point.acceptanceStatus : point.acceptance_status
  );
}

function matchesRule(rule, point) {
  if (!rule || !rule.enabled) return false;
  const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
  if (conditions.length === 0) return false;

  const color = pointColor(point);
  const urgency = normalizeUrgency(point.urgency);
  const acceptanceStatus = pointAcceptanceStatus(point);

  const results = conditions.map(function (condition) {
    if (!condition || !condition.field) return false;
    const expected = String(condition.value === undefined || condition.value === null ? '' : condition.value)
      .trim()
      .toLowerCase();
    let actual;
    switch (condition.field) {
      case 'color':
        actual = color;
        break;
      case 'urgency':
        actual = urgency;
        break;
      case 'acceptance_status':
        actual = acceptanceStatus;
        break;
      default:
        return false;
    }
    return actual === expected;
  });

  return rule.logic === 'or' ? results.some(Boolean) : results.every(Boolean);
}

function markerKey(point, mode, rules) {
  const list = Array.isArray(rules) ? rules : [];
  for (let index = 0; index < list.length; index += 1) {
    if (matchesRule(list[index], point)) {
      return list[index].markerKey;
    }
  }

  if (mode === 'acceptance') {
    return ACCEPTANCE_MARKER_KEYS[pointAcceptanceStatus(point)] || 'yellow';
  }

  const color = pointColor(point);
  switch (color) {
    case 'green':
      return 'green';
    case 'temporary':
      return 'blue';
    case 'red':
      return 'gray';
    case 'yellow':
    case 'blue':
      return URGENCY_MARKER_KEYS[normalizeUrgency(point.urgency)] || 'yellow';
    default:
      return 'orange';
  }
}

function safeHex(value, fallback) {
  const text = String(value === undefined || value === null ? '' : value).trim();
  if (/^#[0-9a-fA-F]{3}$/.test(text) || /^#[0-9a-fA-F]{6}$/.test(text)) return text;
  return fallback;
}

function resolveMarkerStyle(key, colors) {
  const palette = colors || {};
  const color = palette[key];
  if (!color) return Object.assign({}, FALLBACK_MARKER_STYLE);
  return {
    outerHex: safeHex(color.outer || color.outerHex, FALLBACK_MARKER_STYLE.outerHex),
    innerHex: safeHex(color.inner || color.innerHex, FALLBACK_MARKER_STYLE.innerHex)
  };
}

function isMarkerKey(key) {
  return MARKER_KEYS.indexOf(String(key || '')) >= 0;
}

module.exports = {
  MARKER_KEYS: MARKER_KEYS,
  DEFAULT_MARKER_COLORS: DEFAULT_MARKER_COLORS,
  FALLBACK_MARKER_STYLE: FALLBACK_MARKER_STYLE,
  URGENCY_MARKER_KEYS: URGENCY_MARKER_KEYS,
  ACCEPTANCE_MARKER_KEYS: ACCEPTANCE_MARKER_KEYS,
  normalizeUrgency: normalizeUrgency,
  normalizeAcceptanceStatus: normalizeAcceptanceStatus,
  markerKey: markerKey,
  matchesRule: matchesRule,
  resolveMarkerStyle: resolveMarkerStyle,
  isMarkerKey: isMarkerKey
};
