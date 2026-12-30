/**
 * 地域（区域）配置与访问控制。
 *
 * 历史背景：区域列表曾硬编码为永州市下辖的 11 个区县，用户与点位记录里保存的是
 * 区域名称字符串（region: '宁远'）。为了保持向后兼容，本模块仍然导出 REGION_OPTIONS /
 * DEFAULT_REGION 以及原有的同步规范化函数，但这些函数现在读取的是“内存缓存”——
 * 缓存由持久化的区域树刷新而来。
 *
 * 区域树模型：
 *   - “永州市”（ROOT_REGION）是内置一级标签，也保留全局地图中心与全域授权语义。
 *   - 新建一级标签与它平级；原有区县继续是“永州市”下的二级标签。
 *   - 用户/点位记录继续保存区域名称字符串，不做任何改写。
 *
 * 持久化：使用 NeDB 单文件 db/regions.db（可通过 GIS_REGIONS_DB_PATH 覆盖）。
 * 同步函数使用启动时的缓存；保存后与启动时显式刷新（initializeRegions / refreshRegionCache）。
 */

const path = require('path');
const fs = require('fs');
const Datastore = require('nedb-promises');

const ROOT_REGION = '永州市';
const ROOT_REGION_ID = 'region-root';
const DEFAULT_REGION = '宁远';

// 现行（历史）区域标签。仅用于首次建库迁移，迁移后允许管理员删除未被引用的旧区域。
const LEGACY_REGION_OPTIONS = [
    '冷水滩', '祁阳', '零陵', '东安', '双牌', '道县',
    '宁远', '新田', '蓝山', '江永', '江华'
];

// 与 public/js/app.js 中 REGION_DEFAULT_MAP_CENTERS / DEFAULT_MAP_CENTER 保持一致。
const DEFAULT_MAP_CENTER = { lng: 111.9409, lat: 25.5859 };
const DEFAULT_REGION_CENTERS = {
    '冷水滩': { lng: 111.592270, lat: 26.461295 },
    '祁阳': { lng: 111.840250, lat: 26.579601 },
    '零陵': { lng: 111.631301, lat: 26.221243 },
    '东安': { lng: 111.327850, lat: 26.394626 },
    '双牌': { lng: 111.671614, lat: 25.964179 },
    '道县': { lng: 111.612163, lat: 25.530327 },
    '宁远': { lng: DEFAULT_MAP_CENTER.lng, lat: DEFAULT_MAP_CENTER.lat },
    '新田': { lng: 112.215206, lat: 25.907248 },
    '蓝山': { lng: 112.207641, lat: 25.373102 },
    '江永': { lng: 111.355306, lat: 25.277857 },
    '江华': { lng: 111.591148, lat: 25.188975 }
};

const REGION_NAME_MAX_LENGTH = 40;
const LNG_RANGE = { min: -180, max: 180 };
const LAT_RANGE = { min: -90, max: 90 };

const META_DOC_ID = 'region-meta';
const META_DOC_TYPE = 'meta';

// 兼容导出：保持同一个数组/对象引用，刷新时原地更新，旧代码 import 后仍能读到最新值。
const REGION_OPTIONS = LEGACY_REGION_OPTIONS.slice();
const REGION_CENTERS = cloneCenters(DEFAULT_REGION_CENTERS);

function cloneCenter(center) {
    return { lng: Number(center.lng), lat: Number(center.lat) };
}

function cloneCenters(centers) {
    const result = {};
    Object.keys(centers || {}).forEach(name => {
        result[name] = cloneCenter(centers[name]);
    });
    return result;
}

function cloneNode(node) {
    return {
        id: String(node.id),
        name: String(node.name),
        parent_id: node.parent_id === null || node.parent_id === undefined ? null : String(node.parent_id),
        is_root: !!node.is_root,
        level: node.is_root || node.level === 1 ? 1 : 2,
        center: cloneCenter(node.center),
        sort_order: Number.isFinite(Number(node.sort_order)) ? Number(node.sort_order) : 0
    };
}

function buildDefaultRegionNodes() {
    const nodes = [{
        id: ROOT_REGION_ID,
        name: ROOT_REGION,
        parent_id: null,
        is_root: true,
        center: cloneCenter(DEFAULT_MAP_CENTER),
        level: 1,
        sort_order: 0
    }];
    LEGACY_REGION_OPTIONS.forEach((name, index) => {
        const center = DEFAULT_REGION_CENTERS[name] || DEFAULT_MAP_CENTER;
        nodes.push({
            id: `region-${name}`,
            name,
            parent_id: ROOT_REGION_ID,
            is_root: false,
            center: cloneCenter(center),
            sort_order: index + 1
        });
    });
    return nodes;
}

