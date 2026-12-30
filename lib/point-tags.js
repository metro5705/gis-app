'use strict';

const { randomUUID, createHash } = require('node:crypto');
const { expandRegionNames, normalizeUserRegionConfig, normalizePointRegion, queueRegionWrite } = require('./region-access');
const { settings, points, recycleBin } = require('../db/database');
const { settingChanges } = require('./settings-audit');

const ID = 'point_tags';
// Muted rose, clay, sand, sage, slate and lilac. Clients choose ink by luminance.
const palette = [
    '#D2A6A3', '#B98083', '#DFB5A5', '#C48F79', '#CDAB91', '#A88270',
    '#DDC99E', '#BEAB7D', '#C3C1A7', '#A3A487', '#B4C5AC', '#849B86',
    '#A5C4B9', '#7E9F9B', '#B1C9D1', '#88A7B7', '#9AAEC9', '#788DA9',
    '#B9B6CE', '#928CA6', '#C9B1C3', '#A98499', '#C4BFBA', '#939DA3'
];

// Old catalogs did not record an owner. Project an association only where the ID
// is in use (including recycled points). Do not rewrite points or mutate on GET.
async function regionalize(tags) {
    if (tags.every(tag => tag.region)) return tags;
    const used = new Map();
    function collect(point) {
        if (!Array.isArray(point?.tag_ids)) return;
        for (const id of point.tag_ids) {
            if (!used.has(id)) used.set(id, new Set());
            used.get(id).add(normalizePointRegion(point.region));
        }
    }
    const active = await points.find({tag_ids: {$exists: true}}, {tag_ids: 1, region: 1});
    const recycled = await recycleBin.find({'point.tag_ids': {$exists: true}}, {point: 1});
    active.forEach(collect);
    recycled.forEach(row => collect(row.point));
    return tags.flatMap(tag => tag.region ? [tag] : [...(used.get(tag.id) || [])].map(region => ({
        ...tag, region, legacyId: tag.id,
        id: createHash('sha256').update(JSON.stringify([region, tag.id])).digest('hex').slice(0, 32)
    })));
}

async function catalog() {
    const doc = await settings.findOne({ _id: ID });
    if (!doc) return { revision: 0, max_per_point: 3, tags: [] };
    return { revision: doc.revision, max_per_point: doc.max_per_point, tags: await regionalize(doc.tags) };
}

function publicTag({id, name, color, region}) {
    return {id, name, color, region};
}

function forActor({revision, max_per_point, tags}, actor) {
    const grant = normalizeUserRegionConfig(actor);
    const regions = expandRegionNames(grant.regions);
    const allowed = new Set(regions);
    return {revision, max_per_point, palette, regions, default_region: grant.default_region,
        tags: tags.filter(tag => allowed.has(tag.region)).map(publicTag)};
}

async function getTagConfig(actor) {
    return forActor(await catalog(), actor);
}

function invalid(message) {
    return Object.assign(new Error(message), { code: 'INVALID_POINT_TAGS' });
}

function conflict() {
    return Object.assign(new Error('标签已被其他管理员修改，请重新打开后再保存'), { code: 'TAG_CONFIG_CONFLICT' });
}

function normalizeCatalog(input, previous, region) {
    if (!Array.isArray(input) || input.length > 200) throw invalid('标签目录最多包含 200 个标签');
    const existing = new Map(previous.map(tag => [tag.id, tag]));
    const names = new Set();
    return input.map(tag => {
        const name = typeof tag?.name === 'string' ? tag.name.trim().normalize('NFC') : '';
        if (!name || [...name].length > 24 || /[\u0000-\u001f\u007f]/.test(name)) {
            throw invalid('标签名须为 1 至 24 个字符且不能换行');
        }
        if (names.has(name.toLowerCase())) throw invalid(`标签名称重复：${name}`);
        names.add(name.toLowerCase());
        if (tag.region !== undefined && tag.region !== region) throw invalid('请只保存当前地域的标签');
        const old = existing.get(tag.id);
        if (!palette.includes(tag.color) && !(old && old.color === tag.color && /^#[0-9A-F]{6}$/i.test(tag.color))) throw invalid('请选择预设的标签颜色');
        // Only the server issues IDs. Never revive an old association by reusing a name.
        if (tag.id !== undefined && !existing.delete(tag.id)) throw invalid('标签标识无效或重复');
        return { id: tag.id ?? randomUUID(), name, color: tag.color, region,
            ...(old?.legacyId && {legacyId: old.legacyId}) };
    });
}

async function saveTagConfig(input, actor) {
    const before = await catalog();
    const scope = forActor(before, actor);
    const region = input?.region === undefined ? scope.default_region : input.region;
    if (!scope.regions.includes(region)) {
        throw Object.assign(new Error('无权编辑该地域的标签'), { code: 'TAG_REGION_DENIED' });
    }
    if (input?.revision !== before.revision) throw conflict();
    const max = input.max_per_point;
    if (!Number.isInteger(max) || max < 1 || max > 24) throw invalid('每个点位的标签上限须为 1 至 24 的整数');
    const previous = before.tags.filter(tag => tag.region === region);
    const next = { max_per_point: max, tags: normalizeCatalog(input.tags, previous, region) };
    const changes = settingChanges({ max_per_point: '每点标签上限', tags: '标签目录' }, {max_per_point: before.max_per_point, tags: previous}, next);
    if (!changes.length) return { config: scope, changes, region };

    const revision = before.revision + 1;
    const tags = [...before.tags.filter(tag => tag.region !== region), ...next.tags];
    const doc = { max_per_point: max, tags, revision, updated_at: new Date(), updated_by: actor.id };
    if (!before.revision) {
        try {
            await settings.insert({ _id: ID, ...doc });
        } catch (error) {
            if (error.errorType === 'uniqueViolated') throw conflict();
            throw error;
        }
    } else {
        const count = await settings.update({ _id: ID, revision: before.revision }, { $set: doc });
        if (!count) throw conflict();
    }
    return { config: forActor(doc, actor), changes, region };
}

// Resolve once per request (not per point). A removed ID immediately stops
// resolving, even for recycled points. No cross-region mass rewrite is needed.
async function getTagIndex() {
    const { tags, max_per_point } = await catalog();
    const byRegion = new Map();
    for (const tag of tags) {
        if (!byRegion.has(tag.region)) byRegion.set(tag.region, new Map());
        const map = byRegion.get(tag.region);
        const visible = publicTag(tag);
        map.set(tag.id, visible);
        if (tag.legacyId) map.set(tag.legacyId, visible);
    }
    return { byRegion, limit: max_per_point };
}

function pointTags(point, index) {
    const local = index.byRegion.get(normalizePointRegion(point.region));
    const tags = local && Array.isArray(point.tag_ids)
        ? point.tag_ids.map(id => local.get(id)).filter(Boolean) : [];
    return { tag_ids: tags.map(tag => tag.id), tags };
}

function selectionError(ids, index, region) {
    const local = index.byRegion.get(normalizePointRegion(region));
    if (!Array.isArray(ids)) return '请提交标签列表';
    if (ids.length > index.limit) return `每个点位最多可选择 ${index.limit} 个标签`;
    if (new Set(ids).size !== ids.length) return '不能重复选择同一标签';
    if (!ids.every(id => typeof id === 'string' && local?.get(id)?.id === id)) return '标签不存在或已删除，请刷新后重新选择';
    return null;
}

module.exports = { getTagConfig, saveTagConfig: queueRegionWrite(saveTagConfig), getTagIndex, pointTags, selectionError };