const { ORIGIN,request }=require('../../lib/api');
Page({
  data:{user:null,server:ORIGIN,checking:false,status:'尚未测试',failed:false},
  onShow(){const app=getApp();if(app.requireSession())this.setData({user:app.globalData.user});},
  async check(){
    if(this.data.checking)return;
    this.setData({checking:true,failed:false,status:'正在测试…'});
    try{
      const health=await request('/api/health',{auth:false});
      if(!health||health.status!=='ok'||health.api_version!==1)throw new Error('服务状态或版本不受支持');
      this.setData({status:'连接正常 · API v'+health.api_version});
    }catch(e){this.setData({failed:true,status:e.message});}
    finally{this.setData({checking:false});}
  },
  password(){wx.navigateTo({url:'/pages/password/index'});},
  signOut(){wx.showModal({title:'退出登录',content:'只退出当前小程序，不影响其他设备。',confirmText:'退出',confirmColor:'#bc231f',success:r=>{if(r.confirm)getApp().signOut();}});}
});