let cachedNodes = buildDefaultRegionNodes();

// ---------------------------------------------------------------------------
// 缓存
// ---------------------------------------------------------------------------

function applyRegionCache(nodes) {
    const safeNodes = Array.isArray(nodes) ? nodes.map(cloneNode) : [];
    const rootIndex = safeNodes.findIndex(node => node.is_root);
    let root;
    if (rootIndex === -1) {
        root = buildDefaultRegionNodes()[0];
    } else {
        root = safeNodes.splice(rootIndex, 1)[0];
        root.name = ROOT_REGION; // 根节点名称不可变
        root.parent_id = null;
        root.is_root = true;
    }

    const children = safeNodes
        .filter(node => !node.is_root && node.name && node.name !== ROOT_REGION)
        .sort((a, b) => {
            if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
            return a.name.localeCompare(b.name, 'zh-CN');
        });

    // 父节点必须存在，缺失/悬空时回退到根节点，避免 UI 生成孤儿节点。
    const idSet = new Set([root.id, ...children.map(node => node.id)]);
    children.forEach(node => {
        if (node.level === 1) {
            node.parent_id = null;
        } else if (!node.parent_id || !idSet.has(node.parent_id)) {
            node.parent_id = root.id;
        }
    });

    cachedNodes = [root, ...children];

    REGION_OPTIONS.length = 0;
    children.forEach(node => REGION_OPTIONS.push(node.name));

    Object.keys(REGION_CENTERS).forEach(key => delete REGION_CENTERS[key]);
    children.forEach(node => {
        REGION_CENTERS[node.name] = cloneCenter(node.center);
    });
}

function getCachedNodeById(id) {
    return cachedNodes.find(node => node.id === String(id)) || null;
}

function getCachedNodeByName(name) {
    const text = String(name || '').trim();
    if (!text) return null;
    return cachedNodes.find(node => node.name === text) || null;
}

function getRegionRootNode() {
    return cachedNodes.find(node => node.is_root) || cachedNodes[0];
}

function getRegionChildren(parentId) {
    return cachedNodes.filter(node => !node.is_root && node.parent_id === String(parentId));
}

function collectDescendantNames(name) {
    const target = getCachedNodeByName(name);
    if (!target) return [];
    const names = [];
    const stack = [target.id];
    const seen = new Set();
    while (stack.length > 0) {
        const id = stack.pop();
        if (seen.has(id)) continue;
        seen.add(id);
        const node = getCachedNodeById(id);
        if (!node) continue;
        if (!node.is_root) names.push(node.name);
        getRegionChildren(id).forEach(child => stack.push(child.id));
    }
    return names;
}

// 将用户被授权的区域展开为实际可访问的区域名称（支持层级：授权父区域即授权其全部子区域）。
function expandRegionNames(regionNames) {
    const raw = Array.isArray(regionNames) ? regionNames : [regionNames];
    const allowed = new Set();
    raw.forEach(item => {
        const text = String(item || '').trim();
        if (!text) return;
        if (text === ROOT_REGION) {
            REGION_OPTIONS.forEach(name => allowed.add(name));
            return;
        }
        const node = getCachedNodeByName(text);
        if (!node) return;
        if (node.is_root) {
            REGION_OPTIONS.forEach(name => allowed.add(name));
            return;
        }
        collectDescendantNames(node.name).forEach(name => allowed.add(name));
    });
    // 按 REGION_OPTIONS 顺序返回，保证查询结果稳定。
    return REGION_OPTIONS.filter(name => allowed.has(name));
}

// ---------------------------------------------------------------------------
// 校验与错误
// ---------------------------------------------------------------------------

class RegionError extends Error {
    constructor(code, status, message, details = null) {
        super(message);
        this.name = 'RegionError';
        this.code = code;
        this.status = status;
        this.details = details;
    }
}

