// API Client
const API_BASE = '/api';

const POINT_REQUIREMENTS_CODE = 'POINT_REQUIREMENTS_UNMET';
const REQUIREMENT_STAGE_LABELS = {
    before: '整改前图片/视频',
    after: '整改后图片/视频',
    after_photo: '整改后照片',
    acceptance: '验收图片/视频',
    rectification: '遗留问题整改',
    acceptance_workload: '验收工作量'
};

/**
 * 服务端返回的 422 缺项校验错误。保留 code/can_override/missing，
 * 以便页面在可强制保存时弹出确认、不可强制时展示可操作提示。
 */
class ApiError extends Error {
    constructor(message, details = {}) {
        super(message || '请求失败');
        this.name = 'ApiError';
        this.status = Number(details.status) || 0;
        this.code = typeof details.code === 'string' ? details.code : '';
        this.canOverride = details.canOverride === true;
        this.missing = Array.isArray(details.missing) ? details.missing.slice() : [];
        this.data = details.data || null;
    }

    get isPointRequirementsUnmet() {
        return this.code === POINT_REQUIREMENTS_CODE;
    }
}

function isPointRequirementsUnmetError(error) {
    if (!error) return false;
    if (error.code === POINT_REQUIREMENTS_CODE) return true;
    return !!(error.data && error.data.code === POINT_REQUIREMENTS_CODE);
}

function canOverridePointRequirements(error) {
    if (!isPointRequirementsUnmetError(error)) return false;
    if (error.canOverride === true) return true;
    return !!(error.data && error.data.can_override === true);
}

function describeMissingPointRequirements(missing) {
    if (!Array.isArray(missing) || missing.length === 0) return '';
    const seen = new Set();

    return missing.map(item => {
        if (item === undefined || item === null) return '';
        if (typeof item === 'string') {
            const key = item.trim();
            return REQUIREMENT_STAGE_LABELS[key] || key;
        }
        if (typeof item !== 'object') return String(item).trim();

        let text = '';
        if (Array.isArray(item.stages) && item.stages.length > 0) {
            const stages = item.stages
                .map(stage => REQUIREMENT_STAGE_LABELS[stage] || String(stage))
                .join('、');
            text = item.point_name ? `${item.point_name}：缺少${stages}` : `缺少${stages}`;
        } else if (item.stage) {
            text = item.message || `缺少${REQUIREMENT_STAGE_LABELS[item.stage] || item.stage}`;
        }

        if (!text) {
            text = item.message || item.label || item.detail || item.reason || item.name || item.field || '';
        }
        if (!text) {
            try {
                text = JSON.stringify(item);
            } catch (err) {
                text = String(item);
            }
        }
        return String(text || '').trim();
    }).filter(text => {
        if (!text || seen.has(text)) return false;
        seen.add(text);
        return true;
    }).join('；');
}

function formatPointRequirementError(error) {
    const base = (error && error.message) || '缺少必要材料，操作被服务器拒绝';
    const missingText = describeMissingPointRequirements(error && error.missing);
    if (!missingText || base.includes(missingText)) return base;
    return `${base}（缺项：${missingText}）`;
}

function buildPointRequirementConfirmMessage(error) {
    const base = (error && error.message) || '当前操作缺少必要材料，服务器拒绝了本次保存。';
    const missingText = describeMissingPointRequirements(error && error.missing);
    const detail = missingText && !base.includes(missingText) ? `\n\n缺项：${missingText}` : '';
    return `${base}${detail}\n\n继续将强制保存并跳过该检查，是否继续？`;
}

const PointRequirements = Object.freeze({
    code: POINT_REQUIREMENTS_CODE,
    isUnmet: isPointRequirementsUnmetError,
    canOverride: canOverridePointRequirements,
    describeMissing: describeMissingPointRequirements,
    formatError: formatPointRequirementError,
    buildConfirmMessage: buildPointRequirementConfirmMessage
});

if (typeof window !== 'undefined') {
    window.PointRequirements = PointRequirements;
    window.ApiError = ApiError;
}

class ApiClient {
    constructor() {
        this.token = localStorage.getItem('token');
    }

    getViewMode() {
        if (window.PointViewMode && typeof window.PointViewMode.getViewMode === 'function') {
            return window.PointViewMode.getViewMode();
        }
        return 'construction';
    }

    appendViewMode(params = new URLSearchParams()) {
        params.set('view_mode', this.getViewMode());
        return params;
    }

    getClientDeviceId() {
        const storageKey = 'client_device_id';
        let deviceId = localStorage.getItem(storageKey);
        if (!deviceId) {
            deviceId = (window.crypto && typeof window.crypto.randomUUID === 'function')
                ? window.crypto.randomUUID()
                : `device-${Date.now()}-${Math.random().toString(16).slice(2)}`;
            localStorage.setItem(storageKey, deviceId);
        }
        return deviceId;
    }

