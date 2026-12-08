(() => {
  const project=document.querySelector('meta[name="workflow-project-id"]')?.content;
  const toolbar=document.querySelector('.storyboard-action-strip')||document.querySelector('#storyboard-generation');
  if(!project||!toolbar)return;
  const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  const open=el('button','流程设置');open.className='ghost-btn';toolbar.append(open);
  const dialog=el('dialog');dialog.setAttribute('aria-label','项目流程设置');
  dialog.style.cssText='width:min(560px,92vw);background:var(--panel,#f5f0e7);color:var(--text,#222);padding:24px;border:1px solid var(--line,#aaa);border-radius:12px';
  const mode=el('select');mode.setAttribute('aria-label','站位模式');
  for(const [value,text] of [['api','API 生成站位'],['package','导出站位生图包'],['none','不生成站位']]){const o=el('option',text);o.value=value;mode.append(o);}
  const qc=el('input'),seam=el('input');qc.type=seam.type='checkbox';
  const ql=el('label'),sl=el('label');ql.append(qc,document.createTextNode('显示分镜质检'));sl.append(seam,document.createTextNode('显示状态衔接'));
  const status=el('p'),save=el('button','保存'),close=el('button','关闭');status.setAttribute('role','status');save.className='primary-btn';close.className='ghost-btn';
  dialog.append(el('h2','项目流程设置'),el('p','设置用于后续任务；已提交任务保留提交时的流程。质检和状态衔接开关控制对应入口显示。'),mode,el('p'),ql,el('p'),sl,status,save,close);document.body.append(dialog);
  let revision=null,busy=false;
  const lock=value=>{busy=value;save.disabled=value||revision===null;mode.disabled=qc.disabled=seam.disabled=value;};
  const request=async body=>{const response=await fetch('/api/creation/workflows/flow',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({project_id:project,...body})});let data;try{data=await response.json();}catch{throw new Error('服务响应异常，请重新打开核对');}if(!response.ok||!data.ok)throw new Error(data.error||data.detail||'流程设置失败');return data;};
  const display=data=>{revision=data.revision;mode.value=data.flow.station_mode;qc.checked=data.flow.show_qc;seam.checked=data.flow.show_state_lock;};
  open.onclick=async()=>{if(busy)return;revision=null;lock(true);status.textContent='正在读取…';dialog.showModal();try{display(await request({}));status.textContent='';}catch(error){status.textContent=error.message;}finally{lock(false);}};
  save.onclick=async()=>{if(busy||revision===null)return;lock(true);try{display(await request({expected_revision:revision,values:{station_mode:mode.value,sb_show_qc:qc.checked,sb_show_state_lock:seam.checked}}));status.textContent='已保存，重新打开站位规划与质检后生效。';}catch(error){status.textContent=error.message;}finally{lock(false);}};
  close.onclick=()=>{if(!busy)dialog.close();};dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
})();
