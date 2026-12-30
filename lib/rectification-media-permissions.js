const { normalizeViewMode } = require('./acceptance-mode');
const { canMutateViewMode } = require('./view-mode-permissions');

const RECTIFICATION_STAGE = 'rectification';
const ACCEPTANCE_MODE = 'acceptance';
const MEDIA_DELETE_ROLES = new Set(['advanced', 'admin']);

function isRectificationInAcceptance(viewMode, stage) {
    return normalizeViewMode(viewMode) === ACCEPTANCE_MODE && stage === RECTIFICATION_STAGE;
}

// 验收模式下"遗留问题整改"允许所有已登录用户添加（普通/高级/管理员）。
function canUploadRectificationMedia(user, viewMode, stage) {
    return !!user && isRectificationInAcceptance(viewMode, stage);
}

// 验收模式下"遗留问题整改"仅高级用户与管理员可删除，普通用户不可删除。
function canDeleteRectificationMedia(user, viewMode, stage) {
    return !!user
        && MEDIA_DELETE_ROLES.has(user.role)
        && isRectificationInAcceptance(viewMode, stage);
}

// 其它阶段沿用原有规则：施工模式所有登录用户可写；验收模式仅管理员可写。
function canUploadMedia(user, viewMode, stage) {
    return canMutateViewMode(user, viewMode)
        || canUploadRectificationMedia(user, viewMode, stage);
}

function canDeleteMedia(user, viewMode, stage) {
    // 删除媒体在服务端的路由上已由 requireRole('advanced', 'admin') 限制，
    // 这里保持一致，避免其它调用方误判普通用户的删除权限。
    if (!user || !MEDIA_DELETE_ROLES.has(user.role)) return false;
    return canMutateViewMode(user, viewMode)
        || canDeleteRectificationMedia(user, viewMode, stage);
}

module.exports = {
    RECTIFICATION_STAGE,
    ACCEPTANCE_MODE,
    isRectificationInAcceptance,
    canUploadRectificationMedia,
    canDeleteRectificationMedia,
    canUploadMedia,
    canDeleteMedia
};
