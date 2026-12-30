(function () {
    'use strict';

    const section = document.getElementById('mobileLoginVersionsSection');
    if (!section) return;
    const form = document.getElementById('mobileLoginVersionsForm');
    const ios = document.getElementById('mobileLoginMinIOS');
    const android = document.getElementById('mobileLoginMinAndroid');
    const save = document.getElementById('saveMobileLoginVersions');
    const status = document.getElementById('mobileLoginVersionsStatus');
    let loaded = false;
    let loading = false;

    function setDisabled(disabled) {
        ios.disabled = android.disabled = save.disabled = disabled;
    }

    function showVersions(versions) {
        ios.value = versions.ios;
        android.value = versions.android;
    }

    const latest = document.getElementById('mobileLatestVersion');
    let checkingRelease = false;
    async function showLatestRelease() {
        if (!latest || checkingRelease) return;
        checkingRelease = true;
        try {
            const release = await api.request('/mobile/android-update', { cache: 'no-store' });
            const name = release?.version_name;
            latest.textContent = (typeof name === 'string' && name.trim()) || '暂无法获取';
        } catch {
            latest.textContent = '暂无法获取';
        } finally {
            checkingRelease = false;
        }
    }

    section.addEventListener('toggle', async () => {
        if (!section.open) return;
        showLatestRelease();
        if (loaded || loading) return;
        loading = true;
        status.textContent = '正在加载版本设置…';
        try {
            showVersions(await api.getMobileLoginVersions());
            loaded = true;
            setDisabled(false);
            status.textContent = '';
        } catch (err) {
            status.textContent = `加载失败：${err.message}。收起后重新展开可重试。`;
        } finally {
            loading = false;
        }
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (save.disabled) return;
        const versions = { ios: ios.value.trim(), android: android.value.trim() };
        setDisabled(true);
        status.textContent = '正在保存版本设置…';
        try {
            showVersions(await api.updateMobileLoginVersions(versions));
            status.textContent = '已保存最低登录版本。';
        } catch (err) {
            status.textContent = `保存失败：${err.message}`;
        } finally {
            setDisabled(false);
        }
    });
})();
