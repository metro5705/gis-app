// API Client
const API_BASE = '/api';

class ApiClient {
    constructor() {
        this.token = localStorage.getItem('token');
    }

    setToken(token) {
        this.token = token;
        if (token) {
            localStorage.setItem('token', token);
        } else {
            localStorage.removeItem('token');
        }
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

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || '请求失败');
        }

        return data;
    }

    // Auth
    async login(username, password) {
        const data = await this.request('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
        this.setToken(data.token);
        return data;
    }

    async getCurrentUser() {
        return this.request('/auth/me');
    }

    logout() {
        this.setToken(null);
    }

    // Points
    async getPoints(color = '') {
        const query = color ? `?color=${color}` : '';
        return this.request(`/points${query}`);
    }

    async getPoint(id) {
        return this.request(`/points/${id}`);
    }

    async createPoint(data) {
        return this.request('/points', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    }

    async updatePoint(id, data) {
        return this.request(`/points/${id}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    }

    async deletePoint(id) {
        return this.request(`/points/${id}`, {
            method: 'DELETE'
        });
    }

    async exportPoints() {
        return this.request('/points/export');
    }

    async importPoints(pointsData) {
        return this.request('/points/batch', {
            method: 'POST',
            body: JSON.stringify({ points: pointsData })
        });
    }

    async batchDeletePoints(ids) {
        return this.request('/points/batch', {
            method: 'DELETE',
            body: JSON.stringify({ ids })
        });
    }

    async uploadImage(pointId, file) {
        const formData = new FormData();
        formData.append('image', file);

        let response;
        try {
            response = await fetch(`${API_BASE}/points/${pointId}/images`, {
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

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || '上传失败');
        }
        return data;
    }

    async deleteImage(pointId, imageId) {
        return this.request(`/points/${pointId}/images/${imageId}`, {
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
}

const api = new ApiClient();

