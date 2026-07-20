function validatePassword(password) {
    const text = String(password || '');
    if (text.length < 6 || text.length > 20) {
        return { valid: false, error: '密码长度需为6到20位' };
    }

    if (!/^[\x21-\x7E]+$/.test(text)) {
        return { valid: false, error: '密码只能包含数字、英文大小写及特殊字符' };
    }

    if (/^\d+$/.test(text)) {
        return { valid: false, error: '密码不能全部是数字' };
    }

    return { valid: true };
}

function isValidPassword(password) {
    return validatePassword(password).valid;
}

function isSamePasswordText(oldPassword, newPassword) {
    return String(oldPassword || '') === String(newPassword || '');
}

function shouldRequirePasswordChange(user = {}) {
    if (!user) {
        return false;
    }

    if (user.must_change_password === true) {
        return true;
    }

    if (user.must_change_password === false) {
        return false;
    }

    const username = String(user.username || '').trim().toLowerCase();
    return username !== 'admin' && !user.last_login_at;
}

module.exports = {
    validatePassword,
    isValidPassword,
    isSamePasswordText,
    shouldRequirePasswordChange
};