function validateRegionName(value) {
    const text = String(value === null || value === undefined ? '' : value).trim();
    if (!text) {
        throw new RegionError('INVALID_REGION_NAME', 400, '区域名称不能为空');
    }
    if (text.length > REGION_NAME_MAX_LENGTH) {
        throw new RegionError('INVALID_REGION_NAME', 400, `区域名称不能超过 ${REGION_NAME_MAX_LENGTH} 个字符`);
    }
    // 禁止控制字符与换行，避免污染日志/前端展示。
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(text)) {
        throw new RegionError('INVALID_REGION_NAME', 400, '区域名称包含非法字符');
    }
    return text;
}

function parseCoordinate(value, kind) {
    const num = Number(value);
    const range = kind === 'lat' ? LAT_RANGE : LNG_RANGE;
    const label = kind === 'lat' ? '纬度' : '经度';
    if (!Number.isFinite(num)) {
        throw new RegionError('INVALID_REGION_COORDINATE', 400, `${label}必须是有效数字`);
    }
    if (num < range.min || num > range.max) {
        throw new RegionError(
            'INVALID_REGION_COORDINATE',
            400,
            `${label}必须在 ${range.min} 到 ${range.max} 之间`
        );
    }
    return num;
}

function readInputCenter(input) {
    const source = input || {};
    const nested = source.center && typeof source.center === 'object' ? source.center : null;
    const hasLng = (nested && nested.lng !== undefined) || source.lng !== undefined;
    const hasLat = (nested && nested.lat !== undefined) || source.lat !== undefined;
    if (!hasLng && !hasLat) return null;
    if (hasLng !== hasLat) {
        throw new RegionError('INVALID_REGION_COORDINATE', 400, '经度和纬度必须同时提供');
    }
    return {
        lng: parseCoordinate(nested && nested.lng !== undefined ? nested.lng : source.lng, 'lng'),
        lat: parseCoordinate(nested && nested.lat !== undefined ? nested.lat : source.lat, 'lat')
    };
}

// ---------------------------------------------------------------------------
// 持久化
// ---------------------------------------------------------------------------

const DEFAULT_STORE_PATH = path.join(__dirname, '..', 'db', 'regions.db');
let storePath = process.env.GIS_REGIONS_DB_PATH
    ? path.resolve(process.env.GIS_REGIONS_DB_PATH)
    : DEFAULT_STORE_PATH;
let regionStore = null;
let initPromise = null;
let storeInitialized = false;

/**
 * 配置区域库文件路径。主要供测试/多实例使用；生产默认 db/regions.db。
 * 注意：切换路径会丢弃当前数据连接，下一次 initialize 时重新加载。
 */
function configureRegionStore(options = {}) {
    if (options.dbPath) {
        storePath = path.resolve(String(options.dbPath));
    }
    regionStore = null;
    initPromise = null;
    storeInitialized = false;
    if (options.resetCache) {
        cachedNodes = buildDefaultRegionNodes();
        applyRegionCache(cachedNodes);
    }
}

function getRegionStore() {
    if (!regionStore) {
        try {
            fs.mkdirSync(path.dirname(storePath), { recursive: true });
        } catch (err) {
            // 目录已存在或竞态，可忽略；真正的写失败会在查询时暴露。
        }
        regionStore = Datastore.create({
            filename: storePath,
            autoload: true,
            timestampData: true
        });
    }
    return regionStore;
}

function isMetaDoc(doc) {
    return !!doc && (doc._id === META_DOC_ID || doc.type === META_DOC_TYPE);
}

function docToNode(doc, index) {
    const name = String(doc.name || '').trim();
    const fallbackCenter = DEFAULT_REGION_CENTERS[name] || DEFAULT_MAP_CENTER;
    const hasLng = doc.center_lng !== null && doc.center_lng !== undefined && Number.isFinite(Number(doc.center_lng));
    const hasLat = doc.center_lat !== null && doc.center_lat !== undefined && Number.isFinite(Number(doc.center_lat));
    const center = {
        lng: hasLng ? Number(doc.center_lng) : fallbackCenter.lng,
        lat: hasLat ? Number(doc.center_lat) : fallbackCenter.lat
    };
    const hasParent = doc.parent_id !== null && doc.parent_id !== undefined && String(doc.parent_id).trim() !== '';
    return {
        id: String(doc._id),
        name,
        parent_id: doc.is_root ? null : (hasParent ? String(doc.parent_id) : null),
        is_root: !!doc.is_root || doc._id === ROOT_REGION_ID || name === ROOT_REGION,
        // 旧库里的空 parent_id 不代表一级：没有显式标记的历史标签仍为二级。
        level: doc.level,
        center,
        sort_order: Number.isFinite(Number(doc.sort_order)) ? Number(doc.sort_order) : index
    };
}

