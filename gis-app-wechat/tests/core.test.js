const { test } = require('node:test');
const assert = require('node:assert/strict');

let app;
const lib = (key) => require('../miniprogram/lib/' + key);
function setup(fake) {
  app = { globalData: { token: 'session', capabilities: {
    construction: { read: true, create: { enabled: true, fields: ['name','lng','lat'] }, upload_media: ['before'] },
    acceptance: { read: false, create: { enabled: true, fields: ['name'] } }
  } }, expireSession(token) { this.expired = token; } };
  global.getApp = () => app;
  global.wx = fake;
}

test('request attaches bearer only to the configured GIS origin', async () => {
  const calls = [];
  setup({request(o) { calls.push(o); o.success({statusCode:200, data:{ok:true}}); }});
  const {request} = lib('api');
  assert.deepEqual(await request('/api/points?view_mode=construction'),{ok:true});
  assert.equal(calls[0].url,'https://dt.636096.xyz/api/points?view_mode=construction');
  assert.equal(calls[0].header.Authorization,'Bearer session');
  await assert.rejects(request('//evil.example/api/points'));
  await assert.rejects(request('/api/../private'));
  assert.equal(calls.length,1);
});

test('development uses the direct HTTP origin for requests and both media directions', async () => {
  const calls = [];
  setup({
    getAccountInfoSync: () => ({miniProgram:{envVersion:'develop'}}),
    request(o) { calls.push(o.url); o.success({statusCode:200,data:{status:'ok'}}); },
    uploadFile(o) { calls.push(o.url); o.success({statusCode:201,data:'{}'}); },
    downloadFile(o) { calls.push(o.url); o.success({statusCode:200,tempFilePath:'wxfile://one.jpg'}); }
  });
  delete require.cache[require.resolve('../miniprogram/lib/api')];
  try {
    const {request,upload,downloadMedia} = lib('api');
    await request('/api/health',{auth:false});
    await upload('/api/points/p1/images','wxfile://one.jpg','image',{});
    await downloadMedia('one.jpg');
    assert.deepEqual(calls,[
      'http://43.196.109.41:3000/api/health',
      'http://43.196.109.41:3000/api/points/p1/images',
      'http://43.196.109.41:3000/uploads/one.jpg'
    ]);
  } finally { delete require.cache[require.resolve('../miniprogram/lib/api')]; }
});

test('trial and release stay on HTTPS', () => {
  for (const envVersion of ['trial','release']) {
    setup({getAccountInfoSync: () => ({miniProgram:{envVersion}})});
    delete require.cache[require.resolve('../miniprogram/lib/api')];
    assert.equal(lib('api').ORIGIN,'https://dt.636096.xyz');
  }
  delete require.cache[require.resolve('../miniprogram/lib/api')];
});

test('only authenticated 401 expires the exact session; 422 preserves structured error', async () => {
  setup({request(o) { o.success({statusCode:401,data:{error:'未登录'}}); }});
  const {request} = lib('api');
  await assert.rejects(request('/api/auth/login',{method:'POST',auth:false}),{status:401});
  assert.equal(app.expired,undefined);
  await assert.rejects(request('/api/auth/me'),{status:401});
  assert.equal(app.expired,'session');
  wx.request = (o) => o.success({statusCode:422,data:{code:'POINT_REQUIREMENTS_UNMET',error:'缺材料',missing:['before_media'],can_override:true}});
  await assert.rejects(request('/api/points',{method:'POST',data:{}}),{status:422,code:'POINT_REQUIREMENTS_UNMET',missing:['before_media'],canOverride:true});
});

test('single evidence attachment is uploaded with point JSON and no intermediate create', async () => {
  const calls=[];
  setup({uploadFile(o) { calls.push(o); o.success({statusCode:201,data:'{"_id":"p1"}'}); }});
  const point={name:'现场',view_mode:'construction'};
  assert.equal((await lib('api').createPoint(point,[{path:'wxfile://one.jpg',type:'image'}]))._id,'p1');
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,'before_media');
  assert.deepEqual(JSON.parse(calls[0].formData.point),point);
});

test('multi-attachment multipart preserves file bytes, repeated form keys and Unicode point name', async () => {
  const calls=[];
  setup({getFileSystemManager() { return { readFile(o) { o.success({data:Uint8Array.of(0,128,255).buffer}); } }; },request(o) { calls.push(o); o.success({statusCode:201,data:{_id:'p2'}}); }});
  const point={name:'现场',view_mode:'construction'};
  await lib('api').createPoint(point,[{path:'a.jpg',type:'image',size:3},{path:'b.mp4',type:'video',size:3}]);
  assert.equal(calls.length,1);
  assert.match(calls[0].header['content-type'],/multipart\/form-data; boundary=/);
  const bytes=Buffer.from(calls[0].data);
  const text=bytes.toString('utf8');
  assert.equal((text.match(/name="before_media"/g)||[]).length,2);
  assert.ok(text.includes(JSON.stringify(point)));
  assert.ok(bytes.includes(Buffer.from([0,128,255])));
});

test('permission helpers fail closed and distinguish fields by mode and action', () => {
  setup({});
  const p=lib('permissions');
  assert.equal(p.canUseMode('construction'),true);
  assert.equal(p.can('construction','create'),true);
  assert.equal(p.can('construction','update'),false);
  assert.deepEqual(p.writableFields('construction','create'),['name','lng','lat']);
  assert.equal(p.canMedia('construction','before','upload'),true);
  assert.equal(p.canMedia('construction','after','upload'),false);
  assert.equal(p.can('acceptance','create'),false);
});
