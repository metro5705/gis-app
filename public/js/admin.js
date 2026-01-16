// Admin Console - Main Script
let currentUser = null;
let selectedPointIds = [];

// Role labels
const roleLabels = {
    normal: '普通用户',
    advanced: '高级用户',
    admin: '管理员'
};

// Log type labels
const logTypeLabels = {
    login: '用户登录',
    logout: '用户登出',
    point_create: '创建点位',
    point_update: '更新点位',
    point_delete: '删除点位',
    point_batch_import: '批量导入',
    point_batch_delete: '批量删除',
    media_upload: '上传媒体',
    media_delete: '删除媒体',
    user_create: '创建用户',
    user_update: '更新用户',
    user_delete: '删除用户'
};

// Progress/Status labels (was color)
const colorLabels = {
    green: '已完工',
    yellow: '待割接',
    red: '无法完工',
    blue: '待施工'
};

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    await checkAuth();
    initEventListeners();
    await loadPoints();
});

// Check authentication and authorization
async function checkAuth() {
    if (!api.token) {
        window.location.href = '/';
        return;
    }

    try {
        const data = await api.getCurrentUser();
        currentUser = data.user;

        // Advanced and Admin users can access console
        if (currentUser.role !== 'admin' && currentUser.role !== 'advanced') {
            showToast('权限不足', 'error');
            setTimeout(() => {
                window.location.href = '/';
            }, 1500);
            return;
        }

        document.getElementById('username').textContent = currentUser.username;
        document.getElementById('userRoleBadge').textContent = roleLabels[currentUser.role];
        document.getElementById('userRoleBadge').className = `user-role ${currentUser.role}`;

        // Hide user management and logs for non-admin users
        if (currentUser.role !== 'admin') {
            document.getElementById('usersTabBtn').style.display = 'none';
            document.getElementById('logsTabBtn').style.display = 'none';
        }
    } catch (err) {
        window.location.href = '/';
    }
}

// Initialize event listeners
function initEventListeners() {
    // Logout
    document.getElementById('logoutBtn').addEventListener('click', () => {
        api.logout();
        window.location.href = '/';
    });

    // Tab navigation
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const tabId = btn.dataset.tab;
            switchTab(tabId);
        });
    });

    // Point management
    document.getElementById('importBtn').addEventListener('click', () => {
        document.getElementById('importFile').click();
    });
    document.getElementById('importFile').addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleImport(e.target.files[0]);
            e.target.value = ''; // Reset input
        }
    });

    document.getElementById('exportBtn').addEventListener('click', handleExport);
    document.getElementById('batchDeleteBtn').addEventListener('click', handleBatchDelete);


    document.getElementById('selectAllPoints').addEventListener('change', (e) => {
        const checked = e.target.checked;
        const checkboxes = document.querySelectorAll('.point-checkbox');
        checkboxes.forEach(cb => cb.checked = checked);
        updateSelectedCount();
    });

    // User management (admin only)
    document.getElementById('addUserBtn').addEventListener('click', openAddUserModal);
    document.getElementById('userForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        await handleUserSubmit();
    });

    // Log filter
    document.getElementById('logTypeFilter').addEventListener('change', () => {
        loadLogs(1);
    });

    // Close modals
    document.querySelectorAll('.close-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            hideModal(btn.dataset.modal);
        });
    });

    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                hideModal(modal.id);
            }
        });
    });
}

// Jump to point on map
function jumpToPoint(pointId) {
    window.open(`/?focus=${pointId}`, '_blank');
}

// Switch tab
function switchTab(tabId) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
    });

    document.querySelectorAll('.tab-panel').forEach(panel => {
        panel.classList.remove('active');
    });

    document.getElementById(`${tabId}Panel`).classList.add('active');

    // Load data for the tab
    if (tabId === 'points') {
        loadPoints();
    } else if (tabId === 'users') {
        loadUsers();
    } else if (tabId === 'logs') {
        loadLogs(1);
    }
}