function docsToNodes(docs) {
    const realDocs = (docs || []).filter(doc => !isMetaDoc(doc) && doc.name);
    return realDocs.map(docToNode);
}

async function insertSeedDocs(store, docs) {
    for (const doc of docs) {
        try {
            await store.insert(doc);
        } catch (err) {
            // 并发初始化/已存在同名或同 _id 时忽略，后续查询以库内数据为准。
            if (err && err.errorType !== 'uniqueViolated') throw err;
        }
    }
}

/**
 * 幂等建库/迁移：
 *   - 确保根节点存在；
 *   - 首次迁移时把历史 11 个区域标签补成根节点的子节点（不覆盖已有区域、不删除）；
 *   - 写入 meta 标记，之后不再重复补齐，允许管理员删除未被引用的历史区域。
 */
async function ensureSeedRegionDocs(store) {
    const docs = await store.find({});
    const realDocs = docs.filter(doc => !isMetaDoc(doc));
    const meta = docs.find(isMetaDoc);
    const byName = new Map(realDocs.map(doc => [String(doc.name || '').trim(), doc]));

    let rootDoc = realDocs.find(doc => doc.is_root) || byName.get(ROOT_REGION);
    if (!rootDoc) {
        await insertSeedDocs(store, [{
            _id: ROOT_REGION_ID,
            name: ROOT_REGION,
            parent_id: null,
            is_root: true,
            center_lng: DEFAULT_MAP_CENTER.lng,
            center_lat: DEFAULT_MAP_CENTER.lat,
            sort_order: 0
        }]);
    } else if (!rootDoc.is_root || rootDoc.parent_id) {
        await store.update({ _id: rootDoc._id }, { $set: { is_root: true, parent_id: null } });
        rootDoc = { ...rootDoc, is_root: true, parent_id: null };
    }

    if (!meta || !meta.legacy_seeded) {
        const toInsert = [];
        LEGACY_REGION_OPTIONS.forEach((name, index) => {
            const existing = byName.get(name);
            if (existing) {
                // 已存在的同名区域保持原样，仅确保其挂在根节点下（不覆盖自定义父级）。
                return;
            }
            const center = DEFAULT_REGION_CENTERS[name] || DEFAULT_MAP_CENTER;
            toInsert.push({
                _id: `region-${name}`,
                name,
                parent_id: rootDoc ? String(rootDoc._id) : ROOT_REGION_ID,
                is_root: false,
                center_lng: center.lng,
                center_lat: center.lat,
                sort_order: index + 1
            });
        });
        if (toInsert.length > 0) await insertSeedDocs(store, toInsert);
        await store.update(
            { _id: META_DOC_ID },
            { $set: { _id: META_DOC_ID, type: META_DOC_TYPE, legacy_seeded: true, migrated_at: new Date() } },
            { upsert: true }
        );
    }
}

/**
 * 启动时调用（也可由首个 API 请求惰性触发）：
 * 加载持久化区域树到内存缓存。失败时保留默认缓存，避免整站不可用。
 */
async function initializeRegions(options = {}) {
    if (storeInitialized && !options.force) {
        return getRegionTree();
    }
    if (initPromise) return initPromise;

    initPromise = (async () => {
        try {
            const store = getRegionStore();
            await ensureSeedRegionDocs(store);
            try {
                // 名称在整棵树内唯一（用户/点位按名称引用区域）。
                await store.ensureIndex({ fieldName: 'name', unique: true });
            } catch (err) {
                console.warn('Failed to ensure region name index:', err && err.message);
            }
            const docs = await store.find({});
            applyRegionCache(docsToNodes(docs));
            storeInitialized = true;
        } catch (err) {
            console.error('Failed to initialize regions:', err);
        }
        return getRegionTree();
    })();

    try {
        return await initPromise;
    } finally {
        initPromise = null;
    }
}

async function refreshRegionCache() {
    const store = getRegionStore();
    const docs = await store.find({});
    applyRegionCache(docsToNodes(docs));
    storeInitialized = true;
    return getRegionTree();
}

function nextSortOrder() {
    const children = cachedNodes.filter(node => !node.is_root);
    if (children.length === 0) return 1;
    return Math.max(...children.map(node => node.sort_order)) + 1;
}

