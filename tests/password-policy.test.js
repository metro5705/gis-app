const test = require('node:test');
const assert = require('node:assert/strict');

const {
    isValidPassword,
    validatePassword,
    isSamePasswordText,
    shouldRequirePasswordChange
} = require('../lib/password-policy');

test('accepts 6 to 20 character passwords with letters, numbers, and symbols', () => {
    assert.equal(isValidPassword('Abc123!'), true);
    assert.equal(isValidPassword('abcdef'), true);
    assert.equal(isValidPassword('ABCdef123@#'), true);
    assert.equal(isValidPassword('a'.repeat(20)), true);
});

test('rejects passwords outside length bounds', () => {
    assert.equal(isValidPassword('Ab1!'), false);
    assert.equal(isValidPassword('a'.repeat(21)), false);
});

test('rejects all-numeric passwords', () => {
    assert.equal(isValidPassword('123456'), false);
    assert.equal(isValidPassword('12345678901234567890'), false);
});

test('validatePassword returns a readable validation result', () => {
    assert.deepEqual(validatePassword('Abc123!'), { valid: true });
    assert.equal(validatePassword('123456').valid, false);
    assert.match(validatePassword('123456').error, /不能全部是数字/);
});

test('detects unchanged password text before hashing', () => {
    assert.equal(isSamePasswordText('Abc123!', 'Abc123!'), true);
    assert.equal(isSamePasswordText('Abc123!', 'abc123!'), false);
});

test('requires password change for flagged users and unmarked first-login non-admin users', () => {
    assert.equal(shouldRequirePasswordChange({ username: 'newbie', must_change_password: true, last_login_at: new Date() }), true);
    assert.equal(shouldRequirePasswordChange({ username: 'newbie', last_login_at: null }), true);
    assert.equal(shouldRequirePasswordChange({ username: 'admin', last_login_at: null }), false);
    assert.equal(shouldRequirePasswordChange({ username: 'old', must_change_password: false, last_login_at: null }), false);
});
