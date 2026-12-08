(() => {
  const project = document.querySelector('meta[name="workflow-project-id"]')?.content;
  const toolbar = document.querySelector('.storyboard-action-strip') || document.querySelector('#storyboard-generation');
  if (!project || !toolbar) return;
  const el = (tag, text) => { const node=document.createElement(tag); if(text)node.textContent=text; return node; };
  const open=el('button','节奏设置');open.className='ghost-btn';toolbar.append(open);
  const dialog=el('dialog');dialog.setAttribute('aria-label','本项目节奏设置');
  dialog.style.cssText='width:min(760px,94vw);max-height:88vh;background:var(--panel,#f5f0e7);color:var(--text,#222);padding:24px;border:1px solid var(--line,#aaa);border-radius:12px';
  const select=el('select');select.setAttribute('aria-label','节奏档位');
  const name=el('input');name.placeholder='自定义节奏名称';name.setAttribute('aria-label','自定义节奏名称');
  const fields=el('div'),status=el('p');status.setAttribute('role','status');
  const save=el('button','保存节奏'),close=el('button','关闭');save.className='primary-btn';close.className='ghost-btn';
  dialog.append(el('h2','本项目节奏'),el('p','用于后续分镜生成和质检；已经提交的任务继续使用提交时的设置。'),select,name,fields,status,save,close);document.body.append(dialog);
  let state=null,busy=false;
  const lock=value=>{busy=value;save.disabled=value||!state;select.disabled=value||!state;name.disabled=value;fields.querySelectorAll('input').forEach(n=>n.disabled=value||select.value!=='custom');};
  const request=async body=>{
    const response=await fetch('/api/creation/workflows/rhythm',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({project_id:project,...body})});
    let data;try{data=await response.json();}catch{throw new Error('服务响应异常，请关闭后重新核对设置');}
    if(!response.ok||!data.ok)throw new Error(data.error||data.detail||'节奏设置失败');return data;
  };
  const values=()=>Object.fromEntries([...fields.querySelectorAll('input')].map(n=>[n.dataset.key,Number(n.value)]));
  const renderValues=record=>{
    fields.replaceChildren();
    state.spec.forEach(group=>{
      const box=el('fieldset');box.style.cssText='margin:14px 0;padding:12px;border:1px solid var(--line,#aaa)';box.append(el('legend',group.group),el('p',group.note));
      group.rows.forEach(row=>{
        const line=el('div');line.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0';line.append(el('span',row.label));
        row.keys.forEach((key,i)=>{if(i)line.append(el('span','—'));const input=el('input');input.type='number';input.step='any';input.required=true;input.dataset.key=key;input.value=record[key];input.style.width='90px';input.setAttribute('aria-label',row.label+(row.keys.length>1?(i?'上限':'下限'):''));line.append(input);});
        line.append(el('span',group.unit));box.append(line);if(row.note)box.append(el('small',row.note));
      });fields.append(box);
    });name.hidden=select.value!=='custom';lock(busy);
  };
  const render=()=>{
    select.replaceChildren();Object.keys(state.presets).forEach(key=>{const option=el('option',key);option.value=key;select.append(option);});
    const custom=el('option','自定义');custom.value='custom';select.append(custom);
    select.value=Object.hasOwn(state.presets,state.rhythm)?state.rhythm:'custom';name.value=select.value==='custom'?state.rhythm:'';renderValues(state.values);
    status.textContent=`已保存：${state.rhythm} · ${state.label}`;
  };
  open.onclick=async()=>{if(busy)return;state=null;dialog.showModal();lock(true);status.textContent='正在读取项目节奏…';try{state=await request({});render();}catch(error){status.textContent=error.message;}finally{lock(false);}};
  select.onchange=()=>{renderValues(state.presets[select.value]||values());status.textContent='尚未保存';};
  save.onclick=async()=>{
    if(busy||!state)return;
    if(select.value==='custom'&&(!name.value.trim()||[...fields.querySelectorAll('input')].some(n=>!n.reportValidity()))){status.textContent='请填写名称和完整参数';return;}
    lock(true);status.textContent='正在保存…';try{state=await request({rhythm:select.value==='custom'?name.value.trim():select.value,values:values(),expected_revision:state.revision});render();}catch(error){status.textContent=error.message+'；请关闭后重新读取，确认保存状态。';state=null;}finally{lock(false);}
  };
  close.onclick=()=>{if(!busy)dialog.close();};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
})();
