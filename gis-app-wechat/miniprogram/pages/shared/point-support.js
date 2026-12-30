/**
 * Shared point/detail/form support: bootstrap-derived labels & limits,
 * payload whitelisting, validation, media helpers and error normalization.
 * Native mini-program code only (no external libraries).
 */

const WORKLOAD_FIELDS = [
  { key: 'new_overhead_km', label: '新建架空（公里）' },
  { key: 'new_strand_without_pole_km', label: '新架钢绞线不立杆（公里）' },
  { key: 'no_strand_without_pole_km', label: '不架钢绞线不立杆（公里）' },
  { key: 'pole_replacement_8m_or_less_count', label: '电杆更换 8 米及以下（根）' },
  { key: 'pole_replacement_9m_or_more_count', label: '电杆更换 9 米及以上（根）' },
  { key: 'pole_raise_count', label: '电杆升高（处）' },
  { key: 'replace_suspension_wire_km', label: '更换吊线（公里）' },
  { key: 'overhead_cable_removal_1_2_roots_km', label: '架空光缆拆除 1–2 根（公里）' },
  { key: 'overhead_cable_removal_3plus_roots_km', label: '架空光缆拆除 3 根以上（公里）' },
  { key: 'pole_route_removal_km', label: '杆路拆除（公里）' },
  { key: 'pole_numbering_count', label: '电杆编号（根）' },
  { key: 'guy_wire_installation_count', label: '更换安装拉线（根）' },
  { key: 'protective_dam_reinforcement_count', label: '护墩加固（处）' },
  { key: 'pole_straightening_count', label: '电杆扶正（根）' },
  { key: 'ductway_reorganization_km_hole', label: '管道整治（公里.孔）' },
  { key: 'new_or_rebuilt_handhole_count', label: '新增改造人手井（个）' },
  { key: 'handhole_repair_count', label: '修复手井（个）' },
  { key: 'pipe_jacking_3_conduit_m', label: '顶管 3 硅管（米）' },
  { key: 'pipe_jacking_4_conduit_m', label: '顶管 4 硅管（米）' },
  { key: 'pipe_jacking_5_conduit_m', label: '顶管 5 硅管（米）' },
  { key: 'pipe_jacking_8_conduit_m', label: '顶管 8 硅管（米）' },
  { key: 'cross_road_buried_steel_or_pe_pipe_m', label: '跨路埋设钢管或 PE 管（米）' },
  { key: 'duct_cable_removal_recovery_km_rope', label: '管道光缆拆除回收（公里.条）' },
  { key: 'urban_duct_route_warning_sign_count', label: '城区管道路由警示牌（处）' },
  { key: 'handhole_numbering_stainless_count', label: '人手井编号不锈钢（个）' },
  { key: 'handhole_numbering_cement_count', label: '人手井编号水泥模块（个）' },
  { key: 'reinforced_concrete_encasement_m3', label: '钢筋混凝土包封（立方米）' },
  { key: 'concrete_road_break_restore_m2', label: '破复混凝土路面（平方米）' },
  { key: 'asphalt_road_break_restore_m2', label: '破复沥青路面（平方米）' },
  { key: 'duct_cable_laying_below_96core_km', label: '管道放缆 96 芯以下（公里）' },
  { key: 'duct_cable_laying_96core_or_more_km', label: '管道放缆 96 芯以上（公里）' },
  { key: 'direct_buried_reorganization_km', label: '直埋整治（公里）' },
  { key: 'add_marker_stone_count', label: '增加标石（个）' },
  { key: 'fiber_splicing_core_count', label: '光缆熔纤（芯）' },
  { key: 'cement_encasement_m3', label: '水泥包封（立方米）' },
  { key: 'steel_pipe_protection_m', label: '钢管保护（米）' },
  { key: 'slope_repair_m3', label: '护坡修整（立方米）' },
  { key: 'relocate_cross_connect_box_count', label: '搬迁光交箱（座）' }
];

const DEFAULT_LIMITS = {
  imageMB: 20,
  videoMB: 50,
  mediaStageCounts: { before: 3, after: 3, acceptance: 9, rectification: 9 }
};

