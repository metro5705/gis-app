// 微信前台定位是整个小程序共用的，串行交接可防止旧页面的 stop 停掉新页面的流。
let desired = null;
let nativeSession = null;

function supported() {
  return typeof wx !== 'undefined' && ['startLocationUpdate', 'stopLocationUpdate',
    'onLocationChange', 'offLocationChange'].every(name => typeof wx[name] === 'function');
}

function startIfReady() {
  if (!desired || nativeSession) return;
  const session = desired;
  const native = { session, release: null };
  nativeSession = native;
  let listening = false;
  let listeningForErrors = false;
  const receive = fix => { if (desired === session) session.onFix(fix); };
  const receiveError = error => { if (desired === session) session.onError(error); };

  function finish() {
    if (nativeSession !== native) return;
    nativeSession = null;
    startIfReady();
  }

  function release() {
    native.release = null;
    // 必须传同一个监听函数，不能移除其它页面可能注册的监听。
    // https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.offLocationChange.html
    try { if (listening) wx.offLocationChange(receive); } catch (_) { /* 仍需关闭原生流 */ }
    try { if (listeningForErrors) wx.offLocationChangeError(receiveError); } catch (_) { /* 同上 */ }
    try { wx.stopLocationUpdate({ complete: finish }); } catch (_) { finish(); }
  }

  function fail(error) {
    if (nativeSession !== native) return;
    if (desired === session) {
      desired = null;
      session.onError(error);
    }
    finish();
  }

  try {
    // 由微信处理首次隐私同意及 scope.userLocation；停止后不再申请或注册监听。
    // https://developers.weixin.qq.com/miniprogram/dev/framework/user-privacy/PrivacyAuthorize.html
    wx.startLocationUpdate({
      type: 'gcj02',
      success: () => {
        native.release = release;
        if (desired !== session) {
          // 原生启动不可取消；迟到的成功要收尾，但不能再注册隐私接口。
          release();
          return;
        }
        try {
          listening = true;
          wx.onLocationChange(receive);
          if (desired === session && typeof wx.onLocationChangeError === 'function'
            && typeof wx.offLocationChangeError === 'function') {
            listeningForErrors = true;
            wx.onLocationChangeError(receiveError);
          }
        } catch (error) {
          receiveError(error);
        }
      },
      fail
    });
  } catch (error) {
    fail(error);
  }
}

function setDesired(session) {
  desired = session;
  if (nativeSession && nativeSession.session !== session && nativeSession.release) {
    nativeSession.release();
  }
  startIfReady();
}

function stop(session) {
  if (desired === session) setDesired(null);
}

module.exports = { supported, start: setDesired, stop };
