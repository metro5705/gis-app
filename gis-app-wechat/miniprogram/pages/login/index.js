const { ORIGIN,HTTP_DEVELOPMENT,request } = require('../../lib/api');
Page({
  data:{username:'',password:'',agreed:false,busy:false,checking:false,ready:false,error:'',server:ORIGIN,httpDevelopment:HTTP_DEVELOPMENT},
  onLoad() { this.connect(); },
  async connect() {
    if (this.data.checking || this.data.busy) return;
    this.setData({checking:true,ready:false,error:''});
    try {
      const health = await request('/api/health',{auth:false});
      if (!health || health.status !== 'ok' || health.api_version !== 1) throw new Error('服务器未就绪或版本不受支持');
      this.setData({ready:true});
      const app=getApp();
      app.proceed(await app.restore());
    } catch (e) { if (e.status !== 401) this.setData({error:e.message}); }
    finally { this.setData({checking:false}); }
  },
  edit(event) {
    const key=event.currentTarget.dataset.key;
    if (key==='username'||key==='password') this.setData({[key]:event.detail.value});
  },
  consent(e) { this.setData({agreed:e.detail.value.includes('yes')}); },
  privacy() {
    wx.showModal({title:'隐私说明',content:'账号用于身份验证；选择定位时读取当前位置，选择附件时仅上传你选取的内容，用于隐患记录。数据提交到现有 GIS 服务器。',showCancel:false});
  },
  async submit() {
    const {username,password,agreed,busy,checking,ready}=this.data;
    if (busy||checking) return;
    if (!ready||!username.trim()||!password||!agreed) { this.setData({error:'请先确认服务器在线，填写账号密码并同意隐私说明'}); return; }
    this.setData({busy:true,error:''});
    try {
      const app=getApp();
      const user=await app.signIn(username.trim(),password);
      this.setData({password:''});
      app.proceed(user);
    } catch(e) { this.setData({error:e.message,password:''}); }
    finally { this.setData({busy:false}); }
  }
});