    setToken(token) {
        this.token = token;
        if (token) {
            localStorage.setItem('token', token);
        } else {
            localStorage.removeItem('token');
        }
    }

    async parseResponseData(response, fallbackError = '请求失败') {
        const contentType = response.headers.get('content-type') || '';

        if (contentType.includes('application/json')) {
            try {
                return await response.json();
            } catch (err) {
                return { error: fallbackError };
            }
        }

        const text = (await response.text()).trim();
        if (!text) {
            return {};
        }

        if (text.startsWith('<!DOCTYPE') || text.startsWith('<html')) {
            return { error: fallbackError };
        }

        return { error: text };
    }

    createApiError(status, data = {}) {
        const payload = data && typeof data === 'object' ? data : { error: String(data || '') };
        return new ApiError(payload.error || '请求失败', {
            status,
            code: payload.code,
            canOverride: payload.can_override === true,
            missing: payload.missing,
            data: payload
        });
    }

    async request(endpoint, options = {}) {
        const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
        const headers = {
            ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
            ...options.headers
        };

        if (this.token) {
            headers['Authorization'] = `Bearer ${this.token}`;
        }

        const response = await fetch(`${API_BASE}${endpoint}`, {
            ...options,
            headers
        });

        const data = await this.parseResponseData(response);

        if (!response.ok) {
            throw this.createApiError(response.status, data);
        }

        return data;
    }

    // Auth
    async login(username, password) {
        const data = await this.request('/auth/login', {
            method: 'POST',
            headers: { 'X-Client-Device-Id': this.getClientDeviceId() },
            body: JSON.stringify({ username, password })
        });
        this.setToken(data.token);
        return data;
    }

    async getCurrentUser() {
        return this.request('/auth/me');
    }

    async changePassword(oldPassword, newPassword) {
        return this.request('/auth/password', {
            method: 'PUT',
            body: JSON.stringify({
                old_password: oldPassword,
                new_password: newPassword
            })
        });
    }

    // 登出：通知服务端使 token 失效（递增 tokenVersion）并清除 auth_token cookie，
    // 然后清除本地 token。即使服务端调用失败也继续本地登出。
    async logout() {
        if (this.token) {
            try {
                await this.request('/auth/logout', { method: 'POST' });
            } catch (err) {
                // 忽略服务端错误（如网络问题），仍继续本地登出
                console.warn('Server logout failed, continuing with local logout:', err.message);
            }
        }
        this.setToken(null);
    }

    appendMultiValueParams(params, key, value) {
        if (value === undefined || value === null || value === '') {
            return;
        }

        const rawValues = Array.isArray(value)
            ? value
            : (value instanceof Set ? Array.from(value) : [value]);

        rawValues
            .flatMap(item => String(item || '').split(','))
            .map(item => item.trim())
            .filter(Boolean)
            .forEach(item => params.append(key, item));
    }

    // Points
    getPointTagConfig() {
        return this.request('/points/tags/config', { cache: 'no-store' });
    }

    updatePointTagConfig(config) {
        return this.request('/points/tags/config', { method: 'PUT', body: JSON.stringify(config) });
    }

    async getPoints(color = '', urgency = '', batch = '', tagIds = []) {
        const params = this.appendViewMode(new URLSearchParams());
        this.appendMultiValueParams(params, 'color', color);
        this.appendMultiValueParams(params, 'urgency', urgency);
        this.appendMultiValueParams(params, 'batch', batch);
        if (tagIds.length) params.set('tag_ids', tagIds.join(','));
        const query = params.toString();
        return this.request(`/points${query ? `?${query}` : ''}`);
    }

    appendConsoleRegions(params, regions) {
        for (const name of regions) params.append('region', name);
        return params;
    }

    async getConsolePoints(regions = []) {
        const params = this.appendConsoleRegions(this.appendViewMode(new URLSearchParams()), regions);
        return this.request(`/points/console?${params}`);
    }

    reviewConsoleWorkload(id, expected, change, regions) {
        const params = this.appendConsoleRegions(new URLSearchParams({ view_mode: 'acceptance' }), regions);
        return this.request(`/points/console/${encodeURIComponent(id)}/workload-review?${params}`, {
            method: 'PUT', body: JSON.stringify({ expected_workload: expected, ...change })
        });
    }

    async getPoint(id) {
        const params = this.appendViewMode(new URLSearchParams());
        return this.request(`/points/${id}?${params.toString()}`);
    }

    buildCreatePointFormData(data, beforeMedia = []) {
        const formData = new FormData();
        formData.append('point', JSON.stringify(data));
        (Array.isArray(beforeMedia) ? beforeMedia : []).forEach(file => {
            if (!file) return;
            formData.append('before_media', file, file.name || 'before-media');
        });
        return formData;
    }

