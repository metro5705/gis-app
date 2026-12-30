const {test} = require('node:test');
const assert = require('node:assert/strict');
function session(routes, stored = {}, envVersion = 'release') {
  let app;
  const calls=[], launches=[], values=new Map(Object.entries(stored));
  global.App = x => { app=x; };
  global.getApp = () => app;
  global.getCurrentPages = () => [{route:'pages/home/index'}];
  global.wx = {
    getAccountInfoSync: () => ({miniProgram:{envVersion}}),
    getStorageSync:k=>values.get(k), setStorageSync:(k,v)=>values.set(k,v), removeStorageSync:k=>values.delete(k),
    reLaunch:x=>launches.push(x.url),
    request(o) {
      const path=new URL(o.url).pathname;
      calls.push({path,method:o.method, auth:o.header.Authorization});
      assert.ok(routes[path],`Unexpected request: ${path}`);
      o.success(routes[path]);
    }
  };
  delete require.cache[require.resolve('../miniprogram/app')];
  delete require.cache[require.resolve('../miniprogram/lib/api')];
  require('../miniprogram/app');
  app.onLaunch();
  return {app,calls,launches,values};
}
const ok=data=>({statusCode:200,data});

test('restores a signed-in user with live permissions; picks allowed view mode', async () => {
  const permissions={construction:{read:false},acceptance:{read:true}};
  const region={root:{name:'永州市'},regions:[]};
  const {app,calls}=session({
    '/api/auth/me':ok({user:{id:'u1',permissions}}),
    '/api/mobile/config':ok({api_version:1}),
    '/api/regions':ok(region)
  },{'gis.session.v1':'existing'});
  assert.equal((await app.restore()).id,'u1');
  assert.equal(app.requireSession(),true);
  assert.deepEqual(app.globalData.capabilities,permissions);
  assert.deepEqual(app.globalData.regionConfig,region);
  assert.equal(app.globalData.mode,'acceptance');
  assert.equal(calls.find(x=>x.path==='/api/mobile/config').auth,undefined);
});

test('force-change account is sent only to password page and cannot open business pages', async () => {
  const {app,calls,values,launches}=session({
    '/api/auth/login':ok({token:'fresh'}),
    '/api/auth/me':ok({user:{id:'u1',must_change_password:true}})
  });
  app.proceed(await app.signIn('tester','fixture-only'));
  assert.equal(values.get('gis.session.v1'),'fresh');
  assert.deepEqual(calls.map(x=>x.path),['/api/auth/login','/api/auth/me']);
  assert.equal(app.requireSession(),false);
  assert.ok(launches.every(x=>x==='/pages/password/index?forced=1'));
});

test('development does not restore or remove a saved HTTPS session', () => {
  const {app,calls,values}=session({}, {'gis.session.v1':'https-session'}, 'develop');
  assert.equal(app.globalData.token,null);
  app.signOut();
  assert.equal(values.get('gis.session.v1'),'https-session');
  assert.deepEqual(calls,[]);
});

test('a late 401 does not clear a different session and logout clears local data only', () => {
  const {app,calls,values,launches}=session({}, {'gis.session.v1':'new','gis.viewMode.v1':'acceptance'});
  app.expireSession('old');
  assert.equal(app.globalData.token,'new');
  app.signOut();
  assert.equal(app.globalData.token,null);
  assert.equal(values.size,0);
  assert.deepEqual(launches,['/pages/login/index']);
  assert.deepEqual(calls,[]);
});
