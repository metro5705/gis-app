// API Client
const API_BASE = '/api';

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

    async request(endpoint, options = {}) {
        const headers = {
            'Content-Type': 'application/json',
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
            throw new Error(data.error || '请求失败');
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
    async getPoints(color = '', urgency = '') {
        const params = this.appendViewMode(new URLSearchParams());
        this.appendMultiValueParams(params, 'color', color);
        this.appendMultiValueParams(params, 'urgency', urgency);
        const query = params.toString();
        return this.request(`/points${query ? `?${query}` : ''}`);
    }

    async getPoint(id) {
        const params = this.appendViewMode(new URLSearchParams());
        return this.request(`/points/${id}?${params.toString()}`);
    }

    async createPoint(data) {
        return this.request('/points', {
            method: 'POST',
            body: JSON.stringify({ ...data, view_mode: this.getViewMode() })
        });
    }

    async updatePoint(id, data) {
        return this.request(`/points/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ ...data, view_mode: this.getViewMode() })
        });
    }

    async deletePoint(id) {
        return this.request(`/points/${id}?${this.appendViewMode(new URLSearchParams()).toString()}`, {
            method: 'DELETE'
        });
    }

    async exportPoints(ids = []) {
        const params = this.appendViewMode(new URLSearchParams());
        this.appendMultiValueParams(params, 'id', ids);
        return this.request(`/points/export${params.toString() ? `?${params.toString()}` : ''}`);
    }

    async importPoints(pointsData) {
        return this.request('/points/batch', {
            method: 'POST',
            body: JSON.stringify({ points: pointsData, view_mode: this.getViewMode() })
        });
    }

    async parseWatermarkUrl(url) {
        return this.request('/points/parse-watermark-url', {
            method: 'POST',
            body: JSON.stringify({ url })
        });
    }

    async parseWatermarkImage(file) {
        const formData = new FormData();
        formData.append('image', file);

        let response;
        try {
            response = await fetch(`${API_BASE}/points/parse-watermark-image?${this.appendViewMode(new URLSearchParams()).toString()}`, {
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
            throw new Error(data.error || '水印图片识别失败');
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
        return this.request(`/points/batch/status?${this.appendViewMode(new URLSearchParams()).toString()}`, {
            method: 'PUT',
            body: JSON.stringify({ ids, ...data })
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
            throw new Error(data.error || '上传失败');
        }
        return data;
    }

    async deleteImage(pointId, imageId) {
        return this.request(`/points/${pointId}/images/${imageId}?${this.appendViewMode(new URLSearchParams()).toString()}`, {
            method: 'DELETE'
        });
    }

    // Users (Admin)
    async getUsers() {
        return this.request('/users');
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
    async getLogs(page = 1, limit = 50, type = '') {
        const params = new URLSearchParams({ page, limit });
        if (type) params.append('type', type);
        return this.request(`/logs?${params.toString()}`);
    }

    // Recycle bin (Admin only)
    async getRecycleBinItems() {
        return this.request('/recycle-bin');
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

    async getPublicSettings() {
        return this.request('/settings/public');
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
}

const api = new ApiClient();
