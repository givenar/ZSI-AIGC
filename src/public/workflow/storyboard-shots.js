(() => {
  const project = document.querySelector('meta[name="workflow-project-id"]')?.content;
  const toolbar = document.querySelector('.storyboard-action-strip');
  if (!project || !toolbar) return;
  const open = document.createElement('button'); open.className = 'ghost-btn'; open.textContent = '逐镜编辑'; toolbar.append(open);
  const dialog = document.createElement('dialog');
  dialog.style.cssText = 'width:min(1100px,94vw);max-height:90vh;padding:24px;background:var(--panel,#f5f0e7);color:var(--text,#222);border:1px solid var(--line,#aaa);border-radius:12px';
  const title = document.createElement('h2'); title.textContent = '逐镜编辑';
  const close = document.createElement('button'); close.textContent = '不保存关闭'; close.className = 'ghost-btn'; close.onclick = () => dialog.close();
  const episodes = document.createElement('select'); episodes.setAttribute('aria-label','编辑集数');
  const save = document.createElement('button'); save.textContent = '保存本集'; save.className = 'primary-btn';
  const add = document.createElement('button'); add.textContent = '新增镜头'; add.className = 'ghost-btn';
  const controls = document.createElement('div'); controls.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap'; controls.append(episodes,add,save,close);
  const notice = document.createElement('p'); notice.setAttribute('role','status');
  const rows = document.createElement('div'); dialog.append(title,controls,notice,rows); document.body.append(dialog);
  let state, shots=[];
  const request = async (url, body) => {
    const response = await fetch(url,{credentials:'same-origin',cache:'no-store',...(body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {})});
    let data; try { data = await response.json(); } catch { throw new Error('服务返回异常，请保留当前编辑，稍后核对'); }
    if (!response.ok) throw new Error(data.error || data.detail || '保存失败'); return data;
  };
  const render = () => {
    rows.replaceChildren();
    shots.forEach((shot,index) => {
      const section = document.createElement('fieldset'); section.style.cssText='margin:16px 0;padding:16px;border:1px solid var(--line,#aaa)';
      const legend = document.createElement('legend'); legend.textContent=`镜头 ${index+1} · ${shot.position ? `站位 ${shot.position}` : '待规划站位'}`; section.append(legend);
      const grid = document.createElement('div'); grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px';
      [['scene','场景'],['characters','人物（逗号分隔）'],['props','道具（逗号分隔）'],['shot_type','景别'],['duration','时长（秒，最长15秒）'],['duration_basis','时长依据'],['action','画面与动作'],['dialogue','台词'],['flashback','闪回标记']].forEach(([key,labelText]) => {
        const label=document.createElement('label');label.textContent=labelText;
        const input=document.createElement(['action','dialogue'].includes(key)?'textarea':'input');
        input.style.cssText='display:block;width:100%;box-sizing:border-box';
        input.value=Array.isArray(shot[key])?shot[key].join('，'):(shot[key]??'');
        if(key==='duration'){input.type='number';input.min='0.1';input.max='15';input.step='0.1';}
        input.oninput=()=>{shot[key]=['characters','props'].includes(key)?input.value.split(/[,，、]/).map(s=>s.trim()).filter(Boolean):key==='duration'?Number(input.value):input.value;};
        label.append(input);grid.append(label);
      });
      section.append(grid);
      const remove=document.createElement('button');remove.className='ghost-btn';remove.textContent='删除此镜头';
      remove.onclick=()=>{shots.splice(index,1);render();};section.append(remove);
      if(index){const up=document.createElement('button');up.className='ghost-btn';up.textContent='上移';up.onclick=()=>{[shots[index-1],shots[index]]=[shots[index],shots[index-1]];render();};section.append(up);}
      rows.append(section);
    });
  };
  const select = () => { shots=structuredClone(state.settings?.zhongmeng_v341_episodes?.[episodes.value]?.shots || []);render(); };
  episodes.onchange=select;
  add.onclick=()=>{shots.push({scene:'',characters:[],props:[],action:'',dialogue:'',duration:5,position:null});render();};
  save.onclick=async()=>{
    if(!shots.length){notice.textContent='请至少保留一个镜头';return;}
    if(shots.some(s=>!Number.isFinite(Number(s.duration)) || Number(s.duration)<=0)){notice.textContent='镜头时长必须大于0';return;}
    dialog.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=true);
    try { const result=await request('/api/creation/workflows/storyboard-shots/save',{project_id:project,episode:+episodes.value,expected_revision:state.revision,shots});state=result.creative_state;select();notice.textContent='已保存，刷新分镜页面可查看更新后的分块。'; }
    catch(error){notice.textContent=error.message;}
    finally {dialog.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=false);}
  };
  open.onclick=async()=>{
    dialog.showModal();notice.textContent='正在读取逐镜数据…';save.disabled=true;add.disabled=true;
    try{state=(await request(`/api/projects/${encodeURIComponent(project)}/creative-state`)).creative_state;episodes.replaceChildren();
      Object.keys(state.settings?.zhongmeng_v341_episodes||{}).sort((a,b)=>+a-+b).forEach(ep=>{const option=document.createElement('option');option.value=ep;option.textContent=`第 ${ep} 集`;episodes.append(option);});
      select();notice.textContent=episodes.value?'编辑按新版规则保存，已有镜头保留原站位。':'暂无新版逐镜数据，请先生成或迁移本集。';save.disabled=add.disabled=!episodes.value;
    }catch(error){notice.textContent=error.message;}
  };
})();