const DEFAULT_STATUSES = {
  constructionOrder: ['green', 'yellow', 'blue', 'temporary', 'red'],
  constructionLabels: {
    green: '已完工', yellow: '待割接', blue: '待施工', temporary: '临时处理', red: '无法完工'
  },
  urgencyLabels: { urgent: '建设派单', important: '维护派单', minor: '待派单' },
  acceptanceOrder: ['pending_acceptance', 'rectification_required', 'accepted'],
  acceptanceLabels: {
    pending_acceptance: '待验收',
    rectification_required: '验收需整改',
    accepted: '验收通过'
  }
};

const STATUS_COLORS = {
  green: '#4CAF50',
  yellow: '#F0C830',
  blue: '#3B82F6',
  temporary: '#8B5CF6',
  red: '#F04438',
  pending_acceptance: '#F0C830',
  rectification_required: '#F79009',
  accepted: '#4CAF50'
};

const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'avi', 'mkv'];

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeMode(value) {
  return String(value || '').trim().toLowerCase() === 'acceptance' ? 'acceptance' : 'construction';
}

function decodeId(value) {
  if (value === undefined || value === null) return '';
  const text = String(value);
  try {
    return decodeURIComponent(text);
  } catch (error) {
    return text;
  }
}

function getAppSafe() {
  try {
    if (typeof getApp !== 'function') return null;
    return getApp();
  } catch (error) {
    return null;
  }
}

function globalData() {
  const app = getAppSafe();
  return (app && app.globalData) || {};
}

function bootstrap() {
  const data = globalData();
  return data.bootstrap || data.mobileBootstrap || {};
}

function capabilities() {
  const fromBootstrap = bootstrap().capabilities;
  if (fromBootstrap && typeof fromBootstrap === 'object') return fromBootstrap;
  const data = globalData();
  return data.mobileCapabilities || {};
}

function mediaUploadEnabled() {
  const caps = capabilities();
  return caps.media_upload !== false;
}

function limits() {
  const raw = bootstrap().limits || {};
  const rawCounts = raw.media_stage_counts || raw.mediaStageCounts || {};
  const counts = {};
  Object.keys(DEFAULT_LIMITS.mediaStageCounts).forEach(stage => {
    const value = Number(rawCounts[stage]);
    counts[stage] = Number.isFinite(value) && value > 0
      ? value
      : DEFAULT_LIMITS.mediaStageCounts[stage];
  });
  const imageMB = Number(raw.image_mb !== undefined ? raw.image_mb : raw.imageMB);
  const videoMB = Number(raw.video_mb !== undefined ? raw.video_mb : raw.videoMB);
  return {
    imageMB: Number.isFinite(imageMB) && imageMB > 0 ? imageMB : DEFAULT_LIMITS.imageMB,
    videoMB: Number.isFinite(videoMB) && videoMB > 0 ? videoMB : DEFAULT_LIMITS.videoMB,
    mediaStageCounts: counts
  };
}

function statuses() {
  const raw = bootstrap().statuses || {};
  return {
    constructionOrder: Array.isArray(raw.construction_order) && raw.construction_order.length
      ? raw.construction_order
      : DEFAULT_STATUSES.constructionOrder,
    constructionLabels: raw.construction_labels || DEFAULT_STATUSES.constructionLabels,
    urgencyLabels: raw.urgency_labels || DEFAULT_STATUSES.urgencyLabels,
    acceptanceOrder: Array.isArray(raw.acceptance_order) && raw.acceptance_order.length
      ? raw.acceptance_order
      : DEFAULT_STATUSES.acceptanceOrder,
    acceptanceLabels: raw.acceptance_labels || DEFAULT_STATUSES.acceptanceLabels
  };
}

function statusOptions(mode) {
  const config = statuses();
  const order = mode === 'acceptance' ? config.acceptanceOrder : config.constructionOrder;
  const labels = mode === 'acceptance' ? config.acceptanceLabels : config.constructionLabels;
  return order.map(key => ({ key, label: labels[key] || key }));
}

function statusLabel(mode, key) {
  const config = statuses();
  const labels = mode === 'acceptance' ? config.acceptanceLabels : config.constructionLabels;
  return labels[key] || key || '';
}

function statusColor(mode, key) {
  return STATUS_COLORS[key] || (mode === 'acceptance' ? STATUS_COLORS.pending_acceptance : STATUS_COLORS.blue);
}

