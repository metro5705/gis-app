const api = require('./lib/api');
const TOKEN_KEY = api.HTTP_DEVELOPMENT ? 'gis.session.dev-http.v1' : 'gis.session.v1';
const MODE_KEY = 'gis.viewMode.v1';
const LOGIN = '/pages/login/index';
const CHANGE = '/pages/password/index?forced=1';
function defaultState() {
  return { token:null, user:null, capabilities:null, bootstrap:null, regionConfig:null, regions:null, mode:'construction', focusPoint:null };
}

App({
  globalData: defaultState(),
  onLaunch() {
    const saved = wx.getStorageSync(TOKEN_KEY);
    if (typeof saved === 'string' && saved) this.globalData.token = saved;
  },
  goLogin() { wx.reLaunch({url:LOGIN}); },
  requireSession() {
    const state = this.globalData;
    if (!state.token || !state.user) { this.goLogin(); return false; }
    if (state.user.must_change_password) { wx.reLaunch({url:CHANGE}); return false; }
    return true;
  },
  clearSession() {
    Object.assign(this.globalData,defaultState());
    wx.removeStorageSync(TOKEN_KEY);
    wx.removeStorageSync(MODE_KEY);
  },
  expireSession(token) {
    if (this.globalData.token !== token) return;
    this.clearSession();
    const pages = getCurrentPages();
    if (pages.length && pages[pages.length - 1].route !== 'pages/login/index') this.goLogin();
  },
  async restore() {
    const token = this.globalData.token;
    if (!token) return null;
    const me = await api.request('/api/auth/me');
    if (this.globalData.token !== token) return null;
    const user = me && me.user;
    if (!user || !user.id) throw new Error('无法读取账号信息');
    if (user.must_change_password) {
      this.globalData.user = user;
      this.globalData.capabilities = null;
      return user;
    }
    const [bootstrap, regionConfig] = await Promise.all([
      api.request('/api/mobile/config',{ auth:false }),
      api.request('/api/regions').catch(e => { if (e.status === 401) throw e; return null; })
    ]);
    if (this.globalData.token !== token) return null;
    if (!bootstrap || bootstrap.api_version !== 1) throw new Error('服务器 API 版本不受支持');
    const permissions = user.permissions || user.capabilities || {};
    const saved = wx.getStorageSync(MODE_KEY);
    const mode = saved === 'acceptance' && permissions.acceptance && permissions.acceptance.read ? 'acceptance' :
      (permissions.construction && permissions.construction.read || !permissions.acceptance || !permissions.acceptance.read ? 'construction' : 'acceptance');
    Object.assign(this.globalData,{ user, capabilities:permissions, bootstrap, regionConfig, regions:regionConfig, mode });
    return user;
  },
  async signIn(username,password) {
    const response = await api.request('/api/auth/login',{auth:false,method:'POST',data:{username,password}});
    if (!response || typeof response.token !== 'string' || !response.token) throw new Error('服务器未返回登录凭据');
    this.globalData.token = response.token;
    try {
      const user = await this.restore();
      if (user) wx.setStorageSync(TOKEN_KEY,response.token);
      return user;
    } catch (e) {
      if (this.globalData.token === response.token) this.clearSession();
      throw e;
    }
  },
  proceed(user) {
    if (!user) return;
    wx.reLaunch({url:user.must_change_password ? CHANGE : '/pages/home/index'});
  },
  signOut() { this.clearSession(); this.goLogin(); }
});