// =============== Points Management ===============

async function loadPoints() {
    const tbody = document.getElementById('pointsTableBody');
    tbody.innerHTML = '<tr><td colspan="7" class="loading">加载中...</td></tr>';

    try {
        const points = await api.getPoints();
        tbody.innerHTML = '';

        if (points.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="loading">暂无点位数据</td></tr>';
            return;
        }

        points.forEach(point => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><input type="checkbox" class="point-checkbox" data-id="${point.id}"></td>
                <td>${point.name}</td>
                <td><span class="color-badge ${point.color}">${colorLabels[point.color]}</span></td>
                <td>${point.lng.toFixed(6)}</td>
                <td>${point.lat.toFixed(6)}</td>
                <td>${point.creator_name}</td>
                <td>${new Date(point.created_at).toLocaleString('zh-CN')}</td>
                <td>
                    <button class="action-btn text-btn" onclick="jumpToPoint('${point.id}')" title="在地图上查看">
                        <svg viewBox="0 0 24 24" fill="currentColor" style="width:16px;height:16px;">
                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                        </svg>
                    </button>
                </td>
            `;
            tbody.appendChild(tr);
        });

        // Add checkbox event listeners
        document.querySelectorAll('.point-checkbox').forEach(cb => {
            cb.addEventListener('change', updateSelectedCount);
        });

        updateSelectedCount();
    } catch (err) {
        showToast('加载点位失败: ' + err.message, 'error');
        tbody.innerHTML = '<tr><td colspan="7" class="loading">加载失败</td></tr>';
    }
}

function handleSelectAll(e) {
    const checkboxes = document.querySelectorAll('.point-checkbox');
    checkboxes.forEach(cb => {
        cb.checked = e.target.checked;
    });
    updateSelectedCount();
}

function updateSelectedCount() {
    const selectedCheckboxes = document.querySelectorAll('.point-checkbox:checked');
    selectedPointIds = Array.from(selectedCheckboxes).map(cb => cb.dataset.id);

    const count = selectedPointIds.length;
    document.getElementById('selectedCount').textContent = `已选中 ${count} 项`;

    const batchDeleteBtn = document.getElementById('batchDeleteBtn');

    if (count > 0) {
        batchDeleteBtn.removeAttribute('disabled');
    } else {
        batchDeleteBtn.setAttribute('disabled', 'true');
    }

    // Update select all checkbox state
    const allCheckboxes = document.querySelectorAll('.point-checkbox');
    document.getElementById('selectAllPoints').checked =
        allCheckboxes.length > 0 && selectedPointIds.length === allCheckboxes.length;
}

async function handleImport(file) {
    try {
        const text = await file.text();
        const data = JSON.parse(text);

        let pointsToImport = [];
        if (Array.isArray(data)) {
            pointsToImport = data;
        } else if (data.points && Array.isArray(data.points)) {
            pointsToImport = data.points;
        } else {
            throw new Error('无效的JSON格式');
        }

        if (pointsToImport.length === 0) {
            showToast('没有可导入的点位数据', 'warning');
            return;
        }

        const result = await api.importPoints(pointsToImport);

        // Build summary message
        let summary = `导入完成！\n\n`;
        summary += `✅ 成功导入: ${result.imported_count} 个\n`;
        if (result.skipped_count > 0) {
            summary += `⏭️ 跳过 (坐标重复): ${result.skipped_count} 个\n`;
        }
        if (result.errors && result.errors.length > 0) {
            summary += `❌ 导入失败: ${result.errors.length} 个\n`;
        }

        // Show summary in alert popup
        alert(summary);

        await loadPoints();
    } catch (err) {
        showToast('导入失败: ' + err.message, 'error');
    }
}

async function handleExport() {
    try {
        const data = await api.exportPoints();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `points_export_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast(`成功导出 ${data.length} 个点位`, 'success');
    } catch (err) {
        showToast('导出失败: ' + err.message, 'error');
    }
}

async function handleBatchDelete() {
    if (selectedPointIds.length === 0) return;

    if (!confirm(`确定要删除选中的 ${selectedPointIds.length} 个点位吗？相关的图片也会被删除。`)) {
        return;
    }

    try {
        const result = await api.batchDeletePoints(selectedPointIds);
        showToast(`成功删除 ${result.deleted_count} 个点位`, 'success');
        await loadPoints();
    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
    }
}

// =============== Users Management ===============

async function loadUsers() {
    const tbody = document.getElementById('usersTableBody');
    tbody.innerHTML = '<tr><td colspan="5" class="loading">加载中...</td></tr>';

    try {
        const users = await api.getUsers();
        tbody.innerHTML = '';

        if (users.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="loading">暂无用户</td></tr>';
            return;
        }

        users.forEach(user => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${user.id}</td>
                <td>${user.username}</td>
                <td><span class="role-badge ${user.role}">${roleLabels[user.role]}</span></td>
                <td>${new Date(user.created_at).toLocaleString('zh-CN')}</td>
                <td class="table-actions">
                    <button class="btn-sm btn-edit" onclick="editUser('${user.id}')">编辑</button>
                    ${user.id !== currentUser.id ?
                    `<button class="btn-sm btn-delete" onclick="deleteUser('${user.id}')">删除</button>` :
                    ''}
                </td>
            `;
            tbody.appendChild(tr);
        });
    } catch (err) {
        showToast('加载用户列表失败: ' + err.message, 'error');
        tbody.innerHTML = '<tr><td colspan="5" class="loading">加载失败</td></tr>';
    }
}

function openAddUserModal() {
    document.getElementById('userModalTitle').textContent = '新增用户';
    document.getElementById('userId').value = '';
    document.getElementById('userForm').reset();
    document.getElementById('userPassword').required = true;
    document.getElementById('passwordHint').style.display = 'none';
    showModal('userModal');
}

async function editUser(userId) {
    try {
        const users = await api.getUsers();
        const user = users.find(u => u.id === userId);

        if (!user) {
            showToast('用户不存在', 'error');
            return;
        }

        document.getElementById('userModalTitle').textContent = '编辑用户';
        document.getElementById('userId').value = userId;
        document.getElementById('userUsername').value = user.username;
        document.getElementById('userPassword').value = '';
        document.getElementById('userPassword').required = false;
        document.getElementById('passwordHint').style.display = 'block';
        document.getElementById('userRole').value = user.role;

        showModal('userModal');
    } catch (err) {
        showToast('获取用户信息失败: ' + err.message, 'error');
    }
}

async function deleteUser(userId) {
    if (!confirm('确定要删除这个用户吗？')) return;

    try {
        await api.deleteUser(userId);
        showToast('用户已删除', 'success');
        await loadUsers();
    } catch (err) {
        showToast('删除失败: ' + err.message, 'error');
    }
}

async function handleUserSubmit() {
    const userId = document.getElementById('userId').value;
    const data = {
        username: document.getElementById('userUsername').value,
        role: document.getElementById('userRole').value
    };

    const password = document.getElementById('userPassword').value;
    if (password) {
        data.password = password;
    }

    try {
        if (userId) {
            await api.updateUser(userId, data);
            showToast('用户已更新', 'success');
        } else {
            if (!password) {
                showToast('请输入密码', 'error');
                return;
            }
            data.password = password;
            await api.createUser(data);
            showToast('用户已创建', 'success');
        }

        hideModal('userModal');
        await loadUsers();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// =============== Logs ===============

let currentLogPage = 1;

async function loadLogs(page = 1) {
    currentLogPage = page;
    const tbody = document.getElementById('logsTableBody');
    tbody.innerHTML = '<tr><td colspan="4" class="loading">加载中...</td></tr>';

    const type = document.getElementById('logTypeFilter').value;

    try {
        const data = await api.getLogs(page, 20, type);
        tbody.innerHTML = '';

        if (data.logs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="loading">暂无日志</td></tr>';
            return;
        }

        data.logs.forEach(log => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${new Date(log.created_at).toLocaleString('zh-CN')}</td>
                <td><span class="log-type ${log.type}">${logTypeLabels[log.type] || log.type}</span></td>
                <td>${log.username}</td>
                <td>${formatLogDetails(log.details)}</td>
            `;
            tbody.appendChild(tr);
        });

        // Render pagination
        renderPagination(data.page, data.pages);
    } catch (err) {
        showToast('加载日志失败: ' + err.message, 'error');
        tbody.innerHTML = '<tr><td colspan="4" class="loading">加载失败</td></tr>';
    }
}