function urgencyOptions() {
  const labels = statuses().urgencyLabels;
  return ['urgent', 'important', 'minor'].map(key => ({ key, label: labels[key] || key }));
}

function batchOptions() {
  const settings = bootstrap().settings || {};
  const batches = Array.isArray(settings.batches) ? settings.batches : [];
  return [{ value: '', label: '未指定批次' }].concat(
    batches.map(batch => ({ value: String(batch), label: String(batch) }))
  );
}

function regionNamesFromConfig(config) {
  const list = Array.isArray(config)
    ? config
    : (config && Array.isArray(config.regions) ? config.regions : []);
  const names = [];
  list.forEach(region => {
    const name = region && typeof region === 'object' ? region.name : region;
    const text = String(name || '').trim();
    if (text && names.indexOf(text) === -1) names.push(text);
  });
  return names;
}

function formatCoordinatePair(lat, lng) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!isFiniteNumber(latitude) || !isFiniteNumber(longitude)) return '';
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
}

function formatCoord(value) {
  const number = Number(value);
  return isFiniteNumber(number) ? number.toFixed(6) : '';
}

function numberText(value) {
  const number = Number(value);
  return isFiniteNumber(number) ? String(number) : '';
}

function formatWorkload(value) {
  const number = Number(value);
  if (!isFiniteNumber(number)) return '';
  return number === Math.round(number) ? String(Math.round(number)) : String(number);
}

function workloadEntries(workload) {
  const source = workload && typeof workload === 'object' ? workload : {};
  const entries = [];
  WORKLOAD_FIELDS.forEach(field => {
    if (Object.prototype.hasOwnProperty.call(source, field.key)) {
      const value = Number(source[field.key]);
      if (isFiniteNumber(value)) {
        entries.push({ key: field.key, label: field.label, value, valueText: formatWorkload(value) });
      }
    }
  });
  return entries;
}

function workloadFieldsWithValues(workload) {
  const source = workload && typeof workload === 'object' ? workload : {};
  return WORKLOAD_FIELDS.map(field => ({
    key: field.key,
    label: field.label,
    value: Object.prototype.hasOwnProperty.call(source, field.key)
      ? String(source[field.key])
      : ''
  }));
}

function mediaStageLimit(stage, limitsOverride) {
  const source = limitsOverride || limits();
  return source.mediaStageCounts[stage] || 0;
}

function mediaPermissionMode(mode, stage) {
  return stage === 'acceptance' || stage === 'rectification' ? 'acceptance' : mode;
}

function isVideoFilename(filename) {
  const text = String(filename || '');
  const dot = text.lastIndexOf('.');
  if (dot < 0) return false;
  return VIDEO_EXTENSIONS.indexOf(text.slice(dot + 1).toLowerCase()) !== -1;
}

function isVideoType(type) {
  return String(type || '').toLowerCase() === 'video';
}

/**
 * Validate one picked media file. Returns a Chinese error message or ''.
 * Mirrors iOS MediaValidator (stage count + per-type size).
 */
function validateMediaFile(file, stage, existingCount, limitsOverride) {
  const source = limitsOverride || limits();
  const maxCount = mediaStageLimit(stage, source);
  if (existingCount >= maxCount) {
    return `该阶段最多上传 ${maxCount} 个文件`;
  }
  const type = file && file.type;
  const isVideo = isVideoType(type) || (!type && isVideoFilename(file && (file.path || file.filename)));
  const maxMB = isVideo ? source.videoMB : source.imageMB;
  const size = Number(file && file.size);
  if (Number.isFinite(size) && size > maxMB * 1024 * 1024) {
    return `文件不能超过 ${maxMB} MB`;
  }
  return '';
}

