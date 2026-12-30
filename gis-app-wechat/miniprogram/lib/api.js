const HTTPS_ORIGIN = 'https://dt.636096.xyz';
const DEVELOP_ORIGIN = 'http://43.196.109.41:3000';
function isDevelopment() {
  try {
    return wx.getAccountInfoSync().miniProgram.envVersion === 'develop';
  } catch (_) { return false; }
}
// WeChat trial/release requires a registered HTTPS domain, not a public HTTP IP.
const HTTP_DEVELOPMENT = isDevelopment();
const ORIGIN = HTTP_DEVELOPMENT ? DEVELOP_ORIGIN : HTTPS_ORIGIN;
// wx.request buffers ArrayBuffers; use wx.uploadFile for a single large attachment.
const MULTI_LIMIT = 10 * 1024 * 1024;

function apiPath(path) {
  if (typeof path !== 'string' || !/^\/api\/[a-zA-Z0-9/_%.-]+(?:\?[^#\r\n]*)?$/.test(path)) throw new Error('无效接口地址');
  const segments = path.split('?')[0].split('/').map(decodeURIComponent);
  if (segments.some(part => part === '..' || part === '.' || /[\\/#\x00-\x1f]/.test(part))) throw new Error('无效接口地址');
  return path;
}

function tokenFor(auth) { return auth ? getApp().globalData.token : null; }
function headers(token, extra = {}) {
  return Object.assign({}, extra, token ? { Authorization: 'Bearer ' + token } : {});
}
function networkError(e) {
  return new Error(e && /timeout/i.test(e.errMsg) ? '服务器响应超时，请重试' : '无法连接服务器，请检查网络与小程序域名配置');
}
function parseBody(data) {
  if (typeof data !== 'string') return data;
  try { return JSON.parse(data); } catch (_) { return null; }
}
function readResponse(res, token) {
  const status = res.statusCode;
  const body = parseBody(res.data);
  if (status >= 200 && status < 300) return body;
  if (status === 401 && token) getApp().expireSession(token);
  const err = new Error((body && typeof body.error === 'string' && body.error) || `请求失败（${status}）`);
  err.status = status;
  err.code = body && body.code;
  err.missing = body && Array.isArray(body.missing) ? body.missing : [];
  err.canOverride = Boolean(body && body.can_override === true);
  throw err;
}
async function request(path, { method = 'GET', data, auth = true, contentType = 'application/json' } = {}) {
  const token = tokenFor(auth);
  if (auth && !token) throw new Error('请先登录');
  const url = ORIGIN + apiPath(path);
  const res = await new Promise((resolve, reject) => wx.request({
    url, method, data, header: headers(token, { 'content-type': contentType, 'X-Client-Version': 'wechat/1.0.0' }),
    timeout: method === 'POST' && data instanceof ArrayBuffer ? 180000 : 20000,
    success: resolve, fail: e => reject(networkError(e))
  }));
  return readResponse(res, token);
}
async function upload(path, filePath, name, formData) {
  const token = tokenFor(true);
  if (!token) throw new Error('请先登录');
  const url = ORIGIN + apiPath(path);
  const res = await new Promise((resolve, reject) => wx.uploadFile({
    url, filePath, name, formData, header: headers(token), timeout: 180000,
    success: resolve, fail: e => reject(networkError(e))
  }));
  return readResponse(res, token);
}
async function downloadMedia(filename) {
  if (typeof filename !== 'string' || !filename || /[\\/\x00-\x1f]/.test(filename) || filename === '.' || filename === '..') throw new Error('无效附件名称');
  const token = tokenFor(true);
  if (!token) throw new Error('请先登录');
  const res = await new Promise((resolve, reject) => wx.downloadFile({
    url: ORIGIN + '/uploads/' + encodeURIComponent(filename), header: headers(token), timeout: 120000,
    success: resolve, fail: e => reject(networkError(e))
  }));
  readResponse(res, token);
  if (typeof res.tempFilePath !== 'string' || !res.tempFilePath) throw new Error('下载失败');
  return res.tempFilePath;
}
function utf8(text) {
  const bytes = [];
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | c >> 6, 0x80 | c & 63);
    else if (c < 0x10000) bytes.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    else bytes.push(0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
  }
  return Uint8Array.from(bytes);
}
function mediaMeta(file) {
  const types = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif', webp:'image/webp',
    bmp:'image/bmp', mp4:'video/mp4', mov:'video/quicktime', m4v:'video/x-m4v', webm:'video/webm', avi:'video/x-msvideo' };
  const ext = ((file.path.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || '').toLowerCase();
  if (types[ext] && types[ext].split('/')[0] === file.type) return [ext, types[ext]];
  throw new Error('多附件提交支持常用图片和视频格式，请重新选择或逐个添加');
}
function readBytes(fs, path) {
  return new Promise((resolve, reject) => fs.readFile({ filePath:path,
    success: r => resolve(new Uint8Array(r.data)), fail: () => reject(new Error('无法读取所选附件，请重新选择')) }));
}
async function createPoint(point, files = []) {
  if (files.length > 3) throw new Error('整改前附件最多 3 个');
  if (files.some(f => !f || typeof f.path !== 'string' || !f.path)) throw new Error('附件无效，请重新选择');
  if (!files.length) return request('/api/points', {method:'POST', data:point});
  if (files.length === 1) return upload('/api/points', files[0].path, 'before_media', {point:JSON.stringify(point)});
  if (files.some(f => !Number.isFinite(f.size) || f.size < 0) || files.reduce((n,f) => n + f.size, 0) > MULTI_LIMIT) {
    throw new Error('一次新建多附件总计不能超过 10 MiB；请先用一个附件新建，再在详情补传');
  }
  const boundary = '----GisWx' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  const parts = [utf8(`--${boundary}\r\nContent-Disposition: form-data; name="point"\r\n\r\n${JSON.stringify(point)}\r\n`)];
  const fs = wx.getFileSystemManager();
  let total = 0;
  for (const [index, file] of files.entries()) {
    const [ext, mime] = mediaMeta(file);
    const bytes = await readBytes(fs, file.path);
    total += bytes.byteLength;
    if (total > MULTI_LIMIT) throw new Error('多附件总计不能超过 10 MiB');
    parts.push(utf8(`--${boundary}\r\nContent-Disposition: form-data; name="before_media"; filename="evidence-${index}.${ext}"\r\nContent-Type: ${mime}\r\n\r\n`), bytes, utf8('\r\n'));
  }
  parts.push(utf8(`--${boundary}--\r\n`));
  const body = new Uint8Array(parts.reduce((n,p) => n + p.byteLength,0));
  let offset = 0;
  for (const part of parts) { body.set(part,offset); offset += part.byteLength; }
  return request('/api/points', {method:'POST', data:body.buffer, contentType:'multipart/form-data; boundary='+boundary});
}

module.exports = { ORIGIN, HTTP_DEVELOPMENT, request, upload, downloadMedia, createPoint };
