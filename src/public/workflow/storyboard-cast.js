(() => {
  const project = document.querySelector('meta[name="workflow-project-id"]')?.content;
  const toolbar = document.querySelector('.storyboard-action-strip') || document.querySelector('#storyboard-generation');
  if (!project || !toolbar) return;
  const element = (tag, text, cls) => {const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
  const open=element('button','人物核对','ghost-btn');toolbar.append(open);
  const dialog=element('dialog');dialog.setAttribute('aria-label','人物核对');
  dialog.style.cssText='width:min(980px,94vw);max-height:88vh;background:var(--panel,#f5f0e7);color:var(--text,#222);padding:24px;border:1px solid var(--line,#aaa);border-radius:12px';
  const title=element('h2','人物核对'), episode=element('input');episode.type='number';episode.min='1';episode.value='1';episode.setAttribute('aria-label','核对集数');
  const check=element('button','检查本集','ghost-btn'),close=element('button','关闭','ghost-btn');close.onclick=()=>dialog.close();
  const notice=element('p');notice.setAttribute('role','status');
  const rows=element('div'), summary=element('p'), apply=element('button','保存人物关联','primary-btn');
  const skipText=element('input');skipText.placeholder='输入“跳过”确认';skipText.setAttribute('aria-label','跳过本次核对确认');
  const skip=element('button','跳过本次','ghost-btn');skip.disabled=true;
  const controls=element('div');controls.style.cssText='display:flex;gap:12px;flex-wrap:wrap';controls.append(episode,check,close);
  dialog.append(title,controls,notice,rows,summary,apply,skipText,skip);document.body.append(dialog);
  let report=null, revision=null, checkedEpisode=null, busy=false, onResolved=null, mode='pre', returnDetails=false;
  dialog.addEventListener('close',()=>{if(onResolved){onResolved(false);onResolved=null;}});
  window.workflowResolveCast = (ep, options={}) => {
    if(busy||onResolved)return Promise.resolve(false);
    episode.value=String(ep);
    returnDetails=options.returnDetails===true;
    const completion=new Promise(resolve=>{onResolved=resolve;});
    if(!dialog.open)dialog.showModal();
    runCheck();return completion;
  };
  const lock=value=>{busy=value;[check,apply,skipText].forEach(e=>e.disabled=value);episode.disabled=value||Boolean(onResolved);skip.disabled=value||skipText.value.trim()!=='跳过'||!report;apply.disabled=value||!report;rows.querySelectorAll('select').forEach(e=>e.disabled=value);
    const actionable=Boolean(report?.issues?.length);
    [apply,skipText,skip,summary].forEach(e=>e.hidden=!actionable);
    if(!report){rows.replaceChildren();summary.textContent='';}
  };
  skipText.oninput=()=>lock(busy);
  const request=async body=>{
    const r=await fetch('/api/creation/workflows/storyboard-cast',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({project_id:project,...body})});
    let d;try{d=await r.json();}catch{throw new Error('服务响应异常，请重新检查本集后再操作');}
    if(!r.ok||!d.ok)throw new Error(d.error||d.detail||'人物核对失败');return d;
  };
  const selections=()=>[...rows.querySelectorAll('select')];
  const count=()=>{const chosen=selections().map(e=>e.value).filter(Boolean);summary.textContent=`补入本集 ${new Set(chosen).size} 人；忽略 ${selections().length-chosen.length} 项`+(chosen.length!==new Set(chosen).size?'，多个称呼将合并到同一人物。':'');};
  const render=()=>{
    rows.replaceChildren();
    const status={missing_in_episode:'资产表有此人，未标本集',unmatched:'资产表没有这个名字',written_wrong:'本集人物的台词被写错'};
    (report.issues||[]).forEach((issue,index)=>{
      const row=element('fieldset');row.style.cssText='margin:14px 0;padding:14px;border:1px solid var(--line,#aaa)';row.append(element('legend',issue.script_name));
      row.append(element('p',`${status[issue.status]||issue.status} · ${issue.count} 句台词 · ${(issue.scenes||[]).join('、')}`),element('p',issue.note||''));
      const written=Object.entries(issue.written_as||{}).map(([name,n])=>`${name} × ${n}`).join('、');
      if(written)row.append(element('p','分镜里写成：'+written));
      const select=element('select');select.dataset.index=index;select.setAttribute('aria-label',`${issue.script_name} 对应人物`);
      const empty=element('option','忽略此人（不需要出画）');empty.value='';select.append(empty);
      (report.candidates||[]).forEach(c=>{const option=element('option',`${c.name}${c.in_episode?'（本集已有）':''}${c.variant?'（变体）':''}`);option.value=c.id;select.append(option);});
      select.value=issue.guess_id||'';select.onchange=count;row.append(select);rows.append(row);
    });
    notice.textContent=report.has_script?`核对 ${report.speakers} 位说话人，发现 ${report.issues.length} 项待处理。`:'本集没有可核对的剧本。';count();
  };
  const runCheck=async()=>{
    lock(true);report=null;notice.textContent='正在核对…';rows.replaceChildren();
    try{const ep=Number(episode.value);if(!Number.isInteger(ep)||ep<1)throw new Error('请输入有效集数');const d=await request({episode:ep});report=d.cast_check;revision=d.revision;checkedEpisode=ep;mode=d.mode||'pre';skipText.value='';render();if(mode==='post'&&report.issues.length){apply.textContent='保存关联并复核现有镜头';notice.textContent+=' 关联保存后会复核已有镜头；通过后可继续站位。';}else apply.textContent='保存人物关联';
      if(d.unresolved_references?.length)notice.textContent+=' 现有镜头人物引用需逐镜修正：'+d.unresolved_references.join('、')+'。';
      if(onResolved&&!report.issues.length&&!d.unresolved_references?.length){const resolve=onResolved;onResolved=null;dialog.close();resolve(true);}}
    catch(e){notice.textContent=e.message;}finally{lock(false);}
  };
  check.onclick=runCheck;episode.oninput=()=>{report=null;rows.replaceChildren();summary.textContent='';notice.textContent='请检查所选集数';lock(false);};
  const save=async action=>{
    if(busy||!report)return;
    const fixes=[],ignore=[];selections().forEach(s=>{const it=report.issues[Number(s.dataset.index)];if(s.value)fixes.push({asset_id:s.value,scenes:it.scenes,alias:it.script_name});else ignore.push(it.script_name);});
    lock(true);
    try{const saved=await request({episode:checkedEpisode,action,fixes,ignore,expected_revision:revision});
      if(saved.resumed_batch_id){report=null;notice.textContent='人物核对已处理，原批次已从未完成步骤继续；已有镜头保留。';if(onResolved){const resolve=onResolved;onResolved=null;dialog.close();resolve(returnDetails?{resumed_batch_id:saved.resumed_batch_id}:false);}return;}
      if(action==='skip'){report=null;notice.textContent='已跳过本集人物核对，现有镜头已保留';}else if(saved.next_action==='resplit'){report=null;notice.textContent='人物关联已保存，现有镜头仍有台词归属或人物引用问题。请先逐镜修正后复核，或重新拆本集；本次未重生成镜头。'+(saved.unresolved_references?.length?' 待核对引用：'+saved.unresolved_references.join('、'):'');}else {await runCheck();if(mode==='post'&&!report?.issues?.length)notice.textContent='人物关联已保存，已有镜头核对通过。可继续规划站位。';}
      if(onResolved&&(action==='skip'||(saved.next_action==='continue'&&report&&report.issues.length===0))){const resolve=onResolved;onResolved=null;dialog.close();resolve(true);}
    }
    catch(e){report=null;notice.textContent=e.message+'；请重新检查后再保存。';}finally{lock(false);}
  };
  apply.onclick=()=>save('apply');skip.onclick=()=>{if(skipText.value.trim()==='跳过')save('skip');};
  open.onclick=()=>{dialog.showModal();if(!busy)runCheck();};
})();