function normalizePoint(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const legacyImages = Array.isArray(source.images) ? source.images : [];
  return {
    id: source.id !== undefined ? String(source.id) : '',
    name: source.name || '',
    color: source.color || 'blue',
    urgency: source.urgency || 'minor',
    lng: Number(source.lng),
    lat: Number(source.lat),
    reporter: source.reporter || '',
    remark: source.remark || '',
    acceptance_status: source.acceptance_status || 'pending_acceptance',
    visible_in_acceptance: source.visible_in_acceptance,
    visible_in_construction: source.visible_in_construction,
    region: source.region || '',
    batch: source.batch || '',
    acceptance_issue: source.acceptance_issue || '',
    acceptance_workload: source.acceptance_workload && typeof source.acceptance_workload === 'object'
      ? source.acceptance_workload
      : {},
    construction_materials: source.construction_materials && typeof source.construction_materials === 'object'
      ? source.construction_materials
      : {},
    creator_id: source.creator_id || null,
    creator_name: source.creator_name || '',
    created_at: source.created_at || null,
    completed_at: source.completed_at || null,
    before_images: Array.isArray(source.before_images)
      ? source.before_images
      : legacyImages,
    after_images: Array.isArray(source.after_images) ? source.after_images : [],
    acceptance_images: Array.isArray(source.acceptance_images) ? source.acceptance_images : [],
    rectification_images: Array.isArray(source.rectification_images) ? source.rectification_images : []
  };
}

function normalizeMedia(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    id: source.id !== undefined ? String(source.id) : '',
    filename: source.filename || '',
    stage: source.stage || 'before'
  };
}

/**
 * Build the point JSON body. `writableFields` is the server-provided field
 * whitelist; only those keys are ever sent. `view_mode` is always included.
 */
function buildPointPayload(options) {
  const opts = options || {};
  const draft = opts.draft || {};
  const mode = normalizeMode(opts.mode);
  const whiteList = opts.writableFields;
  const allowed = Array.isArray(whiteList) || whiteList instanceof Set
    ? new Set(Array.from(whiteList))
    : null;
  const allows = key => !allowed || allowed.has(key);
  const payload = {};

  if (allows('name')) payload.name = String(draft.name || '').trim();
  if (allows('color')) payload.color = draft.color || 'blue';
  if (allows('urgency')) payload.urgency = draft.urgency || 'minor';
  if (allows('lng')) payload.lng = Number(draft.lng);
  if (allows('lat')) payload.lat = Number(draft.lat);
  if (allows('reporter')) payload.reporter = String(draft.reporter || '').trim();
  if (allows('remark')) payload.remark = String(draft.remark || '').trim();
  if (allows('batch')) payload.batch = String(draft.batch || '').trim();
  if (allows('acceptance_status')) {
    payload.acceptance_status = draft.acceptance_status || 'pending_acceptance';
  }
  if (allows('acceptance_workload')) {
    const workload = {};
    const source = draft.acceptance_workload && typeof draft.acceptance_workload === 'object'
      ? draft.acceptance_workload
      : {};
    Object.keys(source).forEach(key => {
      const value = Number(source[key]);
      if (isFiniteNumber(value)) workload[key] = value;
    });
    payload.acceptance_workload = workload;
  }
  if (allows('acceptance_issue')
    && (draft.acceptance_status || '') === 'rectification_required') {
    payload.acceptance_issue = String(draft.acceptance_issue || '').trim();
  }
  if (allows('visible_in_acceptance') && draft.visible_in_acceptance !== null
    && draft.visible_in_acceptance !== undefined) {
    payload.visible_in_acceptance = Boolean(draft.visible_in_acceptance);
  }
  if (allows('visible_in_construction') && draft.visible_in_construction !== null
    && draft.visible_in_construction !== undefined) {
    payload.visible_in_construction = Boolean(draft.visible_in_construction);
  }
  if (allows('region')) {
    const region = String(draft.region || '').trim();
    if (region) payload.region = region;
  }

  payload.view_mode = mode;
  if (opts.forceRequirements === true) payload.force_requirements = true;
  return payload;
}

function parseWorkloadText(workloadText) {
  const source = workloadText && typeof workloadText === 'object' ? workloadText : {};
  const values = {};
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const text = String(source[key] === undefined || source[key] === null ? '' : source[key]).trim();
    if (!text) continue;
    if (!/^\d+(?:\.\d{1,3})?$/.test(text)) return null;
    const value = Number(text);
    if (!isFiniteNumber(value) || value < 0 || value > 9999.999) return null;
    if (Math.abs(value * 1000 - Math.round(value * 1000)) > 0.000001) return null;
    values[key] = value;
  }
  return values;
}

function workloadTextFromFields(fields) {
  const map = {};
  (Array.isArray(fields) ? fields : []).forEach(field => {
    if (field && field.key) map[field.key] = field.value;
  });
  return map;
}

