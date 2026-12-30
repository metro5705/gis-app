// 从 User-Agent 解析操作系统与浏览器版本（仅用于登录日志记录）
function parseUserAgent(userAgent) {
    const ua = String(userAgent || '');

    let os = '';
    // OkHttp 是 Android 客户端的默认 User-Agent（非浏览器），识别为移动端
    if (/okhttp/i.test(ua)) os = 'Android';
    else if (/Windows NT 10\.0/.test(ua)) os = 'Windows 10/11';
    else if (/Windows NT 6\.3/.test(ua)) os = 'Windows 8.1';
    else if (/Windows NT 6\.1/.test(ua)) os = 'Windows 7';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Android (\d+(\.\d+)*)/.test(ua)) os = `Android ${ua.match(/Android (\d+(\.\d+)*)/)[1]}`;
    else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
    else if (/Mac OS X/.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let browser = '';
    if (/okhttp/i.test(ua)) browser = '';
    else if (/Edg\//.test(ua)) browser = 'Edge';
    else if (/OPR\//.test(ua) || /Opera/.test(ua)) browser = 'Opera';
    else if (/MicroMessenger\//.test(ua)) browser = 'WeChat';
    else if (/Firefox\//.test(ua)) browser = 'Firefox';
    else if (/Chrome\//.test(ua)) browser = 'Chrome';
    else if (/Safari\//.test(ua)) browser = 'Safari';
    else if (/MSIE|Trident/.test(ua)) browser = 'IE';

    let browserVersion = '';
    const versionPatterns = [
        ['Edge', /Edg\/(\d+(\.\d+)*)/],
        ['Opera', /OPR\/(\d+(\.\d+)*)/],
        ['WeChat', /MicroMessenger\/(\d+(\.\d+)*)/],
        ['Firefox', /Firefox\/(\d+(\.\d+)*)/],
        ['Chrome', /Chrome\/(\d+(\.\d+)*)/],
        ['Safari', /Version\/(\d+(\.\d+)*)/],
        ['IE', /(?:MSIE |rv:)(\d+(\.\d+)*)/]
    ];
    for (const [name, pattern] of versionPatterns) {
        if (browser === name || (name === 'Chrome' && browser === 'Chrome')) {
            const match = ua.match(pattern);
            if (match) {
                browserVersion = match[1];
                break;
            }
        }
    }

    const browserDisplay = browserVersion ? `${browser} ${browserVersion}` : browser;
    return { os: os || 'Unknown', browser: browserDisplay || 'Unknown' };
}

module.exports = { parseUserAgent };
