const { request }=require('../../lib/api');
Page({
  data:{old:'',next:'',repeat:'',forced:false,saving:false,saved:false,error:''},
  onLoad(){
    const app=getApp(), state=app.globalData;
    if(!state.user||!state.token){app.goLogin();return;}
    this.setData({forced:state.user.must_change_password===true});
  },
  edit(e){const key=e.currentTarget.dataset.key;if(['old','next','repeat'].includes(key))this.setData({[key]:e.detail.value});},
  async submit(){
    if(this.data.saving||this.data.saved)return;
    const {old,next,repeat,forced}=this.data;
    if(!old||!next||next!==repeat){this.setData({error:'请填写当前密码，并确认两次新密码一致'});return;}
    this.setData({saving:true,error:''});
    try{
      await request('/api/auth/password',{method:'PUT',data:{old_password:old,new_password:next}});
      this.setData({old:'',next:'',repeat:'',saved:true});
      const app=getApp();
      if(forced){try{app.proceed(await app.restore());}catch(_){app.signOut();}}
      else{wx.showToast({title:'密码已修改'});wx.navigateBack();}
    }catch(e){this.setData({error:e.message});}
    finally{this.setData({saving:false});}
  },
  exit(){getApp().signOut();}
});
