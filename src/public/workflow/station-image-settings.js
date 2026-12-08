(() => {
  const project = document.querySelector('meta[name="workflow-project-id"]')?.content;
  if (!project) return;
  const el = (tag, text) => { const n=document.createElement(tag); if(text)n.textContent=text; return n; };
  const dialog=el('dialog');dialog.setAttribute('aria-label','站位生图设置');
  dialog.style.cssText='box-sizing:border-box;width:min(820px,92vw);max-height:88vh;overflow:auto;background:var(--panel,#f5f0e7);color:var(--text,#222);padding:24px;border:1px solid var(--line,#aaa);border-radius:12px';
  const title=el('h2','站位生图设置'),body=el('textarea'),use=el('input'),label=el('label'),refs=el('ol'),status=el('p');
  body.rows=8;body.style.cssText='box-sizing:border-box;width:100%';body.setAttribute('aria-label','站位画面描述');use.type='checkbox';label.append(use,document.createTextNode('使用基准站位图'));
  const preview=el('pre');preview.style.cssText='white-space:pre-wrap;max-height:240px;overflow:auto';
  const save=el('button','保存'),reset=el('button','恢复原始描述'),close=el('button','关闭');
  save.className='primary-btn';reset.className=close.className='ghost-btn';status.setAttribute('role','status');
  const refHeading=el('div'),upload=el('button','上传参考图'),capacity=el('p'),fileInput=el('input'),retry=el('button','重试添加参考图'),reload=el('button','重新读取参考图');
  refHeading.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap';
  upload.className=retry.className=reload.className='ghost-btn';
  for(const button of [upload,retry,reload]){button.type='button';button.style.minHeight='44px';}
  fileInput.type='file';fileInput.accept='image/png,image/jpeg,image/webp';fileInput.hidden=true;fileInput.setAttribute('aria-label','上传本站位参考图');
  retry.hidden=reload.hidden=true;refHeading.append(el('h3','实际参考图顺序'),upload);
  dialog.append(title,el('p','编辑画面描述后保存。参考图顺序与最终发送的文件编号保持一致。'),body,label,refHeading,capacity,refs,fileInput,retry,reload,el('h3','已保存的最终提示词'),preview,status,save,reset,close);document.body.append(dialog);
  let id=null,busy=false,ready=false;
  let fileTarget='',referenceState=null;
  const controller=()=>window.workflowStationReferenceUploads;
  const paint=()=>{
    referenceState=id&&controller()?.state(id);
    const working=busy||referenceState?.busy,unconfirmed=referenceState?.needsReload,full=referenceState?.count>=referenceState?.limit;
    // 画面描述保存与参考图读取/上传互相独立：参考图未确认时也要允许编辑并保存描述
    save.disabled=reset.disabled=body.disabled=use.disabled=!!busy||!ready;
    close.disabled=!!working;
    upload.disabled=!!working||!ready||!referenceState?.editable||!!unconfirmed||!!referenceState?.uploaded||full;
    upload.textContent=referenceState?.busy?'正在处理参考图…':'上传参考图';
    capacity.hidden=!full;capacity.textContent=full?'最多 '+referenceState.limit+' 张参考图（含待生成前张），请先在“管理参考图”移除后再上传。':'';
    upload.title=capacity.textContent||'只添加到本站位参考图，不替换站位图片。';
    retry.hidden=!referenceState?.uploaded;retry.disabled=!!working||!referenceState?.retryReady||!referenceState?.editable;
    reload.hidden=!referenceState?.error&&!unconfirmed;reload.disabled=!!working;
    refs.setAttribute('aria-busy',String(!!working));
  };
  const lock=value=>{busy=value;paint();};
  const request=async (method,payload)=>{
    const url='/api/extracted-assets/'+encodeURIComponent(id)+'?projectId='+encodeURIComponent(project)+'&station_manifest=1';
    const response=await fetch(url,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})});
    let data;try{data=await response.json();}catch{throw new Error('服务返回异常，请关闭后重新核对');}
    if(!response.ok||data.ok===false)throw new Error(data.error||data.detail||'设置读取失败');return data;
  };
  const show=data=>{
    const m=data.station_manifest;
    ready=!!m;refs.replaceChildren();
    if(!m){body.value='';preview.textContent='';status.textContent='请先重新拆镜并标注站位，系统不会回退到旧版匹配。';return;}
    title.textContent=data.name+' · 生图设置';body.value=m.body||'';use.checked=!m.base_off;
    for(const ref of m.refs||[])refs.append(el('li',ref.label||ref.name));
    preview.textContent=m.prompt||'';
    status.textContent=m.blocked?'待补齐素材：'+[...(m.missing||[]),...(m.unknown||[])].join('、'):'设置已读取；保存不会触发生图或扣费。';
  };
  const load=async()=>{
    const data=await request('GET');
    show(data);
  };
  document.addEventListener('click',async event=>{
    const button=event.target.closest('.ag-station-settings');if(!button||busy||dialog.open)return;
    id=button.dataset.id;ready=false;lock(true);status.textContent='正在读取…';dialog.showModal();
    try{
      await load();
      if(controller()){
        referenceState=await controller().read(id);
        if(referenceState.manifest&&referenceState.asset)show({...referenceState.asset,station_manifest:referenceState.manifest});
        if(referenceState.error)status.textContent=referenceState.error;
        else if(!referenceState.editable)status.textContent='本站位正在生成或提交状态未确认，请先核对原任务，再上传参考图。';
      }
    }catch(error){status.textContent=error.message;}finally{lock(false);}
  });
  const update=async resetPrompt=>{
    if(busy||!ready)return;lock(true);status.textContent='正在保存…';
    try{await request('PATCH',resetPrompt?{reset_prompt:true}:{api_prompt:body.value,use_base:use.checked});await load();status.textContent+=' 保存完成。';}
    catch(error){status.textContent=error.message+'；请重新打开核对保存结果。';}
    finally{lock(false);}
  };
  const refreshUpload=async()=>{
    if(!id||busy||!controller())return;const target=id;lock(true);status.textContent='正在重新读取参考图…';
    try{const state=await controller().read(target);
      if(id!==target)return;
      if(state.asset&&state.manifest)show({...state.asset,station_manifest:state.manifest});
      status.textContent=state.error||state.message||'参考图已重新读取。';
    }catch(error){status.textContent=error.message;}finally{lock(false);}
  };
  const attach=async(file)=>{
    if(!id||busy||!controller())return;const target=id;
    const old=controller().state(target).manifest,draft={body:body.value,use:use.checked},unsaved=old&&(draft.body!==(old.body||'')||draft.use!==!old.base_off);
    lock(true);status.textContent=file?'正在上传参考图…':'正在重试添加已上传的参考图…';
    try{
      if(file)await controller().upload(target,file);else await controller().retry(target);
      if(id!==target)return;
      const state=controller().state(target);
      if(state.asset&&state.manifest)show({...state.asset,station_manifest:state.manifest});
      if(unsaved){body.value=draft.body;use.checked=draft.use;}
      status.textContent=state.error||state.message||'参考图已更新；原站位图片保留，确认后可重新生成。';
    }catch(error){status.textContent=error.message;}finally{lock(false);}
  };
  upload.onclick=()=>{paint();if(upload.disabled)return;fileTarget=id;fileInput.value='';fileInput.click();};
  fileInput.oncancel=()=>{fileTarget='';fileInput.value='';};
  fileInput.onchange=()=>{
    const file=fileInput.files?.[0],target=fileTarget;fileTarget='';fileInput.value='';
    if(!file||!target||target!==id||!dialog.open)return;
    paint();if(upload.disabled){status.textContent='本站位状态已变化，请重新读取核对后上传。';return;}
    attach(file);
  };
  retry.onclick=()=>attach();reload.onclick=refreshUpload;
  window.addEventListener('workflow-station-references',event=>{
    if(!dialog.open||event.detail?.id!==id)return;paint();
    const state=controller()?.state(id);if(state?.message||state?.error)status.textContent=state.error||state.message;
  });
  save.onclick=()=>update(false);reset.onclick=()=>update(true);close.onclick=()=>{if(!busy&&!referenceState?.busy)dialog.close();};
  dialog.addEventListener('cancel',event=>{if(busy||referenceState?.busy)event.preventDefault();});
})();