function resolveFirstLevelParent(parentId) {
    const parent = typeof parentId === 'string' && getCachedNodeById(parentId);
    if (!parent || parent.level !== 1) {
        throw new RegionError('INVALID_REGION_PARENT', 400, '请选择有效的一级地域标签');
    }
    return parent;
}

// 让父级校验、持久化和刷新缓存作为一次操作，避免新增或迁入与删除父级互相穿插。
let regionWriteQueue = Promise.resolve();
function queueRegionWrite(operation) {
    return (...args) => {
        const result = regionWriteQueue.then(() => operation(...args));
        regionWriteQueue = result.catch(() => {});
        return result;
    };
}

async function createRegion(input = {}) {
    await initializeRegions();
    const name = validateRegionName(input.name);
    if (getCachedNodeByName(name)) {
        throw new RegionError('DUPLICATE_REGION_NAME', 409, '区域名称已存在');
    }
    const level = input.level === undefined ? 2 : input.level;
    if (level !== 1 && level !== 2) {
        throw new RegionError('INVALID_REGION_LEVEL', 400, '地域标签层级必须为一级或二级');
    }
    if (level === 1 && input.parent_id != null && input.parent_id !== '') {
        throw new RegionError('INVALID_REGION_PARENT', 400, '一级地域标签不能设置上级');
    }
    const root = getRegionRootNode();
    // 旧请求省略层级和父节点时仍默认归属永州市。
    const parentId = input.level === undefined && (input.parent_id == null || input.parent_id === '')
        ? root.id : input.parent_id;
    const parent = level === 1 ? null : resolveFirstLevelParent(parentId);
    const inputCenter = readInputCenter(input);
    const center = inputCenter || cloneCenter((parent || root).center);

    const store = getRegionStore();
    let inserted;
    try {
        inserted = await store.insert({
            name,
            parent_id: parent ? parent.id : null,
            level,
            is_root: false,
            center_lng: center.lng,
            center_lat: center.lat,
            sort_order: nextSortOrder()
        });
    } catch (err) {
        if (err && err.errorType === 'uniqueViolated') {
            throw new RegionError('DUPLICATE_REGION_NAME', 409, '区域名称已存在');
        }
        throw err;
    }

    await refreshRegionCache();
    return getRegionById(inserted._id);
}

async function updateRegion(id, input = {}, options = {}) {
    await initializeRegions();
    const node = getCachedNodeById(id);
    if (!node) {
        throw new RegionError('REGION_NOT_FOUND', 404, '区域不存在');
    }
    if (node.is_root) {
        if (input.name !== undefined || input.parent_id !== undefined) {
            throw new RegionError('ROOT_REGION_IMMUTABLE', 400, '根区域不可修改名称与层级');
        }
        const rootCenter = readInputCenter(input);
        if (!rootCenter) {
            throw new RegionError('NO_REGION_CHANGES', 400, '没有可更新的字段');
        }
        await getRegionStore().update(
            { _id: node.id },
            { $set: { center_lng: rootCenter.lng, center_lat: rootCenter.lat } }
        );
        await refreshRegionCache();
        return getRegionById(node.id);
    }

    const patch = {};

    if (input.name !== undefined) {
        const name = validateRegionName(input.name);
        if (name !== node.name) {
            const existing = getCachedNodeByName(name);
            if (existing && existing.id !== node.id) {
                throw new RegionError('DUPLICATE_REGION_NAME', 409, '区域名称已存在');
            }
            if (typeof options.checkReferences === 'function') {
                const references = await options.checkReferences(node.name);
                const total = Object.values(references || {}).reduce((sum, value) => sum + Number(value || 0), 0);
                if (total > 0) {
                    throw new RegionError(
                        'REGION_IN_USE',
                        409,
                        '该区域已被用户、点位或点位标签引用，无法改名',
                        references
                    );
                }
            }
            patch.name = name;
        }
    }

    if (input.parent_id !== undefined) {
        if (node.level === 1) {
            throw new RegionError('INVALID_REGION_PARENT', 400, '一级地域标签不能设置上级');
        }
        const parent = resolveFirstLevelParent(input.parent_id);
        if (parent.id !== node.parent_id && getRegionChildren(node.id).length > 0) {
            throw new RegionError('REGION_HAS_CHILDREN', 409, '请先移走该标签下的历史子区域');
        }
        patch.parent_id = parent.id;
    }

    const inputCenter = readInputCenter(input);
    if (inputCenter) {
        patch.center_lng = inputCenter.lng;
        patch.center_lat = inputCenter.lat;
    }

    if (Object.keys(patch).length === 0) {
        throw new RegionError('NO_REGION_CHANGES', 400, '没有可更新的字段');
    }

    const store = getRegionStore();
    try {
        await store.update({ _id: node.id }, { $set: patch });
    } catch (err) {
        if (err && err.errorType === 'uniqueViolated') {
            throw new RegionError('DUPLICATE_REGION_NAME', 409, '区域名称已存在');
        }
        throw err;
    }
    await refreshRegionCache();
    return getRegionById(node.id);
}