    /**
     * 创建点位。带整改前媒体时使用 multipart，前后端一次请求完成点位与附件保存；
     * 不带附件时仍使用 JSON（覆盖“无附件即无需上传”及管理员强制保存场景）。
     */
    async createPoint(data = {}, options = {}) {
        const normalizedOptions = Array.isArray(options) ? { beforeMedia: options } : (options || {});
        const beforeMedia = Array.isArray(normalizedOptions.beforeMedia)
            ? normalizedOptions.beforeMedia.filter(Boolean)
            : [];
        const payload = { ...data, view_mode: this.getViewMode() };
        delete payload.force_requirements;
        if (normalizedOptions.forceRequirements === true || (data && data.force_requirements === true)) {
            payload.force_requirements = true;
        }

        if (beforeMedia.length > 0) {
            return this.request('/points', {
                method: 'POST',
                body: this.buildCreatePointFormData(payload, beforeMedia)
            });
        }

        return this.request('/points', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
    }

    async updatePoint(id, data = {}, options = {}) {
        const payload = { ...data, view_mode: this.getViewMode() };
        const forceRequirements = (options && options.forceRequirements === true)
            || (data && data.force_requirements === true);
        delete payload.force_requirements;
        if (forceRequirements === true) {
            payload.force_requirements = true;
        }
        return this.request(`/points/${id}`, {
            method: 'PUT',
            body: JSON.stringify(payload)
        });
    }

    quickFillAcceptanceWorkload(id, { acceptance_workload, construction_materials }) {
        return this.request(`/points/${encodeURIComponent(id)}/acceptance-workload?view_mode=acceptance`, {
            method: 'PUT',
            body: JSON.stringify({ acceptance_workload, construction_materials })
        });
    }

    async updateAcceptanceIssue(id, acceptanceIssue) {
        return this.request(`/points/${encodeURIComponent(id)}/acceptance-issue?view_mode=construction`, {
            method: 'PUT',
            body: JSON.stringify({ acceptance_issue: acceptanceIssue })
        });
    }

    async deletePoint(id) {
        return this.request(`/points/${id}?${this.appendViewMode(new URLSearchParams()).toString()}`, {
            method: 'DELETE'
        });
    }

    async exportPoints(ids = [], regions = []) {
        const params = this.appendConsoleRegions(this.appendViewMode(new URLSearchParams()), regions);
        this.appendMultiValueParams(params, 'id', ids);
        return this.request(`/points/console/export?${params}`);
    }

    async importPoints(pointsData, options = {}) {
        const payload = { points: pointsData, view_mode: this.getViewMode() };
        if (options && options.forceRequirements === true) {
            payload.force_requirements = true;
        }
        return this.request('/points/batch', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
    }

    async parseWatermarkImage(file) {
        const formData = new FormData();
        formData.append('image', file);
        const params = this.appendViewMode(new URLSearchParams({ partial: '1' }));

        let response;
        try {
            response = await fetch(`${API_BASE}/points/parse-watermark-image?${params}`, {
                method: 'POST',
                headers: this.token ? { 'Authorization': `Bearer ${this.token}` } : {},
                body: formData
            });
        } catch (err) {
            console.error('Parse Watermark Image Error:', err);
            if (err.message === 'Failed to fetch') {
                throw new Error('网络请求失败，无法上传水印图片进行识别');
            }
            throw err;
        }

        const data = await this.parseResponseData(response, '水印图片识别失败');
        if (!response.ok) {
            throw this.createApiError(response.status, data);
        }
        return data;
    }

    async batchDeletePoints(ids) {
        return this.request(`/points/batch?${this.appendViewMode(new URLSearchParams()).toString()}`, {
            method: 'DELETE',
            body: JSON.stringify({ ids })
        });
    }

    async batchUpdatePointStatus(ids, data = {}) {
        const payload = { ids, ...data };
        delete payload.force_requirements;
        if (data && data.force_requirements === true) {
            payload.force_requirements = true;
        }
        return this.request(`/points/batch/status?${this.appendViewMode(new URLSearchParams()).toString()}`, {
            method: 'PUT',
            body: JSON.stringify(payload)
        });
    }

    async getBatchUsage(name = '') {
        const params = new URLSearchParams({ name });
        return this.request(`/points/batch/usage?${params.toString()}`);
    }

    async migrateBatch(from = '', to = '') {
        return this.request('/points/batch/migrate', {
            method: 'PUT',
            body: JSON.stringify({ from, to })
        });
    }

    async uploadImage(pointId, file, stage = 'before') {
        const formData = new FormData();
        formData.append('image', file);
        formData.append('stage', stage);

        let response;
        try {
            response = await fetch(`${API_BASE}/points/${pointId}/images?${this.appendViewMode(new URLSearchParams()).toString()}`, {
                method: 'POST',
                headers: this.token ? { 'Authorization': `Bearer ${this.token}` } : {},
                body: formData
            });
        } catch (err) {
            console.error('Upload Error:', err);
            if (err.message === 'Failed to fetch') {
                throw new Error('网络请求失败，可能是服务器未启动、连接断开或文件过大');
            }
            throw err;
        }

        const data = await this.parseResponseData(response, '上传失败');
        if (!response.ok) {
            throw this.createApiError(response.status, data);
        }
        return data;
    }

    async deleteImage(pointId, imageId) {
        return this.request(`/points/${pointId}/images/${imageId}?${this.appendViewMode(new URLSearchParams()).toString()}`, {
            method: 'DELETE'
        });
    }

    // Watermark captures have their own API; the Web client never creates them.
    getWatermarkOwners() {
        return this.request('/watermarks/owners');
    }

    getWatermarkPoints(ownerId) {
        const query = ownerId ? `?${new URLSearchParams({ owner_id: ownerId })}` : '';
        return this.request(`/watermarks/points${query}`);
    }

    getWatermarkPhotos(pointId, cursor) {
        const query = new URLSearchParams({ limit: 12 });
        if (cursor) query.set('before', cursor);
        return this.request(`/watermarks/points/${encodeURIComponent(pointId)}/photos?${query}`);
    }

    deleteWatermarkPhoto(photoId) {
        return this.request(`/watermarks/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE' });
    }

    // Users (Admin)
    async getUsers(regions = []) {
        const query = this.appendConsoleRegions(new URLSearchParams(), regions).toString();
        return this.request(`/users${query ? `?${query}` : ''}`);
    }

    async createUser(data) {
        return this.request('/users', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    }

    async updateUser(id, data) {
        return this.request(`/users/${id}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    }

    async deleteUser(id) {
        return this.request(`/users/${id}`, {
            method: 'DELETE'
        });
    }

    // Logs (Admin only)
    async getLogs(page = 1, limit = 50, type = '', search = '', regions = []) {
        const params = this.appendConsoleRegions(new URLSearchParams({ page, limit }), regions);
        if (type) params.append('type', type);
        if (search) params.append('search', search);
        return this.request(`/logs?${params.toString()}`);
    }

    // Recycle bin (Admin only)
    async getRecycleBinItems(search = '', regions = []) {
        const params = this.appendConsoleRegions(new URLSearchParams(), regions);
        if (search) params.set('q', search);
        const query = params.toString();
        return this.request(`/recycle-bin${query ? `?${query}` : ''}`);
    }

    async restoreRecycleBinItem(id) {
        return this.request(`/recycle-bin/${encodeURIComponent(id)}/restore`, {
            method: 'POST'
        });
    }

    async permanentlyDeleteRecycleBinItem(id) {
        return this.request(`/recycle-bin/${encodeURIComponent(id)}`, {
            method: 'DELETE'
        });
    }

    async permanentlyDeleteRecycleBinItems(ids) {
        return this.request('/recycle-bin/batch', {
            method: 'DELETE',
            body: JSON.stringify({ ids })
        });
    }

    // Settings (Admin)
    async getSettings() {
        return this.request('/settings');
    }

    async getMobileLoginVersions() {
        return this.request('/settings/mobile-login-versions');
    }

    async updateMobileLoginVersions(versions) {
        return this.request('/settings/mobile-login-versions', {
            method: 'PUT',
            body: JSON.stringify(versions)
        });
    }

    async getPublicSettings() {
        return this.request('/settings/public');
    }

    async getAcceptanceWorkloadPrices() {
        return this.request('/settings/acceptance-workload-prices');
    }

    async updateAcceptanceWorkloadPrices(prices) {
        return this.request('/settings/acceptance-workload-prices', {
            method: 'PUT',
            body: JSON.stringify({ prices })
        });
    }

    async updateAmapSettings(payload = {}) {
        return this.request('/settings/amap', {
            method: 'PUT',
            body: JSON.stringify(payload)
        });
    }

    async updateMarkerColors(colors = {}) {
        return this.request('/settings/marker-colors', {
            method: 'PUT',
            body: JSON.stringify({ colors })
        });
    }

    async updateMarkerRules(rules = []) {
        return this.request('/settings/marker-rules', {
            method: 'PUT',
            body: JSON.stringify({ rules })
        });
    }

    async updateMapDisplay(mapDisplay = {}) {
        return this.request('/settings/map-display', {
            method: 'PUT',
            body: JSON.stringify({ map_display: mapDisplay })
        });
    }

    async updateBatches(batches = []) {
        return this.request('/settings/batches', {
            method: 'PUT',
            body: JSON.stringify({ batches })
        });
    }
}

const api = new ApiClient();