function validatePointDraft(options) {
  const opts = options || {};
  const name = String(opts.name || '').trim();
  const lngText = String(opts.lngText === undefined || opts.lngText === null ? '' : opts.lngText).trim();
  const latText = String(opts.latText === undefined || opts.latText === null ? '' : opts.latText).trim();
  const workloadText = opts.workloadText
    || (opts.workloadFields ? workloadTextFromFields(opts.workloadFields) : {});

  if (!name) {
    return { message: '请输入点位名称', workload: null };
  }
  const lng = Number(lngText);
  const lat = Number(latText);
  if (!lngText || !latText || !isFiniteNumber(lng) || !isFiniteNumber(lat)
    || lng < -180 || lng > 180 || lat < -90 || lat > 90) {
    return { message: '请输入有效经纬度', workload: null };
  }
  const workload = parseWorkloadText(workloadText);
  if (workload === null) {
    return { message: '工作量须为 0–9999.999，最多三位小数', workload: null };
  }
  return { message: '', workload };
}

function normalizeError(error) {
  const raw = error || {};
  const data = raw.data && typeof raw.data === 'object'
    ? raw.data
    : (raw.body && typeof raw.body === 'object' ? raw.body : {});
  const status = raw.status !== undefined
    ? Number(raw.status)
    : (raw.statusCode !== undefined ? Number(raw.statusCode) : Number(data.status));
  const code = data.code || raw.code || '';
  const message = raw.message || raw.error || data.error || data.message || '操作失败';
  const missing = Array.isArray(raw.missing)
    ? raw.missing
    : (Array.isArray(data.missing) ? data.missing : []);
  const override = raw.canOverride !== undefined
    ? raw.canOverride
    : (data.can_override !== undefined ? data.can_override : data.canOverride);
  return {
    status: Number.isFinite(status) ? status : 0,
    code: String(code || ''),
    message: String(message || '操作失败'),
    missing,
    canOverride: override === true
  };
}

function isRequirementsError(info) {
  if (!info) return false;
  return info.code === 'POINT_REQUIREMENTS_UNMET'
    || (info.status === 422 && info.missing && info.missing.length > 0)
    || (info.status === 422 && typeof info.message === 'string' && info.message.indexOf('请') === 0);
}

function permissionCan(permissionModule, mode, action) {
  if (!permissionModule || typeof permissionModule.can !== 'function') return false;
  try {
    return !!permissionModule.can(mode, action);
  } catch (error) {
    return false;
  }
}

function permissionFields(permissionModule, mode, action) {
  if (!permissionModule || typeof permissionModule.writableFields !== 'function') return [];
  try {
    const fields = permissionModule.writableFields(mode, action);
    return Array.isArray(fields) ? fields.slice() : [];
  } catch (error) {
    return [];
  }
}

function permissionCanMedia(permissionModule, mode, stage, action) {
  if (!permissionModule || typeof permissionModule.canMedia !== 'function') return false;
  try {
    return !!permissionModule.canMedia(mode, stage, action);
  } catch (error) {
    return false;
  }
}

function permissionCanUseMode(permissionModule, mode) {
  if (!permissionModule || typeof permissionModule.canUseMode !== 'function') return true;
  try {
    return permissionModule.canUseMode(mode) !== false;
  } catch (error) {
    return true;
  }
}

module.exports = {
  WORKLOAD_FIELDS,
  DEFAULT_LIMITS,
  DEFAULT_STATUSES,
  normalizeMode,
  decodeId,
  globalData,
  bootstrap,
  capabilities,
  mediaUploadEnabled,
  limits,
  statuses,
  statusOptions,
  statusLabel,
  statusColor,
  urgencyOptions,
  batchOptions,
  regionNamesFromConfig,
  formatCoordinatePair,
  formatCoord,
  numberText,
  formatWorkload,
  workloadEntries,
  workloadFieldsWithValues,
  mediaStageLimit,
  mediaPermissionMode,
  isVideoFilename,
  validateMediaFile,
  normalizePoint,
  normalizeMedia,
  buildPointPayload,
  parseWorkloadText,
  workloadTextFromFields,
  validatePointDraft,
  normalizeError,
  isRequirementsError,
  permissionCan,
  permissionFields,
  permissionCanMedia,
  permissionCanUseMode
};