async function deleteRegion(id, options = {}) {
    await initializeRegions();
    const node = getCachedNodeById(id);
    if (!node) {
        throw new RegionError('REGION_NOT_FOUND', 404, '区域不存在');
    }
    if (node.is_root) {
        throw new RegionError('ROOT_REGION_IMMUTABLE', 400, '根区域不可删除');
    }

    const children = getRegionChildren(node.id);
    if (children.length > 0) {
        throw new RegionError(
            'REGION_HAS_CHILDREN',
            409,
            '该区域下仍有子区域，无法删除',
            { children: children.length }
        );
    }

    if (typeof options.checkReferences === 'function') {
        const references = await options.checkReferences(node.name);
        const total = Object.values(references || {}).reduce((sum, value) => sum + Number(value || 0), 0);
        if (total > 0) {
            throw new RegionError(
                'REGION_IN_USE',
                409,
                '该区域仍被用户、点位或点位标签引用，无法删除',
                references
            );
        }
    }

    const store = getRegionStore();
    await store.remove({ _id: node.id }, {});
    await refreshRegionCache();
    return serializeNode(node);
}

// ---------------------------------------------------------------------------
// 序列化 / 查询
// ---------------------------------------------------------------------------

function serializeNode(node) {
    return {
        id: node.id,
        name: node.name,
        parent_id: node.parent_id,
        is_root: node.is_root,
        level: node.level,
        center: cloneCenter(node.center),
        sort_order: node.sort_order
    };
}

function buildNestedTree(root, children) {
    const nodesById = new Map();
    const rootNode = { ...serializeNode(root), children: [] };
    nodesById.set(rootNode.id, rootNode);
    children.forEach(child => {
        nodesById.set(child.id, { ...serializeNode(child), children: [] });
    });
    children.forEach(child => {
        const parent = nodesById.get(child.parent_id);
        if (parent) parent.children.push(nodesById.get(child.id));
    });
    return [rootNode, ...children.filter(node => node.level === 1).map(node => nodesById.get(node.id))];
}

function getRegionTree() {
    const root = getRegionRootNode();
    const children = cachedNodes.filter(node => !node.is_root);
    const firstLevel = buildNestedTree(root, children);
    return {
        root: firstLevel[0],
        firstLevel,
        regions: children.map(serializeNode),
        options: REGION_OPTIONS.slice()
    };
}

/**
 * UI / 客户端友好的扁平列表：根节点固定，子区域带 id 与 center。
 * 返回 [{ id, name, parent_id, level, center: { lng, lat } }]。
 */
function getRegionList() {
    return cachedNodes
        .filter(node => !node.is_root)
        .map(node => ({
            id: node.id,
            name: node.name,
            parent_id: node.parent_id,
            level: node.level,
            center: cloneCenter(node.center)
        }));
}

/**
 * GET /api/regions 的响应体：
 * { root: { id, name, center }, regions: [{ id, name, parent_id, level, center }] }
 */
function getRegionConfig() {
    const root = getRegionRootNode();
    return {
        root: { id: root.id, name: root.name, center: cloneCenter(root.center) },
        regions: getRegionList()
    };
}

function getRegionById(id) {
    const node = getCachedNodeById(id);
    return node ? serializeNode(node) : null;
}

function getRegionByName(name) {
    const node = getCachedNodeByName(name);
    return node ? serializeNode(node) : null;
}

function getRegionCenter(name) {
    const node = getCachedNodeByName(name);
    if (node) return cloneCenter(node.center);
    if (String(name || '').trim() === ROOT_REGION) {
        return cloneCenter(getRegionRootNode().center);
    }
    return null;
}

function getRegionOptions() {
    return REGION_OPTIONS.slice();
}