function formatLogDetails(details) {
    if (!details || Object.keys(details).length === 0) return '-';

    const parts = [];

    // Point name
    if (details.point_name) parts.push(`点位: ${details.point_name}`);

    // Coordinates
    if (details.lng !== undefined && details.lat !== undefined) {
        parts.push(`经纬度: ${details.lng.toFixed(6)}, ${details.lat.toFixed(6)}`);
    }

    // Color/Progress
    if (details.color) {
        const colorMap = { green: '已完工', yellow: '待割接', red: '无法完工', blue: '待施工' };
        parts.push(`进度: ${colorMap[details.color] || details.color}`);
    }

    // Media info
    if (details.media_type) parts.push(`类型: ${details.media_type}`);
    if (details.media_count !== undefined) parts.push(`媒体数: ${details.media_count}`);

    // Changes for update operations
    if (details.changes && Object.keys(details.changes).length > 0) {
        const changeTexts = [];
        const fieldNames = { name: '名称', color: '进度', lng: '经度', lat: '纬度' };
        const colorMap = { green: '已完工', yellow: '待割接', red: '无法完工', blue: '待施工' };

        for (const [field, change] of Object.entries(details.changes)) {
            let fromVal = change.from;
            let toVal = change.to;

            if (field === 'color') {
                fromVal = colorMap[fromVal] || fromVal;
                toVal = colorMap[toVal] || toVal;
            } else if (field === 'lng' || field === 'lat') {
                fromVal = typeof fromVal === 'number' ? fromVal.toFixed(6) : fromVal;
                toVal = typeof toVal === 'number' ? toVal.toFixed(6) : toVal;
            }

            changeTexts.push(`${fieldNames[field] || field}: ${fromVal}→${toVal}`);
        }
        parts.push(`修改: ${changeTexts.join('; ')}`);
    }

    // Batch operations
    if (details.imported_count !== undefined) parts.push(`导入: ${details.imported_count}`);
    if (details.deleted_count !== undefined) parts.push(`删除: ${details.deleted_count}`);
    if (details.error_count !== undefined && details.error_count > 0) parts.push(`失败: ${details.error_count}`);

    // IP address
    if (details.ip) parts.push(`IP: ${details.ip}`);

    return parts.length > 0 ? parts.join(', ') : '-';
}

function renderPagination(currentPage, totalPages) {
    const container = document.getElementById('logsPagination');

    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }

    let html = '';
    if (currentPage > 1) {
        html += `<button class="page-btn" onclick="loadLogs(${currentPage - 1})">上一页</button>`;
    }

    html += `<span class="page-info">第 ${currentPage} / ${totalPages} 页</span>`;

    if (currentPage < totalPages) {
        html += `<button class="page-btn" onclick="loadLogs(${currentPage + 1})">下一页</button>`;
    }

    container.innerHTML = html;
}

// =============== Helpers ===============

function showModal(id) {
    document.getElementById(id).classList.add('active');
}

function hideModal(id) {
    document.getElementById(id).classList.remove('active');
}

function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = 'toast show ' + type;

    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}