// ---------------------------------------------------------------------------
// 兼容的同步访问控制函数（读取内存缓存）
// ---------------------------------------------------------------------------

function normalizeRegion(value, fallback = DEFAULT_REGION) {
    const text = String(value || '').trim();
    return REGION_OPTIONS.includes(text) ? text : fallback;
}

function normalizeUserRegions(value, fallback = [DEFAULT_REGION]) {
    const rawValues = Array.isArray(value) ? value : [value];
    const normalized = [];
    rawValues.forEach(item => {
        const text = String(item || '').trim();
        // 允许直接授权根区域（表示全部区域）。
        const region = text === ROOT_REGION ? ROOT_REGION : normalizeRegion(item, '');
        if (region && !normalized.includes(region)) {
            normalized.push(region);
        }
    });
    return normalized.length > 0 ? normalized : fallback.slice();
}

function normalizeDefaultRegion(value, regions) {
    const normalizedRegions = normalizeUserRegions(regions);
    const normalizedDefault = normalizeRegion(value, '');
    // A global grant includes a concrete default even when not listed twice.
    return normalizedDefault && (normalizedRegions.includes(normalizedDefault) || normalizedRegions.includes(ROOT_REGION))
        ? normalizedDefault
        : normalizedRegions[0];
}

function getDefaultUserRegionConfig(user = {}) {
    const safeUser = user || {};
    const username = String(safeUser.username || '').trim().toLowerCase();
    if (username === 'admin') {
        return { regions: REGION_OPTIONS.slice(), default_region: DEFAULT_REGION };
    }
    if (username === 'lwg') {
        return { regions: ['冷水滩'], default_region: '冷水滩' };
    }
    return { regions: [DEFAULT_REGION], default_region: DEFAULT_REGION };
}

function normalizeUserRegionConfig(user = {}) {
    const safeUser = user || {};
    const defaults = getDefaultUserRegionConfig(safeUser);
    const regions = normalizeUserRegions(safeUser.regions, defaults.regions);
    const default_region = normalizeDefaultRegion(safeUser.default_region || defaults.default_region, regions);
    return { regions, default_region };
}

function normalizePointRegion(value) {
    const text = String(value || '').trim();
    if (!text) {
        return normalizeRegion('', DEFAULT_REGION);
    }
    // 已知区域正常返回；非空的未知区域名保持原样。
    // 原因：db/database.js 在进程启动时会执行 backfillRegionFields()，若此时区域库尚未
    // initialize（自定义区域还没进入缓存），返回默认区域会把生产点位从自定义区域永久改写。
    // 保留原字符串可避免启动顺序造成的数据破坏，区域初始化后该名称即可正常解析。
    return text;
}

function canUserAccessPointRegion(user, pointRegion) {
    if (!user) {
        return false;
    }
    const userRegions = normalizeUserRegionConfig(user).regions;
    const pointName = normalizePointRegion(pointRegion);
    return expandRegionNames(userRegions).includes(pointName);
}

function getPointRegionQueryForUser(user) {
    if (!user) {
        return { region: { $in: [] } };
    }
    return { region: { $in: expandRegionNames(normalizeUserRegionConfig(user).regions) } };
}

module.exports = {
    // 常量与兼容数据
    ROOT_REGION,
    ROOT_REGION_ID,
    LEGACY_REGION_OPTIONS,
    DEFAULT_REGION,
    DEFAULT_REGION_CENTERS,
    REGION_OPTIONS,
    REGION_CENTERS,
    REGION_NAME_MAX_LENGTH,

    // 持久化 / 缓存
    configureRegionStore,
    initializeRegions,
    refreshRegionCache,
    getRegionTree,
    getRegionConfig,
    getRegionList,
    getRegionById,
    getRegionByName,
    getRegionCenter,
    getRegionOptions,
    createRegion: queueRegionWrite(createRegion),
    updateRegion: queueRegionWrite(updateRegion),
    deleteRegion: queueRegionWrite(deleteRegion),

    // 校验 / 错误
    RegionError,
    validateRegionName,

    // 兼容函数
    normalizeRegion,
    normalizeUserRegions,
    normalizeDefaultRegion,
    getDefaultUserRegionConfig,
    normalizeUserRegionConfig,
    normalizePointRegion,
    canUserAccessPointRegion,
    getPointRegionQueryForUser,

    // 供高级调用方使用
    expandRegionNames,
    queueRegionWrite
};
