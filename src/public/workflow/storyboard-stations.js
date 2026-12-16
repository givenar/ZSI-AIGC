(() => {
  const project = document.querySelector('meta[name="workflow-project-id"]')?.content;
  const assetHost = document.getElementById('assetStationManagerHost');
  const toolbar = document.querySelector('.storyboard-action-strip') || document.querySelector('.asset-action-strip');
  if (!project || !toolbar) return;
  const el = (tag, text) => {const n = document.createElement(tag); if(text)n.textContent=text; return n;};
  const button = text => {const n=el('button',text);n.type='button';n.className='ghost-btn';return n;};
  const submissionId=()=>globalThis.crypto?.randomUUID?.()||'station-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  // One reusable, top-layer viewer; originals load only when opened.
  let imageViewer, deferredRender=false;
  function preserveScroll(node){
    const positions=[];
    for(let n=node;n;n=n.parentElement)positions.push([n,n.scrollLeft,n.scrollTop]);
    const page=document.scrollingElement;
    if(page&&!positions.some(([n])=>n===page))positions.push([page,page.scrollLeft,page.scrollTop]);
    return ()=>positions.forEach(([n,x,y])=>n.scrollTo({left:x,top:y,behavior:'instant'}));
  }
  function bindImagePreview(image, source) {
    image.style.cursor='zoom-in'; image.tabIndex=0; image.setAttribute('role','button');
    image.setAttribute('aria-label','放大查看'+(image.alt||'站位图'));
    const open=()=>showImagePreview(typeof source==='function'?source():source,image.alt,image);
    image.addEventListener('click',open);
    image.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}});
  }
  function pngImageDownloadUrl(source, name) {
    let image;
    try { image = new URL(source, location.href); } catch { return ''; }
    const local = image.origin === location.origin ||
      (['mengman.online', 'www.mengman.online'].includes(location.hostname) &&
       ['mengman.online', 'www.mengman.online'].includes(image.hostname));
    if (!local || !['http:', 'https:'].includes(image.protocol) || !image.pathname.startsWith('/data/')) return '';
    image.searchParams.delete('preview');
    const basename = String(name || '图片').replace(/\.(?:png|jpe?g|webp|gif|avif|bmp|tiff?)$/i, '').trim() || '图片';
    return '/api/image/download?url=' + encodeURIComponent(image.pathname + image.search) +
      '&filename=' + encodeURIComponent(basename + '.png');
  }
  function showImagePreview(url,name,trigger) {
    if(!url)return;
    if(!imageViewer){
      const modal=el('dialog'); modal.setAttribute('aria-label','站位图放大预览');
      modal.style.cssText='width:96vw;height:94vh;max-width:none;max-height:none;padding:0;border:1px solid #555;border-radius:12px;background:#111;color:white;overflow:hidden';
      const bar=el('div'),title=el('span'),download=el('a','下载 PNG'),less=button('缩小'),reset=button('适应窗口'),more=button('放大'),done=button('关闭');
      download.className='ghost-btn';download.setAttribute('download','');download.style.cssText='white-space:nowrap;text-decoration:none';
      bar.style.cssText='height:56px;display:flex;align-items:center;gap:12px;padding:0 16px';title.style.cssText='flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      bar.append(title,download,less,reset,more,done);
      const stage=el('div'),picture=el('img');
      stage.style.cssText='height:calc(100% - 56px);display:flex;align-items:center;justify-content:center;overflow:hidden;touch-action:none;cursor:grab';
      picture.style.cssText='max-width:100%;max-height:100%;object-fit:contain;user-select:none';picture.draggable=false;
      stage.append(picture);modal.append(bar,stage);document.body.append(modal);
      let scale=1,x=0,y=0,drag=null;
      const paint=()=>{picture.style.transform=`translate(${x}px,${y}px) scale(${scale})`;};
      const fit=()=>{scale=1;x=0;y=0;paint();};
      const zoom=f=>{scale=Math.min(8,Math.max(.25,scale*f));paint();};
      less.onclick=()=>zoom(1/1.25);more.onclick=()=>zoom(1.25);reset.onclick=fit;done.onclick=()=>modal.close();
      stage.addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY<0?1.15:1/1.15);},{passive:false});
      stage.onpointerdown=e=>{if(e.button!==0)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,ox:x,oy:y,moved:false};stage.setPointerCapture(e.pointerId);};
      stage.onpointermove=e=>{if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.abs(dx)+Math.abs(dy)>4)drag.moved=true;x=drag.ox+dx;y=drag.oy+dy;paint();};
      stage.onpointerup=e=>{if(!drag)return;const moved=drag.moved;drag=null;stage.releasePointerCapture(e.pointerId);if(!moved){const r=picture.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();}};
      stage.onpointercancel=()=>{drag=null;};
      modal.addEventListener('click',e=>{if(e.target===modal)modal.close();});
      modal.addEventListener('close',()=>{
        picture.removeAttribute('src');drag=null;
        const restore=imageViewer.restoreScroll;
        const cardId=imageViewer.trigger?.closest('[data-station-id]')?.dataset.stationId;
        if(deferredRender){deferredRender=false;render();}
        const target=imageViewer.trigger?.isConnected?imageViewer.trigger:
          Array.from(grid.children).find(n=>n.dataset.stationId===cardId)?.querySelector('img');
        target?.focus({preventScroll:true});restore?.();
      });
      picture.onerror=()=>{title.textContent='原图加载失败，请关闭后重试';};
      imageViewer={modal,picture,title,download,fit};
    }
    const downloadUrl=pngImageDownloadUrl(url,name);imageViewer.download.hidden=!downloadUrl;
    if(downloadUrl)imageViewer.download.href=downloadUrl;else imageViewer.download.removeAttribute('href');
    imageViewer.trigger=trigger;imageViewer.restoreScroll=preserveScroll(trigger);
    imageViewer.fit();imageViewer.title.textContent=name||'站位图';imageViewer.picture.alt=name||'站位图';imageViewer.picture.src=url;imageViewer.modal.showModal();imageViewer.restoreScroll();
  }

  const entry=document.getElementById('nativeStationManager') || button(assetHost?'管理站位图':'生成站位图'); entry.id='nativeStationManager'; entry.className='primary-btn'; if(!entry.parentNode)toolbar.prepend(entry);
  const episodeEntry=document.getElementById('generateEpisodeStationsBtn');
  const dialog=el(assetHost?'section':'dialog');dialog.setAttribute('aria-label','站位图管理');
  dialog.style.cssText='overflow-anchor:none;box-sizing:border-box;min-width:0;width:min(1100px,94vw);max-width:94vw;max-height:90vh;overflow:auto;overflow-wrap:anywhere;padding:24px;background:var(--panel,#f5f0e7);color:var(--text,#222);border:1px solid var(--line,#aaa);border-radius:12px';
  const close=button('关闭'),refresh=button('刷新状态'),generateAll=button('生成未完成站位图'),notice=el('p'),grid=el('div');
  notice.setAttribute('role','status');grid.style.cssText='min-width:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));gap:16px';
  const concurrencyLabel=el('label','同时生成：'),concurrencyInput=el('input');
  concurrencyInput.type='number';concurrencyInput.min='1';concurrencyInput.max='9';concurrencyInput.value='9';
  concurrencyInput.setAttribute('aria-label','站位图批次并发数');concurrencyInput.style.cssText='width:70px;margin:0 8px;padding:8px';
  concurrencyLabel.append(concurrencyInput,el('span','张（最多 9 张，受账号总并发限制）'));
  const uploadImages=button('上传站位图'); uploadImages.id='uploadStationImagesBtn';
  const heading=el('h2','站位图管理');
  const modelLabel=el('p');modelLabel.hidden=true;
  const modelPicker=el('label','站位图模型 '),modelSelect=el('select');
  modelPicker.hidden=true;
  modelPicker.style.marginInline='8px';
  modelSelect.className='ghost-btn';
  modelPicker.append(modelSelect);
  const assetStationModelSelect=document.querySelector('[data-asset-model-type="人物站位"]');
  dialog.append(heading,close,refresh,generateAll,uploadImages,modelPicker,modelLabel,notice,grid);
  if(assetHost){assetHost.append(dialog);dialog.style.width='100%';dialog.style.boxSizing='border-box';}
  else document.body.append(dialog);
  const isOpen=()=>assetHost?assetHost.open:dialog.open;
  let items=[],loading=false,loadCompletion,refreshRequested=false,batching=false,timer;
  let managerEpisode=null,managerTrigger=entry,runningBatch=null;
  const batchStorageKey='mengman-station-batch:'+project;
  const batchKey=episode=>episode==null?batchStorageKey:`${batchStorageKey}:episode:${episode}`;
  function readBatch(episode){
    try{
      const batch=JSON.parse(localStorage.getItem(batchKey(episode))||'null');
      if(batch?.project!==project||(batch.episode??null)!==episode||!Array.isArray(batch.ids)
        ||!Array.isArray(batch.accepted)||!batch.requests||!batch.errors)return null;
      batch.concurrency=Math.max(1,Math.min(9,Number(batch.concurrency)||9));
      return batch;
    }catch{return null;}
  }
  let savedBatch=readBatch(null);
  if(savedBatch)concurrencyInput.value=String(savedBatch.concurrency);
  function saveBatch(batch){try{localStorage.setItem(batchKey(batch.episode),JSON.stringify(batch));return true;}catch{return false;}}
  const pending=new Set(), uncertain=new Set(), uploading=new Set(), messages=new Map(), manifests=new Map(), submissionErrors=new Map();
  const submissionBaselines=new Map(), referenceChecks=new Set(), referenceCheckAfter=new Map(), referenceManagers=new Map();
  let referenceLimitRead=0,stationImagePolicy=null,stationModels=[],modelPreference='';
  const url=path=>path+(path.includes('?')?'&':'?')+'projectId='+encodeURIComponent(project);
  const stationImageGroup='人物站位';
  const stationImageCategory='导入站位图:'+project;
  const stationImageDialog=el('dialog');
  stationImageDialog.id='stationImageUploadDialog';
  stationImageDialog.setAttribute('aria-label','上传站位图');
  stationImageDialog.style.cssText=dialog.style.cssText+';width:min(740px,94vw)';
  const stationImageFiles=el('input');
  stationImageFiles.id='stationImageFiles';
  stationImageFiles.type='file';
  stationImageFiles.accept='.png,.jpg,.jpeg,.webp';
  stationImageFiles.multiple=true;
  const stationImageLabel=el('label','选择站位图（PNG、JPG 或 WebP，单张最多 30 MB）');
  stationImageLabel.htmlFor=stationImageFiles.id;
  stationImageLabel.style.display='block';
  const saveStationImages=button('保存图片'), closeStationImages=button('关闭');
  saveStationImages.id='stationImageSaveBtn';
  const stationImageStatus=el('p'), stationImageList=el('ul'), stationImageErrors=el('ul');
  stationImageStatus.setAttribute('role','status');
  const binding=el('div'), bindingName=el('p'), bindingLabel=el('label','绑定到'), bindingTarget=el('select');
  bindingTarget.id='stationImageTarget';
  bindingLabel.htmlFor=bindingTarget.id;
  bindingTarget.style.cssText='max-width:100%;margin:0 8px';
  const applyStationImage=button('确认绑定'), cancelStationBinding=button('返回');
  applyStationImage.id='stationImageBindBtn';
  binding.hidden=true;
  binding.append(bindingName,bindingLabel,bindingTarget,applyStationImage,cancelStationBinding);
  stationImageDialog.append(el('h2','上传站位图'),
    el('p','可先上传旧站位图。新项目完成站位规划后，核对图片内容和新站位，再选择要绑定的卡片。'),
    stationImageLabel,stationImageFiles,saveStationImages,closeStationImages,
    stationImageStatus,stationImageErrors,binding,stationImageList);
  document.body.append(stationImageDialog);
  let stationImageBusy=false, bindingImage=null;
  const stationImageTypes={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'};

  function stationImageSlot(name,allowEpisodeZero=false){
    const match=String(name||'').normalize('NFKC').trim().match(/^(?:(?:站位图|人物站位)[ _-]+)?第\s*(\d+)\s*集\s*[-_·]?\s*站位(?:图)?\s*(\d+)(?:\.(?:png|jpe?g|webp))?$/iu);
    if(!match)return '';
    const [episode,station]=match.slice(1).map(Number);
    return Number.isSafeInteger(episode)&&episode>=(allowEpisodeZero?0:1)
      &&Number.isSafeInteger(station)&&station>0?`${episode}-${station}`:'';
  }

  function stationInEpisode(item,episode){
    if(episode==null)return true;
    const slot=stationImageSlot(item.name,true);
    const named=slot?Number(slot.split('-')[0]):undefined;
    const metadata=new Set((Array.isArray(item.episodes)?item.episodes:[]).map(value=>{
      const label=String(value).normalize('NFKC').trim();
      const match=label.match(/^(?:E(\d+)(?:_S\d+)?|第\s*(\d+)\s*集|(\d+))$/i);
      const number=Number(match?.slice(1).find(Boolean));
      return Number.isSafeInteger(number)&&number>=0?number:NaN;
    }));
    if(metadata.size>1||metadata.has(NaN))return false;
    const [listed]=metadata;
    if(named!=null&&listed!=null&&named!==listed)return false;
    return (named??listed)===episode;
  }
  const stationItems=episode=>items.filter(item=>stationInEpisode(item,episode));

  function setStationImageBusy(busy){
    stationImageBusy=busy;
    for(const control of [stationImageFiles,saveStationImages,closeStationImages,bindingTarget,cancelStationBinding])control.disabled=busy;
    applyStationImage.disabled=busy||!bindingTarget.value;
  }

  function chooseStationImage(image){
    if(stationImageBusy)return;
    bindingImage=image;
    binding.hidden=false;
    bindingName.textContent=image.name;
    const choices=items.filter(item=>!active(item)&&!referencesLocked(item));
    const slot=stationImageSlot(image.name);
    const matches=slot?items.filter(item=>stationImageSlot(item.name)===slot):[];
    bindingTarget.replaceChildren(new Option(choices.length?'请选择站位':'暂无可绑定的站位',''),...choices.map(item=>{
      const scene=item.ref_scene_name?` · ${item.ref_scene_name}`:'';
      return new Option(item.name+scene,item.id);
    }));
    if(matches.length===1&&choices.includes(matches[0]))bindingTarget.value=matches[0].id;
    applyStationImage.disabled=!bindingTarget.value;
    bindingTarget.focus();
  }

  async function loadStationUploads(){
    const data=await request('/api/asset-library?group='+encodeURIComponent(stationImageGroup),undefined,false,'GET',15000);
    if(!Array.isArray(data))throw new Error('已上传图片读取失败，请重新打开窗口。');
    const list=data.filter(image=>image.category===stationImageCategory&&image.url);
    const rows=list.map(image=>{
      const row=el('li');
      row.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0';
      const preview=button('预览'), choose=button('选择站位');
      preview.onclick=()=>{if(!stationImageBusy)showImagePreview(image.url,image.name,preview);};
      choose.onclick=()=>chooseStationImage(image);
      const linked=items.filter(item=>item.image_url===image.url).map(item=>item.name);
      row.append(el('span',image.name),preview,choose);
      if(linked.length)row.append(el('span','已绑定 '+linked.join('、')));
      return row;
    });
    if(!rows.length)rows.push(el('li','当前项目还没有上传的站位图'));
    stationImageList.replaceChildren(...rows);
  }

  closeStationImages.onclick=()=>stationImageDialog.close();
  stationImageDialog.oncancel=event=>{if(stationImageBusy)event.preventDefault();};
  bindingTarget.onchange=()=>{applyStationImage.disabled=!bindingTarget.value;};
  cancelStationBinding.onclick=()=>{binding.hidden=true;bindingImage=null;};
  async function openStationUploads(){
    if(stationImageDialog.open)return;
    binding.hidden=true;
    bindingImage=null;
    stationImageErrors.replaceChildren();
    stationImageList.replaceChildren();
    stationImageDialog.showModal();
    setStationImageBusy(true);
    stationImageStatus.textContent='正在读取已上传的站位图…';
    try{await loadStationUploads();stationImageStatus.textContent='';}
    catch(error){stationImageStatus.textContent=error.message;}
    finally{setStationImageBusy(false);}
  }
  uploadImages.onclick=openStationUploads;
  document.getElementById('assetStationUploadBtn')?.addEventListener('click',openStationUploads);

  saveStationImages.onclick=async()=>{
    const files=Array.from(stationImageFiles.files||[]);
    if(stationImageBusy)return;
    if(!files.length){stationImageStatus.textContent='请先选择要上传的图片。';return;}
    binding.hidden=true;
    bindingImage=null;
    setStationImageBusy(true);
    stationImageErrors.replaceChildren();
    let saved=0;
    try{
      for(const [index,file] of files.entries()){
        stationImageStatus.textContent=`正在上传 ${index+1} / ${files.length}`;
        try{
          const mime=stationImageTypes[file.name.match(/\.[^.]+$/)?.[0].toLowerCase()];
          if(!mime||file.type&&file.type!==mime)throw new Error('请选择 PNG、JPG 或 WebP 图片。');
          if(!file.size||file.size>30*1024*1024)throw new Error('图片不能为空且最大 30 MB。');
          const form=new FormData();
          form.append('file',file.type?file:new File([file],file.name,{type:mime}));
          form.append('group',stationImageGroup);
          form.append('category',stationImageCategory);
          const response=await fetch(url('/api/asset-library/upload'),{method:'POST',credentials:'same-origin',body:form});
          const result=await response.json();
          if(!response.ok||!result.ok||!result.item?.id)throw new Error(result.error||result.detail||'上传结果未确认。');
          saved++;
        }catch(error){stationImageErrors.append(el('li',`${file.name}：${error.message}`));}
      }
      stationImageFiles.value='';
      stationImageStatus.textContent=`已保存 ${saved} / ${files.length} 张站位图。`;
      await loadStationUploads();
    }catch(error){stationImageStatus.textContent+=` ${error.message}`;}
    finally{setStationImageBusy(false);}
  };

  applyStationImage.onclick=async()=>{
    const item=items.find(candidate=>candidate.id===bindingTarget.value);
    if(stationImageBusy||!bindingImage||!item||active(item)||referencesLocked(item))return;
    if(item.image_url&&item.image_url!==bindingImage.url&&!confirm(`用所选图片替换「${item.name}」当前的站位图？`))return;
    setStationImageBusy(true);
    uploading.add(item.id);
    stationImageStatus.textContent='正在绑定站位图…';
    try{
      const result=await request('/api/asset-library/use',{extracted_asset_id:item.id,lib_id:bindingImage.id});
      if(!result.image_url)throw new Error('绑定结果未确认，请刷新核对。');
      binding.hidden=true;
      bindingImage=null;
      stationImageStatus.textContent=`已绑定到「${item.name}」。`;
      uploading.delete(item.id);
      await load(true);
      await loadStationUploads();
    }catch(error){stationImageStatus.textContent=error.message;}
    finally{uploading.delete(item.id);setStationImageBusy(false);render();}
  };
  async function readStationImageCatalog(timeoutMs){
    const assetPolicy=window.getStationAssetImageModel?.();
    const catalog=assetPolicy?{station_model:assetPolicy}:await request('/api/asset-image-models',undefined,false,'POST',timeoutMs);
    stationImagePolicy=catalog.station_model?.id?catalog.station_model:null;
    stationModels=Array.isArray(catalog.station_models)?catalog.station_models.filter(model=>model?.id):[];
    modelLabel.hidden=!!stationModels.length||!stationImagePolicy;
    if(!modelLabel.hidden)modelLabel.textContent='生成模型 '+stationImagePolicy.label+(stationImagePolicy.connected===false?' · 暂不可用':'');
    modelPicker.hidden=!!assetStationModelSelect||!stationModels.length;
    if(stationModels.length){
      const options=stationModels.map(model=>{
        const price=Number.isFinite(model.credits_per_image)?' · '+model.credits_per_image+' 积分/张':'';
        const option=el('option',(model.label||model.id)+price);
        option.value=model.id;
        option.disabled=!stationModelReady(model);
        return option;
      });
      const preferred=storedStationModel();
      const preferredModel=stationModels.find(model=>model.id===preferred);
      const fallback=stationModels.find(stationModelReady);
      const unavailable=(preferredModel&&!stationModelReady(preferredModel))||(preferred==='seedream-5.5'&&!preferredModel);
      if(unavailable||!fallback){
        const option=el('option',unavailable?'原模型暂不可用，请重新选择':'暂无可用站位图模型');
        option.value='';option.disabled=true;options.unshift(option);
      }
      modelSelect.replaceChildren(...options);
      modelSelect.value=unavailable?'':preferredModel?.id||fallback?.id||'';
      modelSelect.disabled=batching||!fallback;
    }
    return catalog;
  }
  const stationModelReady=model=>model&&model.enabled!==false&&model.connected!==false&&model.available!==false;
  const stationModelStorageKey=()=>window.workflowStorageKey?.('assetImageModel:人物站位');
  function storedStationModel(){
    const key=stationModelStorageKey();
    try{return (key&&localStorage.getItem(key))||modelPreference;}catch{return modelPreference;}
  }
  modelSelect.onchange=()=>{
    modelPreference=modelSelect.value;
    const key=stationModelStorageKey();
    try{if(key)localStorage.setItem(key,modelPreference);}catch{}
  };
  async function selectedStationImageModel(timeoutMs=15000,requireConnected=true){
    const catalog=await readStationImageCatalog(timeoutMs);
    if(stationModels.length){
      const id=assetStationModelSelect?assetStationModelSelect.value:modelSelect.value;
      const selected=stationModels.find(model=>model.id===id);
      if(requireConnected&&!stationModelReady(selected))throw new Error('请选择可用的站位图模型。');
      return selected?.id||'';
    }
    if(stationImagePolicy){
      if(requireConnected&&stationImagePolicy.connected===false)throw new Error('站位图生成通道暂不可用，请稍后重试。');
      return stationImagePolicy.id;
    }
    if(typeof window.getRequestedAssetImageModel==='function')return window.getRequestedAssetImageModel('人物站位');
    if(typeof window.workflowStorageKey!=='function')return '';
    let selected='';
    try{selected=String(localStorage.getItem(window.workflowStorageKey('assetImageModel:人物站位'))||'').trim();}catch{}
    if(!selected)return '';
    if(Array.isArray(catalog.models)&&catalog.models.some(model=>model?.id===selected
      &&model.enabled!==false&&model.connected!==false&&model.available!==false))return selected;
    throw new Error('已选站位图模型暂不可用，请到资产页重新选择图片生成模型。');
  }
  function stationReferenceLimit(model){
    const option=stationModels.find(item=>item.id===model)||(stationImagePolicy?.id===model?stationImagePolicy:null);
    const limit=Number.isInteger(option?.max_reference_images)?option.max_reference_images:model==='seedream-5.0-pro'?10:9;
    // 站位图无论模型能力多大，一律按 9 张收敛，避免超限整张失败。
    return Math.min(limit,9);
  }
  // 资产图常以几 MB 的 data:image base64 存在；9 张直接放进请求体会到 20MB+，
  // 被网关断开（表现为“连接中断，提交结果尚未确认”）。这里只回传 asset://id，
  // 由服务端按 id 取图，请求体保持在几 KB。
  function stationRefUrls(manifest){
    const refs=Array.isArray(manifest?.refs)?manifest.refs:[];
    if(refs.length){
      return refs.map(ref=>{
        const url=String(ref?.url||'');
        if(!url)return '';
        return url.startsWith('data:')?`asset://${ref.asset_id||ref.id||''}`:url;
      }).filter(Boolean);
    }
    return Array.isArray(manifest?.ref_urls)?manifest.ref_urls.filter(Boolean):[];
  }
  const stationReferencesNeedPreparation=m=>!!m?.blocked&&!m?.blocked_by_assets&&!(m.waiting&&m.eid&&![...(m.missing||[]),...(m.unknown||[]),...(m.excluded_required_characters||[])].some(Boolean));
  // 站位图必须以同项目的人物 / 场景资产为参考。缺资产时给出明确提示，
  // 不再静默提交纯文本生图，也不再走不产生任何任务的 prepare-station-references。
  function stationAssetGate(){
    const live=allAssets.filter(a=>!a.obsolete&&!a.sheet_index);
    const has=t=>live.some(a=>a.type===t);
    const hasImage=t=>live.some(a=>a.type===t&&(a.image_url||a.remote_image_url));
    const missing=[],noImage=[];
    for(const t of ['人物','场景']){
      if(!has(t))missing.push(t);
      else if(!hasImage(t))noImage.push(t);
    }
    if(!missing.length&&!noImage.length)return '';
    const parts=[];
    if(missing.length)parts.push('缺少'+missing.join('、')+'资产定义');
    if(noImage.length)parts.push(noImage.join('、')+'资产尚未生成图片');
    return '站位图需要根据人物和场景资产生成：'+parts.join('；')+'。请先在顶部「资产」页补充资产与资产图，再回来生成站位图。';
  }
  const submissionEvidence=value=>!!value&&typeof value==='object'&&Object.entries(value).some(([key,entry])=>
    (/(?:^|_)(?:task|job)_id$|^upstream_id$/.test(key)&&!!entry)
    ||(['task','job','upstream_task','scheduler_task','tasks'].includes(key)&&!!entry&&Object.keys(entry).length>0)
    ||(['accepted','submitted','pending','submission_unknown','no_retry'].includes(key)&&entry===true)
    ||(key==='submission_state'&&!!entry&&!['not_sent','not_submitted','rejected'].includes(entry))
    ||(['code','type'].includes(key)&&/unknown|uncertain/i.test(String(entry)))
    ||(['status','state'].includes(key)&&['accepted','queued','submitting','running','processing','polling','succeeded','completed'].includes(entry))
    ||submissionEvidence(entry));
  async function request(path,body,retried=false,method='POST',timeoutMs=300000){
    const controller=new AbortController();
    const timeout=!body?setTimeout(()=>controller.abort(),timeoutMs):null;
    let response,text;
    try{response=await fetch(url(path),{signal:controller.signal,credentials:'same-origin',cache:'no-store',...(body?{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});text=await response.text();}
    catch(e){
      if(!body&&!retried&&timeoutMs===300000&&(e.name==='AbortError'||e instanceof TypeError))return request(path,body,true,method,timeoutMs);
      if(e.name==='AbortError'||e instanceof TypeError){
        const error=new Error(body?'连接中断，提交结果尚未确认，请刷新核对，勿重复提交'
          :timeoutMs===15000?'参考图读取超时或连接中断，请点击“重试读取参考图”。'
          :path.startsWith('/api/tasks/')?'任务状态读取中断；已提交任务可能仍在生成，请刷新核对'
          :path.includes('station_manifest=1')?'参考素材读取中断，自动重试后仍未返回，请刷新核对'
          :'资产列表读取中断，自动重试后仍未返回，请刷新核对任务');
        error.networkFailure=true;throw error;
      }
      throw e;
    }
    finally{if(timeout)clearTimeout(timeout);}
    let data;
    try{data=JSON.parse(text);}catch{throw new Error('接口响应异常，请刷新核对任务，勿重复提交');}
    if(!response.ok||(data.ok===false&&!(path==='/api/generate-asset-image/batch'&&Array.isArray(data.tasks)))){
      // 后端全局错误中间件会返回 {error:{code,message}} 对象；直接塞进 new Error
      // 会显示成 [object Object]，这里统一提取可读文案。
      const asMessage=v=>typeof v==='string'?v
        :(v&&typeof v==='object'&&String(v.message||'').trim())
          ?String(v.message)
          :(v&&typeof v==='object'&&String(v.detail||'').trim())
            ?String(v.detail):'';
      const error=new Error(asMessage(data.error)||asMessage(data.detail)||asMessage(data.message)||'请求失败');
      error.code=(data.error&&typeof data.error==='object'&&data.error.code)||data.code||'';
      const notConfigured=response.status===503&&path==='/api/generate-asset-image'&&error.code==='not_configured'&&!submissionEvidence(data);
      if(notConfigured)error.message='图片通道暂时不可用，本次未提交，未扣积分，请稍后重试。';
      error.rejected=response.status>=400&&response.status<500&&response.status!==408||notConfigured;throw error;
    }
    return data;
  }
  const serverActive=item=>['generating','running','submitting','saving','registering','waiting_previous','waiting_base'].includes(item.status)||(['pending','queued'].includes(item.status)&&!!item.task_id);
  const revisionActive=task=>['queued','submitting','running'].includes(task?.status);
  const active=item=>pending.has(item.id)||uncertain.has(item.id)||uploading.has(item.id)||serverActive(item)||revisionActive(item.station_revision_task);
  function revisionProgress(task){
    if(!task)return null;
    const completed=['succeeded','completed','success'].includes(task.status);
    const failed=task.status==='failed';
    const label={queued:'修正版排队中',submitting:'修正版提交中',running:'修正版生成中',
      failed:'修正版生成失败',cancelled:'修正版已取消',canceled:'修正版已取消'}[task.status];
    if(!completed&&!label)return null;
    const message=completed?'可在「修改这张图」查看修正版，确认后采用。'
      :failed?(task.error||'可打开「修改这张图」核对。')
      :revisionActive(task)?'当前站位图已保留。完成后可在「修改这张图」查看并采用。':'当前站位图已保留。';
    return {label:completed?'修正版已生成':label,id:task.id,progress:completed?100:task.progress,completed,failed,message};
  }
  const referencesLocked=item=>!!referenceManagers.get(item.id)?.busy||!!referenceManagers.get(item.id)?.needsReload;
  const waitingReferenceTask=item=>!!item.task_id&&['waiting_previous','blocked_previous'].includes(item.task_phase);
  const referenceSubmissionUnknown=item=>/submission_state\s*=\s*unknown|submission_unknown/i.test(String(item.task_error||''));
  const referencesEditable=item=>!pending.has(item.id)&&!uncertain.has(item.id)&&!uploading.has(item.id)
    &&!referenceSubmissionUnknown(item)
    &&!['queued','submitting','running'].includes(item.station_revision_task?.status)
    &&!(editBusy&&editing?.id===item.id)&&(!serverActive(item)||waitingReferenceTask(item));
  const completedImage=item=>item.status==='done'&&!!item.image_url;
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function waitForReferenceTask(taskId,item){
    if(!taskId)return;
    const started=Date.now();
    while(Date.now()-started<12*60*1000){
      const task=await request('/api/tasks/'+encodeURIComponent(taskId));
      const state=String(task.status||task.state||'').toLowerCase();
      const progress=task.progress===undefined?'':` ${Math.round(Number(task.progress)||0)}%`;
      messages.set(item.id,'正在自动补齐参考素材'+progress);render();
      if(['done','completed','succeeded','success'].includes(state))return;
      if(['failed','cancelled','canceled','error'].includes(state))throw new Error(task.error||task.message||'参考素材自动生成失败，请重试');
      if(task.submission_unknown===true||task.meta?.submission_unknown===true){
        const error=new Error('参考素材提交待确认，已保留原单；继续登记其他站位。');
        error.referencePending=true;throw error;
      }
      await sleep(2000);
    }
    throw new Error('参考素材生成时间较长，请稍后点击重试；已有任务不会重复提交');
  }
  function referenceManager(id){
    if(!referenceManagers.has(id))referenceManagers.set(id,{busy:'',error:'',message:'',needsReload:false,limit:9});
    return referenceManagers.get(id);
  }
  function referenceUploadState(id){
    const state=referenceManager(id),item=items.find(a=>a.id===id),m=manifests.get(id);
    return {busy:!!state.busy,needsReload:state.needsReload,error:state.error,message:state.message,
      uploaded:!!state.uploadAsset,retryReady:!!state.uploadAsset&&(!state.pendingEdit||!!state.pendingEdit.retryReady),
      limit:state.limit||9,count:m?Math.max(Number(m.reference_count)||0,(m.ref_urls||m.refs||[]).length+(m.waiting?1:0)):0,
      editable:!!item&&referencesEditable(item),asset:item,manifest:m};
  }
  async function referenceUploadModel(){
    if(stationImagePolicy)return stationImagePolicy.id;
    try{return await selectedStationImageModel(3000,false);}
    catch{return '';}
  }
  const notifyReferenceUpload=id=>window.dispatchEvent(new CustomEvent('workflow-station-references',{detail:{id}}));
  function applyReferenceData(id,data){
    manifests.set(id,data.station_manifest);
    // A slow authored manifest must not roll back a newer image/job from polling.
    const item=items.find(item=>item.id===id);
    if(item)for(const key of ['manual_ref_asset_ids','station_excluded_refs'])if(Array.isArray(data[key]))item[key]=data[key];
  }
  async function refreshReferenceLimits(){
    const read=++referenceLimitRead;
    const model=await referenceUploadModel();
    if(read!==referenceLimitRead)return;
    for(const state of referenceManagers.values())state.limit=stationReferenceLimit(model);
    render();
  }
  async function readReferenceManifest(id,upload=false){
    let timeout;
    try{
      const [data]=await Promise.race([
        Promise.all([request('/api/extracted-assets/'+encodeURIComponent(id)+'?station_manifest=1',undefined,false,'POST',15000),
          upload?Promise.resolve():refreshReferenceLimits()]),
        new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('参考图读取超过 15 秒，请点击“重试读取参考图”。')),15000);})
      ]);
      if(!data.station_manifest)throw new Error('请重新拆镜并标注站位');
      return data;
    }finally{clearTimeout(timeout);}
  }
  async function confirmReferenceEdit(id,data,state){
    const edit=state.pendingEdit;
    if(!edit)return;
    const actual=data.station_excluded_refs||data.station_manifest.excluded_refs||[];
    const manual=data.manual_ref_asset_ids||data.station_manifest.manual_ref_asset_ids||[];
    if(JSON.stringify([...new Set(actual)].sort())!==JSON.stringify([...edit.excluded].sort())
      ||edit.addManual?.some(assetId=>!manual.includes(assetId))){
      edit.retryReady=!edit.confirmed;
      throw new Error('参考设置保存结果尚未核实，可重新读取核对；不会自动重复保存。');
    }
    if(edit.waiting&&!edit.confirmed){
      const list=await request('/api/extracted-assets',undefined,false,'POST',15000);
      const current=Array.isArray(list)&&list.find(item=>item.id===id);
      if(!current||current.task_id!==edit.taskId||!current.station_reference_edit_ready||current.task_phase!=='reference_edit_ready'){
        edit.retryReady=true;
        throw new Error('原等待任务尚未确认退出，可重新读取核对；不会自动重复保存。');
      }
      state.cancelledTaskId=edit.taskId;
      Object.assign(items.find(item=>item.id===id)||{},current);
    }
    if(edit.addManual)state.uploadAsset=null;
    state.pendingEdit=null;state.needsReload=false;state.message='已更新参考图，确认后可重新生成。';
    if(state.notice&&notice.textContent===state.notice)notice.textContent=(items.find(item=>item.id===id)?.name||data.name||'站位图')+'：'+state.message;
    state.notice='';
  }
  async function loadReferences(id,upload=false){
    const state=referenceManager(id);
    if(state.busy)return;
    if(state.pendingEdit)state.pendingEdit.retryReady=false;
    state.busy='reading';state.error='';state.message='正在读取参考图…';render();paintRevisions();
    try{
      if(upload)state.limit=stationReferenceLimit(await referenceUploadModel());
      const data=await readReferenceManifest(id,upload||!!state.pendingEdit?.addManual);
      applyReferenceData(id,data);
      await confirmReferenceEdit(id,data,state);
      if(!state.pendingEdit){state.needsReload=false;if(!state.message.startsWith('已更新参考图'))state.message='';}
    }catch(error){state.error=error.message;state.message='';}
    finally{state.busy='';render();paintRevisions();notifyReferenceUpload(id);}
  }
  async function saveReferences(id,name,retry=false){
    const item=items.find(a=>a.id===id),state=referenceManager(id),m=manifests.get(id);
    if(!item||state.busy||!referencesEditable(item))return;
    if(retry){
      if(!state.pendingEdit?.retryReady||state.pendingEdit.confirmed)return;
    }else{
      if(!m||state.needsReload)return;
      const used=(m.refs||[]).some(ref=>ref.name===name),excluded=new Set(m.excluded_refs||[]);
      if(used||!excluded.has(name))excluded.add(name);else excluded.delete(name);
      state.pendingEdit={excluded:[...excluded],taskId:item.task_id||'',waiting:waitingReferenceTask(item),confirmed:false};
    }
    return persistReferenceEdit(id);
  }
  async function persistReferenceEdit(id){
    const item=items.find(a=>a.id===id),state=referenceManager(id),edit=state.pendingEdit;
    if(!item||!edit)return;
    edit.retryReady=false;
    state.busy='saving';state.error='';state.message=state.pendingEdit.waiting?'正在退出等待并保存参考设置…':'正在保存参考设置…';render();paintRevisions();
    let saved=false;
    try{
      const result=await request('/api/extracted-assets/'+encodeURIComponent(id)+'/edit-station-references',
        {expected_task_id:edit.taskId,station_excluded_refs:[...edit.excluded],
          ...(edit.addManual?{add_manual_ref_asset_ids:[...edit.addManual],image_model:edit.imageModel}:{})});saved=true;edit.confirmed=true;
      if(result.cancelled_task_id)state.cancelledTaskId=result.cancelled_task_id;
      if(result.asset)Object.assign(items.find(asset=>asset.id===id)||{},result.asset);
      state.busy='reading';state.message='参考设置已保存，正在读取最新参考图…';render();
      const data=await readReferenceManifest(id,!!edit.addManual);
      applyReferenceData(id,data);await confirmReferenceEdit(id,data,state);
    }catch(error){
      state.needsReload=saved||!error.rejected;
      if(error.rejected&&!saved)state.pendingEdit=null;
      state.error=saved?'参考设置已保存，但最新参考图读取失败：'+error.message
        :error.rejected?'参考设置保存失败：'+error.message
        :'参考设置保存结果未确认，请先重新读取核对；不会自动重复保存。'+error.message;
      state.message='';state.notice=item.name+'：'+state.error;notice.textContent=state.notice;
    }finally{state.busy='';render();paintRevisions();notifyReferenceUpload(id);}
  }
  const projectReferenceAsset=asset=>!!asset?.image_url&&!!asset.asset_id&&!asset.obsolete
    &&['人物','场景','道具'].includes(asset.type);
  const hasProjectReference=(manifest,asset)=>(manifest.available_refs||manifest.refs||[])
    .some(ref=>ref.asset_id===asset.asset_id||ref.url===asset.image_url);
  async function uploadStationReference(id,file,projectAssetId=''){
    const state=referenceManager(id);
    if(state.busy)return;
    if(state.needsReload||state.pendingEdit){state.error='请先重新读取参考图，核对上次保存结果。';notifyReferenceUpload(id);return;}
    if((file||projectAssetId)&&state.uploadAsset){state.error='已有上传图片等待添加，请点击“重试添加参考图”，不会重新上传。';notifyReferenceUpload(id);return;}
    if(!file&&!projectAssetId&&!state.uploadAsset)return;
    const invalid=file&&(!['image/png','image/jpeg','image/webp'].includes(file.type)?'请选择 PNG、JPG 或 WebP 图片。'
      :!file.size||file.size>30*1024*1024?'图片不能为空且最大 30MB。':'');
    if(invalid){state.error=invalid;notifyReferenceUpload(id);return;}
    state.busy='uploading';state.error='';state.message='正在核对本站位参考图…';render();paintRevisions();notifyReferenceUpload(id);
    try{
      // Uploading references does not depend on the generation provider being online.
      const model=await referenceUploadModel();
      const [list,data]=await Promise.all([request('/api/extracted-assets',undefined,false,'POST',15000),
        request('/api/extracted-assets/'+encodeURIComponent(id)+'?station_manifest=1',undefined,false,'POST',15000)]);
      const current=Array.isArray(list)&&list.find(item=>item.id===id);
      if(!current||!data.station_manifest)throw new Error('站位已更新，请重新打开本站位核对。');
      const item=items.find(item=>item.id===id);
      if(item)Object.assign(item,current);else items.push(current);
      applyReferenceData(id,data);
      if(!referencesEditable(items.find(item=>item.id===id)))throw new Error('本站位任务尚未结束或提交状态未确认，请先核对原任务。');
      state.limit=stationReferenceLimit(model);
      const m=data.station_manifest,count=Math.max(Number(m.reference_count)||0,(m.ref_urls||m.refs||[]).length+(m.waiting?1:0));
      if(count>=state.limit)throw new Error('含待生成前张在内已选择 '+count+' 张参考图，最多 '+state.limit+' 张；请先移除多余参考图。');
      let projectAsset;
      if(projectAssetId){
        projectAsset=list.find(asset=>asset.id===projectAssetId);
        if(!projectReferenceAsset(projectAsset))throw new Error('这项资产或图片已变更，请重新选择。');
        if(hasProjectReference(m,projectAsset))throw new Error('这张图已在本站位参考列表，可在「管理参考图」中核对或恢复。');
      }
      if(file){
        state.message='正在上传参考图…';notifyReferenceUpload(id);
        const form=new FormData();form.append('file',file);
        let response,asset;
        try{response=await fetch(url('/api/upload/image'),{method:'POST',credentials:'same-origin',body:form});asset=await response.json();}
        catch{state.needsReload=true;throw new Error('上传结果未确认，尚未添加到本站位；请重新读取核对，不会自动重复上传。');}
        if(!response.ok||asset.ok===false)throw new Error(asset.error||asset.detail||'参考图上传失败，请重试。');
        if(!asset.id||!asset.url){state.needsReload=true;throw new Error('上传返回异常，尚未添加到本站位，请重新读取核对。');}
        state.uploadAsset=asset;
      }
      state.pendingEdit={excluded:[...(data.station_excluded_refs||m.excluded_refs||[])],taskId:current.task_id||'',
        waiting:waitingReferenceTask(current),confirmed:false,addManual:[projectAsset?.asset_id||state.uploadAsset.id],imageModel:model};
      state.busy='';await persistReferenceEdit(id);
      return !state.error&&!state.pendingEdit;
    }catch(error){
      state.error=(state.uploadAsset?'图片已上传，添加参考图失败；可重试添加，无需重新上传。':'')+error.message;
      state.message='';
    }finally{
      state.busy='';render();paintRevisions();notifyReferenceUpload(id);
    }
  }
  window.workflowStationReferenceUploads={state:referenceUploadState,upload:uploadStationReference,
    read:async id=>{
      const state=referenceManager(id);if(state.busy)return referenceUploadState(id);
      state.busy='reading';render();paintRevisions();notifyReferenceUpload(id);
      try{
        const list=await request('/api/extracted-assets',undefined,false,'POST',15000),current=Array.isArray(list)&&list.find(item=>item.id===id);
        if(!current)throw new Error('站位已更新，请重新打开核对。');
        const item=items.find(item=>item.id===id);if(item)Object.assign(item,current);else items.push(current);
      }catch(error){state.error=error.message;state.busy='';render();paintRevisions();notifyReferenceUpload(id);return referenceUploadState(id);}
      state.busy='';await loadReferences(id,true);return referenceUploadState(id);},
    retry:async id=>{const state=referenceManager(id);
      if(state.pendingEdit){await saveReferences(id,'',true);return referenceUploadState(id);}
      await uploadStationReference(id);return referenceUploadState(id);}};

  const projectReferenceDialog=el('dialog');
  projectReferenceDialog.setAttribute('aria-labelledby','stationProjectReferenceTitle');
  projectReferenceDialog.style.cssText='box-sizing:border-box;width:min(580px,92vw);max-height:80vh;overflow:auto;padding:20px;background:var(--panel,#171813);color:var(--text,#eee);border:1px solid var(--line,#777);border-radius:12px';
  const projectReferenceTitle=el('h2','从资产库添加'),projectReferenceClose=button('关闭');
  projectReferenceTitle.id='stationProjectReferenceTitle';
  const projectReferenceSearch=el('input'),projectReferenceSearchLabel=el('label','搜索本项目资产');
  projectReferenceSearch.type='search';projectReferenceSearch.id='stationProjectReferenceSearch';
  projectReferenceSearchLabel.htmlFor=projectReferenceSearch.id;
  const projectReferenceStatus=el('p'),projectReferenceList=el('div');
  projectReferenceStatus.setAttribute('role','status');
  projectReferenceList.style.cssText='display:grid;gap:8px';
  projectReferenceDialog.append(projectReferenceTitle,projectReferenceClose,projectReferenceSearchLabel,projectReferenceSearch,
    projectReferenceStatus,projectReferenceList);
  document.body.append(projectReferenceDialog);
  let projectReferenceTarget='',projectReferenceAssets=[],projectReferenceBusy=false,projectReferenceRead=0;
  projectReferenceClose.onclick=()=>projectReferenceDialog.close();
  projectReferenceDialog.onclose=()=>{
    document.querySelector('[data-reference-library="'+projectReferenceTarget+'"]')?.focus();
    projectReferenceTarget='';
  };
  projectReferenceDialog.oncancel=event=>{if(projectReferenceBusy)event.preventDefault();};
  function renderProjectReferenceAssets(){
    projectReferenceList.replaceChildren();
    const query=projectReferenceSearch.value.trim().toLowerCase();
    const matches=projectReferenceAssets.filter(asset=>[asset.type,asset.name,...(asset.aliases||[])]
      .join(' ').toLowerCase().includes(query));
    if(!matches.length)projectReferenceList.append(el('p',query?'没有匹配的资产，请换个关键词。':'没有可添加的图片，请先在资产页保存所需图片。'));
    for(const asset of matches){
      const choice=button(''),thumbnail=el('img');
      thumbnail.alt='';thumbnail.loading='lazy';thumbnail.src=asset.image_url;
      thumbnail.style.cssText='width:44px;height:44px;object-fit:cover;border-radius:4px';
      choice.style.cssText='display:flex;align-items:center;gap:10px;text-align:left;white-space:normal';
      choice.append(thumbnail,el('span',`添加 ${asset.type} · ${asset.name}`));
      choice.onclick=()=>addProjectReferenceAsset(asset.id);
      projectReferenceList.append(choice);
    }
  }
  projectReferenceSearch.oninput=renderProjectReferenceAssets;
  async function openProjectReferenceLibrary(item){
    if(projectReferenceDialog.open)return;
    const read=++projectReferenceRead;
    projectReferenceTarget=item.id;
    projectReferenceAssets=[];projectReferenceList.replaceChildren();
    projectReferenceTitle.textContent='从资产库添加 · '+item.name;
    projectReferenceSearch.value='';projectReferenceSearch.disabled=true;
    projectReferenceStatus.textContent='正在读取本项目资产…';
    projectReferenceDialog.showModal();
    try{
      const assets=await request('/api/extracted-assets',undefined,false,'POST',15000);
      if(!projectReferenceDialog.open||read!==projectReferenceRead)return;
      if(!Array.isArray(assets))throw new Error('资产列表格式异常。');
      const manifest=manifests.get(item.id);
      projectReferenceAssets=assets.filter(asset=>projectReferenceAsset(asset)&&manifest&&!hasProjectReference(manifest,asset));
      projectReferenceStatus.textContent=waitingReferenceTask(item)?'保存后会退出当前等待，需要重新生成本站位。':'';
      renderProjectReferenceAssets();
      projectReferenceSearch.disabled=false;projectReferenceSearch.focus();
    }catch(error){if(projectReferenceDialog.open&&read===projectReferenceRead)projectReferenceStatus.textContent=error.message;}
  }
  async function addProjectReferenceAsset(projectAssetId){
    if(projectReferenceBusy)return;
    const id=projectReferenceTarget;
    projectReferenceBusy=true;projectReferenceClose.disabled=true;projectReferenceSearch.disabled=true;
    projectReferenceList.inert=true;projectReferenceStatus.textContent='正在保存参考图…';
    try{
      const saved=await uploadStationReference(id,null,projectAssetId);
      if(!saved){
        projectReferenceStatus.textContent=referenceManager(id).error||'请关闭窗口并重新读取参考图。';
        return;
      }
      projectReferenceDialog.close();
    }finally{
      projectReferenceBusy=false;projectReferenceClose.disabled=false;projectReferenceSearch.disabled=false;
      projectReferenceList.inert=false;
    }
  }

  // 延续上一张：保存引用关系（持久化在站位资产上，刷新/换设备后仍保留）。
  async function saveContinuity(id,payload){
    const state=referenceManager(id);
    if(state.busy)return;
    state.busy='saving';state.error='';render();
    try{
      const data=await request('/api/extracted-assets/'+encodeURIComponent(id)+'/station-continuity',payload);
      if(data.station_manifest)manifests.set(id,data.station_manifest);
      const current=items.find(a=>a.id===id);
      if(current&&data.asset)Object.assign(current,data.asset);
      state.message=payload&&payload.refs&&payload.refs.length?'已应用延续参考：'+payload.refs.length+' 张站位图。':'已关闭延续，只使用资产图。';
    }catch(error){state.error=error.message;}
    finally{state.busy='';render();}
  }
  async function applyContinuityEpisode(item){
    try{
      const data=await request('/api/extracted-assets/station-continuity/apply-episode',
        {episode:managerEpisode==null?undefined:managerEpisode,only_unconfirmed:true});
      notice.textContent='已为本集 '+data.applied+' 张站位应用「延续上一张」（跳过 '+data.skipped+' 张已有设置或没有同场景候选的站位）。';
      await load(true);
    }catch(error){notice.textContent=error.message;}
  }
  // 「重复面孔」检测结论 + 特例开关（只读展示，操作只写检测标记，不动图片）。
  function renderFaceSection(item){
    const box=el('section');
    box.style.cssText='margin:10px 0;padding:10px 12px;border:1px solid var(--line,#777);border-radius:8px';
    const fc=item&&item.face_check&&typeof item.face_check==='object'?item.face_check:null;
    const manual=!!(fc&&fc.manual_ok),status=fc?String(fc.status||'not_checked'):'not_checked';
    const label=manual?'已核对通过':status==='ok'?'检测通过':status==='suspected_duplicate'?'疑似重复面孔':status==='count_mismatch'?'人数不符':'未检测';
    const color=(manual||status==='ok')?'#34d399':(status==='suspected_duplicate'||status==='count_mismatch')?'#f87171':'#94a3b8';
    const head=el('p','面孔检测：'+label+(item?.allow_station_twins===true?'（本镜已允许特例）':''));
    head.style.cssText='margin:0 0 4px;color:'+color+';font-weight:600';
    box.append(head);
    const reasons=fc&&Array.isArray(fc.reasons)?fc.reasons.filter(Boolean):[];
    if(reasons.length)box.append(el('p',reasons.join('；')));
    box.append(el('p','同一张图里不同人物会自动区分面孔；检测到重复会标记提醒（AI 粗略检测，仅供参考）。'));
    const row=el('div');row.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
    const hasImage=!!(item&&(item.image_url||item.remote_image_url));
    if(hasImage){
      const check=button(status==='not_checked'?'检测面孔':'重新检测');
      check.onclick=async()=>{check.disabled=true;check.textContent='检测中…';
        try{await request('/api/extracted-assets/'+encodeURIComponent(item.id)+'/station-face-check/run',{});
          check.textContent='检测完成';await load(true);}catch(error){check.disabled=false;check.textContent='检测失败，重试';check.title=error.message;}};
      row.append(check);
    }
    if(item&&item.face_blocked){
      const regen=button('强化区分重新生成');
      regen.onclick=()=>{const ok=globalThis.confirm?.('只重新生成这一张站位图，并附加更强的「人物区分」描述。\n\n资产图生成不扣用户积分（通道费用由平台承担）。\n\n继续？');
        if(!ok)return;
        regen.disabled=true;regen.textContent='提交中…';
        void (async()=>{try{
          await request('/api/extracted-assets/'+encodeURIComponent(item.id)+'/station-enhance-distinction',{enabled:true});
          const data=await request('/api/extracted-assets/'+encodeURIComponent(item.id)+'?station_manifest=1');
          const manifest=data.station_manifest;
          if(!manifest)throw new Error('请先重新拆镜并标注站位');
          const body={id:item.id,submission_id:submissionId(),project_id:project,image_prompt:manifest.prompt,ref_urls:stationRefUrls(manifest),asset_name:item.name,asset_type:'人物站位'};
          await request('/api/generate-asset-image',body);
          await load(true);
        }catch(error){regen.disabled=false;regen.textContent='强化区分重新生成';globalThis.alert?.('重新生成失败：'+error.message);}})();};
      row.append(regen);
      const manualOk=button('标记已核对');
      manualOk.onclick=()=>{if(!globalThis.confirm?.('确认你已人工核对：画面里不同人物是不同的人、同一人物只出现一次？'))return;
        void (async()=>{try{await request('/api/extracted-assets/'+encodeURIComponent(item.id)+'/station-face-check/manual-ok',{});await load(true);}catch(error){globalThis.alert?.('标记失败：'+error.message);}})();};
      row.append(manualOk);
    }
    const twinLabel=el('label');twinLabel.style.cssText='display:flex;align-items:center;gap:4px';
    const twin=el('input');twin.type='checkbox';twin.checked=!!(item&&item.allow_station_twins===true);
    twin.onchange=()=>{void (async()=>{try{await request('/api/extracted-assets/'+encodeURIComponent(item.id)+'/station-twin-exception',{enabled:twin.checked});await load(true);}catch(error){twin.checked=!twin.checked;globalThis.alert?.('设置失败：'+error.message);}})();};
    twinLabel.append(twin,el('span','本镜允许特例（双胞胎/分身）'));
    row.append(twinLabel);
    box.append(row);
    return box;
  }
  function renderReferences(detail,item,m){
    detail.replaceChildren();
    const state=referenceManagers.get(item.id),busy=!!state?.busy,limit=state?.limit||9;
    detail.setAttribute('aria-busy',String(busy));
    if(state?.message){const status=el('p',state.message);status.setAttribute('role','status');detail.append(status);}
    if(state?.error){
      const error=el('p',state.error),retry=button('重试读取参考图');error.setAttribute('role','alert');retry.disabled=busy;retry.onclick=()=>loadReferences(item.id);detail.append(error,retry);
      if(state?.pendingEdit?.retryReady&&!state.pendingEdit.confirmed){
        const save=button('重试保存');save.disabled=busy||!referencesEditable(item);save.onclick=()=>saveReferences(item.id,'',true);detail.append(save);
      }
    }
    if(!m)return;
    detail.append(renderFaceSection(item));
    const selected=new Set((m.refs||[]).map(r=>r.name));
    if(m.incidental_characters?.length)detail.append(el('p','低频配角（1–2 个镜头，无需独立参考图）：'+m.incidental_characters.join('、')));
    detail.append(el('p',m.reference_mode==='manual'?'已手动调整参考图；提示词编号随选择更新。':'提示词和参考图按当前设置提交。'));
    detail.append(el('p','已选择 '+selected.size+' / '+limit+' 张参考图；移除只影响本站位，不删除资产。'));
    const addProjectReference=button('从资产库添加');
    addProjectReference.dataset.referenceLibrary=item.id;
    addProjectReference.disabled=busy||state?.needsReload||!referencesEditable(item);
    addProjectReference.onclick=()=>openProjectReferenceLibrary(item);
    detail.append(addProjectReference);
    const available=m.available_refs||m.refs||[];
    const known=new Set(available.map(r=>r.name));
    const unresolved=[...new Set([...(m.unresolved_refs||m.missing||[]),...(m.unknown||[]),...(m.excluded_refs||[])])].filter(name=>!known.has(name));
    for(const ref of [...available,...unresolved.map(name=>({name,unresolved:true}))]){
      const row=el('div'),used=selected.has(ref.name),omitted=(m.excluded_refs||[]).includes(ref.name),toggle=button(ref.unresolved?(omitted?'恢复补齐':'本次不使用'):(used?'移除':'恢复'));
      row.append(el('span',(ref.unresolved?(omitted?'本次不使用：':'待补齐：'):used?'文件'+((m.refs||[]).findIndex(r=>r.name===ref.name)+1)+'：':'未使用：')+(ref.label||ref.name)+' '),toggle);
      toggle.disabled=busy||state?.needsReload||!referencesEditable(item)||(!ref.unresolved&&!used&&!omitted);
      if(!ref.unresolved&&!used&&!omitted)toggle.textContent='自动省略';
      // 延续引用由下方「延续上一张」区块统一管理（勾选/取消/排序），这里不做移除。
      if(ref.continuity){toggle.textContent='在下方调整';toggle.disabled=true;toggle.title='延续引用请在「延续上一张」区块里勾选或取消';}
      toggle.onclick=()=>saveReferences(item.id,ref.name);
      detail.append(row);
    }
    const count=Math.max(Number(m.reference_count)||0,(m.ref_urls||m.refs||[]).length+(m.waiting?1:0));
    if(count>limit)detail.append(el('p','含待生成前张共 '+count+' 张，超过 '+limit+' 张，请移除多余参考图后生成。'));
    else detail.append(el('p',stationReferencesNeedPreparation(m)?'待补齐：'+[...(m.missing||[]),...(m.unknown||[])].join('、'):m.waiting?'等待'+(m.continuity?.predecessor_name||'前张站位')+'完成；可先加入后台，已预留一个参考位。':'参考图已就绪，生成时按上述编号发送。'));
    if(Array.isArray(m.dropped_refs)&&m.dropped_refs.length)detail.append(el('p','超出参考图上限，已自动舍弃：'+m.dropped_refs.join('、')+'（保留顺序：人物主版 > 场景锚点 > 上一张站位图 > 道具）。'));
    detail.append(renderContinuitySection(item,m));
  }
  // 「延续上一张」区块：候选卡片（缩略图 + 共享要素）、勾选启用、一键全集应用、依赖与漂移提示。
  function renderContinuitySection(item,m){
    const c=m&&m.continuity;
    const box=el('section');
    box.style.cssText='margin:10px 0;padding:12px;border:1px solid var(--line,#777);border-radius:8px';
    const title=el('h3','延续上一张同场景站位图');
    title.style.cssText='margin:0 0 6px;font-size:15px';
    box.append(title);
    if(!c){
      box.append(el('p','本站位暂无可延续的站位图候选。'));
      return box;
    }
    const editable=referencesEditable(item),busy=!!referenceManagers.get(item.id)?.busy;
    const anchorId=String(c.anchor?.id||''),prevId=String(c.previous?.id||'');
    const applied=new Set((c.applied||[]).map(r=>String(r.station_id)));
    const enabled=c.enabled!==false,confirmed=!!c.confirmed;
    const toggle=el('input');
    toggle.type='checkbox';toggle.id='stationContinuityToggle-'+item.id;
    toggle.checked=enabled&&confirmed;toggle.disabled=busy||!editable;
    const toggleLabel=el('label','启用延续（默认锚点 + 上一张）');toggleLabel.htmlFor=toggle.id;
    const head=el('div');head.style.cssText='display:flex;align-items:center;gap:8px;margin:4px 0 8px';
    head.append(toggle,toggleLabel);
    box.append(head);
    const candidates=Array.isArray(c.candidates)?c.candidates:[];
    const list=el('div');
    list.style.cssText='display:grid;gap:8px';
    const refsFromChecks=()=>{
      const picked=[];
      list.querySelectorAll('input[type=checkbox]').forEach(node=>{if(node.checked)picked.push(String(node.value));});
      return picked.map((id,index)=>({station_id:id,role:(anchorId&&id===anchorId)?'anchor':'previous',order:index+1}));
    };
    const commit=()=>saveContinuity(item.id,{enabled:true,confirmed:true,refs:refsFromChecks()});
    for(const cand of candidates){
      const card=el('label');
      card.style.cssText='display:flex;gap:10px;align-items:flex-start;padding:6px;border:1px solid var(--line,#666);border-radius:8px';
      const check=el('input');check.type='checkbox';check.value=String(cand.id);
      check.checked=applied.has(String(cand.id))||(!confirmed&&!!cand.recommended);
      check.disabled=busy||!editable;
      check.setAttribute('aria-label','引用 '+cand.name);
      check.onchange=()=>{toggle.checked=true;commit();};
      const thumb=el('img');thumb.alt='';thumb.loading='lazy';
      thumb.src=cand.image_url+(cand.image_url.includes('?')?'&':'?')+'preview=256';
      thumb.style.cssText='width:64px;height:40px;object-fit:cover;border-radius:4px';
      const info=el('span',(cand.name||'站位图')+(cand.same_scene?' · 同场景':'')+(cand.shared&&cand.shared.length?' · '+cand.shared.join(' / '):''));
      info.style.cssText='font-size:12px;line-height:1.5';
      card.append(check,thumb,info);
      card.title=cand.recommended?'推荐延续（同场景最近一张/锚点）':'可选延续';
      list.append(card);
    }
    if(!candidates.length)box.append(el('p',c.reason||'本集还没有同一场景的已完成站位图。'));
    else box.append(list);
    toggle.onchange=()=>{
      if(toggle.checked)commit();
      else saveContinuity(item.id,{enabled:false,confirmed:false,refs:[]});
    };
    if(c.waiting)box.append(el('p','等待「'+c.waiting.name+'」完成后自动继续；可先加入后台。'));
    if(c.failed)box.append(el('p','上一张站位图「'+c.failed.name+'」失败，无法延续；可改用资产图作为参考，或先重试前一张。'));
    if(c.upstream_updated)box.append(el('p','上游站位图已更新，建议重新生成本张（不会自动覆盖当前图片）。'));
    if(c.chain_warning)box.append(el('p',c.chain_warning));
    else if((c.applied||[]).length>2)box.append(el('p','引用链过长可能偏离，建议只保留「锚点 + 上一张」。'));
    if(c.reason&&candidates.length)box.append(el('p',c.reason));
    const applyAll=button('一键全集应用');
    applyAll.disabled=busy||!editable;
    applyAll.title='为本集所有未设置的站位应用「锚点 + 上一张」';
    applyAll.onclick=()=>applyContinuityEpisode(item);
    box.append(applyAll);
    return box;
  }
  // Keep the editor outside the refreshed grid so polling never erases a draft.
  const editor=el('dialog');editor.setAttribute('aria-label','修改站位图');
  editor.style.cssText='box-sizing:border-box;width:min(960px,94vw);max-height:90vh;overflow:auto;padding:24px;background:var(--panel,#171813);color:var(--text,#eee);border:1px solid var(--line,#777);border-radius:12px';
  document.body.append(editor);
  let editing=null,allAssets=[],editBusy=false,revisionSubmission=null,revisionFeedback=null;
  const editTitle=el('h2'),editClose=button('关闭'),editStatus=el('p');editStatus.setAttribute('role','status');
  const original=el('img');original.alt='当前站位图';original.style.cssText='width:100%;max-height:320px;object-fit:contain';bindImagePreview(original,()=>original.src);
  const correction=el('textarea');correction.id='stationCorrectionText';correction.rows=4;correction.maxLength=4000;
  correction.placeholder='例如：把左侧穿黑衣的人换成王二牛，使用下方选中的王二牛参考图；保持其他人物、位置和背景。';
  correction.style.cssText='display:block;box-sizing:border-box;width:100%;padding:12px;font:inherit;color:inherit;background:var(--panel,#222);border:1px solid var(--line,#777);border-radius:8px';
  const correctionLabel=el('label','你想怎么修改？');correctionLabel.htmlFor=correction.id;
  const characterList=el('div');characterList.style.cssText='max-height:200px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px';
  const characterSearch=el('input');characterSearch.type='search';characterSearch.placeholder='搜索人物名称';characterSearch.setAttribute('aria-label','搜索人物参考图');
  characterSearch.oninput=()=>{for(const row of characterList.children)row.hidden=!row.textContent.toLowerCase().includes(characterSearch.value.trim().toLowerCase());};
  const createRevision=button('生成修正版（按生图规则计费）'),uploadRevision=button('上传修正版'),versions=el('div');
  const uploadInput=el('input');uploadInput.type='file';uploadInput.accept='image/png,image/jpeg,image/webp';uploadInput.hidden=true;
  editor.append(editTitle,editClose,el('p','当前图'),original,correctionLabel,correction,
    el('p','在原图基础上修改。其他区域仍可能变化，请对比确认后采用；关闭窗口不会取消已提交任务。'),
    el('h3','人物资产参考图（已勾选本站位人物，可手动调整）'),characterSearch,characterList,createRevision,uploadRevision,uploadInput,editStatus,el('h3','修订版本'),versions);
  for(const b of [editClose,createRevision,uploadRevision])b.style.minHeight='44px';
  editClose.onclick=()=>editor.close();
  editor.addEventListener('close',()=>{editing=null;revisionSubmission=null;revisionFeedback=null;editBusy=false;});
  function paintRevisions(){
    if(!editing)return;
    const current=items.find(a=>a.id===editing.id)||editing;
    const task=current.station_revision_task;
    if(revisionFeedback&&revisionFeedback.taskId!==(task?.id||''))revisionFeedback=null;
    const busy=editBusy||uploading.has(current.id)||referencesLocked(current)||revisionActive(task);
    createRevision.disabled=!!busy;uploadRevision.disabled=!!busy;
    const progress=revisionProgress(task);
    if(!editBusy&&revisionFeedback)editStatus.textContent=revisionFeedback.message;
    else if(!editBusy&&progress)editStatus.textContent=progress.label+'。'+progress.message;
    const signature=JSON.stringify([current.station_revisions,current.asset_id,busy]);
    if(versions.dataset.signature===signature)return;
    versions.dataset.signature=signature;versions.replaceChildren();
    const candidates=current.station_revisions||[];
    if(!candidates.length){versions.append(el('p','修正版生成后会显示在这里，采用前不会替换当前图。'));return;}
    for(const version of [...candidates].reverse()){
      const card=el('section');card.dataset.stationId=current.id;card.style.cssText='margin:16px 0;padding:12px;border:1px solid var(--line,#777);border-radius:8px';
      const preview=el('img');preview.src=version.image_url;preview.alt=version.correction||'修订版本';preview.loading='lazy';preview.style.cssText='width:100%;max-height:360px;object-fit:contain';
      const use=button(current.asset_id===version.asset_id?'当前使用':'采用此版本');use.disabled=!!busy||current.asset_id===version.asset_id;use.style.minHeight='44px';
      use.onclick=async()=>{
        const target=editing;
        if(!target||referencesLocked(target))return;
        revisionFeedback=null;use.disabled=true;
        try{
          await request('/api/extracted-assets/'+encodeURIComponent(target.id)+'/adopt-station-revision',
            {asset_id:version.asset_id,expected_image_url:target.image_url});
          if(editing!==target||!editor.open)return;
          Object.assign(target,{image_url:version.image_url,asset_id:version.asset_id});original.src=version.image_url;
          await load();
          if(editing!==target||!editor.open)return;
          revisionFeedback={taskId:task?.id||'',message:'已采用此版本，旧版保留在修订版本中，可随时切回。'};editStatus.textContent=revisionFeedback.message;
        }catch(e){if(editing===target&&editor.open){revisionFeedback={taskId:task?.id||'',message:e.message};editStatus.textContent=revisionFeedback.message;use.disabled=false;}}
      };
      bindImagePreview(preview,version.image_url);card.append(preview,el('p',version.correction||'修订版本'),use);versions.append(card);
    }
  }
  async function openEditor(item){
    if(referencesLocked(item)){notice.textContent='请先完成参考图保存或重新读取核对，再修改图片。';return;}
    const limit=stationReferenceLimit(await referenceUploadModel());
    editing={...item};revisionSubmission=null;revisionFeedback=null;editBusy=false;correction.value='';characterSearch.value='';editTitle.textContent='修改这张图 · '+item.name;
    original.src=item.image_url;editStatus.textContent='';versions.dataset.signature='';characterList.replaceChildren();
    const wanted=new Set(item.ref_characters||[]);
    for(const character of allAssets.filter(a=>a.type==='人物'&&a.image_url&&!a.obsolete)){
      const label=el('label');label.style.cssText='display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer';
      const check=el('input');check.type='checkbox';check.value=character.id;
      check.checked=[character.name,...(Array.isArray(character.aliases)?character.aliases:[])].some(name=>wanted.has(name));
      check.onchange=()=>{const count=characterList.querySelectorAll('input:checked').length;editStatus.textContent='当前站位图 1 张＋人物资产 '+count+' 张'+(count>=limit?'，超过 '+limit+' 张，请自行取消多余人物图。':'，按勾选结果提交。');};
      const thumbnail=el('img');thumbnail.src=character.image_url;thumbnail.alt='';thumbnail.loading='lazy';thumbnail.style.cssText='width:44px;height:44px;object-fit:contain';
      label.append(check,thumbnail,el('span',character.name));characterList.append(label);
    }
    if(!characterList.children.length)characterList.append(el('p','暂无可用人物图，可以先只填写修改要求。'));
    const count=characterList.querySelectorAll('input:checked').length;
    editStatus.textContent='当前站位图 1 张＋人物资产 '+count+' 张'+(count>=limit?'，超过 '+limit+' 张，请自行取消多余人物图。':count?'，已按本站位人物勾选。':'；未选择人物图时，只能依据旧图修改。');
    paintRevisions();editor.showModal();correction.focus();
  }
  createRevision.onclick=async()=>{
    if(!editing||editBusy||referencesLocked(editing))return;
    const target=editing,taskId=(items.find(a=>a.id===target.id)||target).station_revision_task?.id||'';
    let sent=false;
    editBusy=true;revisionFeedback=null;paintRevisions();editStatus.textContent='正在核对修正版设置，请稍候。';
    try{
      if(!correction.value.trim()){correction.focus();throw new Error('请先填写修改要求。');}
      const body={id:target.id,station_revision:true,base_image_url:target.image_url,correction:correction.value.trim(),
        character_ids:[...characterList.querySelectorAll('input:checked')].map(n=>n.value)};
      const imageModel=await selectedStationImageModel();
      if(editing!==target||!editor.open||referencesLocked(target))return;
      if(imageModel)body.image_model=imageModel;
      const limit=stationReferenceLimit(imageModel);
      if(body.character_ids.length>=limit)throw new Error('当前站位图加人物参考图超过 '+limit+' 张，请自行取消多余参考图后提交。');
      const fingerprint=JSON.stringify(body);
      if(!revisionSubmission||revisionSubmission.fingerprint!==fingerprint)revisionSubmission={fingerprint,id:submissionId()};
      body.submission_id=revisionSubmission.id;
      editStatus.textContent='正在提交修正版，请勿重复点击。';sent=true;
      await request('/api/generate-asset-image',body);
      if(editing!==target||!editor.open)return;
      revisionFeedback={taskId,message:'修正版任务已提交，关闭窗口后仍会继续；完成后请回来对比采用。'};
      editStatus.textContent=revisionFeedback.message;await load();
    }catch(e){
      if(editing===target&&editor.open){revisionFeedback={taskId,message:e.message+(sent?'；可用相同修改要求再次提交核对，避免重复任务。':'')};editStatus.textContent=revisionFeedback.message;}
    }
    finally{if(editing===target){editBusy=false;paintRevisions();}}
  };
  uploadRevision.onclick=()=>uploadInput.click();
  uploadInput.onchange=async()=>{
    const file=uploadInput.files[0];if(!file||!editing)return;
    if(referencesLocked(editing)){editStatus.textContent='请先完成参考图保存或重新读取核对，再上传图片。';return;}
    const target=editing,taskId=(items.find(a=>a.id===target.id)||target).station_revision_task?.id||'';
    revisionFeedback=null;
    if(file.size>30*1024*1024){editStatus.textContent='图片最大 30MB';return;}
    const form=new FormData();form.append('file',file);form.append('station_revision','1');form.append('base_image_url',target.image_url);
    editBusy=true;paintRevisions();editStatus.textContent='正在上传修正版…';
    try{const response=await fetch(url('/api/upload-asset-image/'+encodeURIComponent(target.id)),{method:'POST',credentials:'same-origin',body:form});
      const result=await response.json();if(!response.ok||result.ok===false)throw new Error(result.error||'上传失败');
      if(editing!==target||!editor.open)return;
      await load();
      if(editing!==target||!editor.open)return;
      revisionFeedback={taskId,message:'已上传，确认效果后点击采用此版本。'};editStatus.textContent=revisionFeedback.message;
    }catch(e){if(editing===target&&editor.open){revisionFeedback={taskId,message:e.message};editStatus.textContent=revisionFeedback.message;}}
    finally{if(editing===target){editBusy=false;uploadInput.value='';paintRevisions();}}
  };

  // Keep the picker outside the polling grid and retain its station identity.
  const stationUploadInput=el('input');stationUploadInput.type='file';stationUploadInput.accept='image/png,image/jpeg,image/webp';stationUploadInput.hidden=true;
  dialog.append(stationUploadInput);
  let uploadTargetId='';
  function chooseStationUpload(item){
    if(active(item)||referencesLocked(item))return;
    uploadTargetId=item.id;stationUploadInput.value='';stationUploadInput.click();
  }
  stationUploadInput.oncancel=()=>{uploadTargetId='';stationUploadInput.value='';};
  stationUploadInput.onchange=async()=>{
    const file=stationUploadInput.files?.[0],id=uploadTargetId;
    uploadTargetId='';stationUploadInput.value='';
    if(!file||!id)return;
    const item=items.find(a=>a.id===id);
    if(!item){notice.textContent='站位已更新，请刷新后重新选择图片。';return;}
    if(active(item)||referencesLocked(item)){notice.textContent=item.name+'：请先完成当前任务或参考图保存核对，再上传。';return;}
    const error=!['image/png','image/jpeg','image/webp'].includes(file.type)?'请选择 PNG、JPG 或 WebP 图片。':file.size>30*1024*1024?'图片最大 30MB。':'';
    if(error){notice.textContent=item.name+'：'+error;return;}
    const form=new FormData();form.append('file',file);
    uploading.add(id);messages.set(id,'正在上传资产图片…');render();paintRevisions();
    try{
      const response=await fetch(url('/api/upload-asset-image/'+encodeURIComponent(id)),{method:'POST',credentials:'same-origin',body:form});
      const result=await response.json();
      if(!response.ok||result.ok===false)throw new Error(result.error||result.message||'上传失败，请重试。');
      if(!result.image_url)throw new Error('图片上传结果异常，请刷新核对。');
      const patch={image_url:result.image_url,asset_id:result.asset_id,status:'done',task_phase:'completed',task_progress:100,task_error:'',task_message:'图片已上传并保存到资产库'};
      Object.assign(item,patch);
      const current=items.find(a=>a.id===id);if(current&&current!==item)Object.assign(current,patch);
      submissionErrors.delete(id);submissionBaselines.delete(id);uncertain.delete(id);referenceChecks.delete(id);
      manifests.clear();messages.delete(id);
      if(editing?.id===id){Object.assign(editing,patch);original.src=result.image_url;}
      notice.textContent=item.name+'：图片已上传并保存，将用于后续分镜参考。';
      await load(true);
    }catch(e){
      const message=e instanceof TypeError?'上传连接中断，请刷新核对图片后重试。':e.message||'上传失败，请重试。';
      messages.set(id,message);notice.textContent=item.name+'：'+message;
    }finally{uploading.delete(id);stationUploadInput.value='';render();paintRevisions();}
  };

  function compareStationOrder(a,b){
    const rank=item=>{
      const name=String((item&&item.name)||'').normalize('NFKC').trim();
      const match=name.match(/^(?:(?:站位图|人物站位)[ _-]+)?第\s*(\d+)\s*集\s*[-_·]?\s*站位(?:图)?\s*(\d+)/iu);
      const finite=v=>Number.isFinite(Number(v))?Number(v):Number.MAX_SAFE_INTEGER;
      const episodes=(Array.isArray(item&&item.episodes)?item.episodes:[]).map(v=>Number(String(v).replace(/^E/i,''))).filter(n=>Number.isFinite(n)&&n>0);
      const episode=match?Number(match[1]):episodes.length?Math.min(...episodes):Number.MAX_SAFE_INTEGER;
      const station=match?Number(match[2]):finite(item&&item.station_num);
      return [episode,station];
    };
    const left=rank(a),right=rank(b);
    return left[0]-right[0]||left[1]-right[1]||String((a&&a.name)||'').localeCompare(String((b&&b.name)||''),'zh-CN',{numeric:true});
  }
  const cancelledStationJobs=new Map(), stationCancelStates=new Map(), stationCancelsInFlight=new Set();
  let stationControlLoader;
  function stationGenerationControl(){
    if(window.DreammanGenerationControl)return Promise.resolve(window.DreammanGenerationControl);
    if(!stationControlLoader)stationControlLoader=new Promise(resolve=>{
      const script=el('script');script.src='/workflow/generation-control.js?v=20261121-cancel-retry1';
      script.onload=()=>resolve(window.DreammanGenerationControl);
      script.onerror=()=>{script.remove();stationControlLoader=null;resolve(null)};
      document.head.append(script);
    });
    return stationControlLoader;
  }
  function settleStationGeneration(item,id){
    cancelledStationJobs.set(item.id,id);stationCancelStates.delete(id);
    Object.assign(item,{status:'cancelled',task_id:'',task_phase:'cancelled',task_progress:0,
      task_error:'',task_message:'已取消，可以重新生成'});
    pending.delete(item.id);uncertain.delete(item.id);submissionErrors.delete(item.id);
  }
  async function refreshStationCancelStates(){
    const candidates=items.filter(item=>item.task_id&&serverActive(item)&&
      (['queued','pending','submitting','retry_wait','confirmation','verification_required','submission_unknown'].includes(item.task_phase)||referenceSubmissionUnknown(item)));
    if(!candidates.length)return;
    const control=await stationGenerationControl();
    if(!control)return;
    for(let i=0;i<candidates.length;i+=4)await Promise.all(candidates.slice(i,i+4).map(async item=>{
      const id=item.task_id;
      if(!control.webJob(id)||stationCancelsInFlight.has(id))return;
      const state=await control.read(id,project).catch(()=>null);
      if(!state||item.task_id!==id||!items.includes(item))return;
      if(state.status==='cancelled'){settleStationGeneration(item,id);return}
      if(state.can_cancel_generation===true)stationCancelStates.set(id,item.id);
      else stationCancelStates.delete(id);
    }));
  }
  async function cancelStationGeneration(item){
    const id=item.task_id;
    if(stationCancelStates.get(id)!==item.id||stationCancelsInFlight.has(id)||
      !confirm('取消这张站位图的生成吗？现有图片和参考素材会保留。'))return;
    stationCancelsInFlight.add(id);render();
    try{
      await window.DreammanGenerationControl.cancel(id,project,{assetId:item.id});
      const current=items.find(candidate=>candidate.id===item.id);
      if(current?.task_id===id)settleStationGeneration(current,id);
    }catch(error){notice.textContent=item.name+'：取消未确认。'+error.message;}
    finally{stationCancelsInFlight.delete(id);render();}
  }

  // 阶段文案：任务真实阶段优先，资产状态兜底，未知状态不再直接显示英文枚举。
  const STATION_PHASE_LABELS={waiting_previous:'等待前张站位',waiting_base:'等待主版',blocked_previous:'前张需要处理',verification_required:'原任务待核对',queued:'排队中',pending:'待生成',submitting:'提交中',generating:'生成中',processing:'生成中',saving:'保存图片',registering:'关联项目',completed:'已完成',done:'已完成',failed:'生成失败',cancelled:'已取消',idle:'待生成'};
  const stationPhaseLabel=item=>STATION_PHASE_LABELS[item?.task_phase]||STATION_PHASE_LABELS[item?.status]||'待生成';
  // 进行中的站位图用一个批量状态接口统一轮询：页面可见 3 秒，切到后台降频到 15 秒（不停止），
  // 回到前台立即补一次。服务端已自行结算，这里只负责把结果刷新到界面，不参与回写。
  let statusTimer=null,statusRunning=false;
  const stationBusy=item=>!!item&&(serverActive(item)||
    ['queued','pending','submitting','generating','processing','waiting_base','waiting_previous','blocked_previous','verification_required'].includes(String(item.task_phase||''))||
    ['generating','queued','pending','waiting_base','waiting_previous'].includes(String(item.status||'')));
  function scheduleStatusPoll(ms){clearTimeout(statusTimer);statusTimer=setTimeout(()=>{void pollStationStatus();},ms);}
  async function pollStationStatus(){
    if(statusRunning)return;
    if(!isOpen()){clearTimeout(statusTimer);statusTimer=null;return;}
    const ids=items.filter(a=>!pending.has(a.id)&&!uncertain.has(a.id)&&!uploading.has(a.id)&&stationBusy(a)).map(a=>a.id);
    if(!ids.length){scheduleStatusPoll(document.hidden?15000:4000);return;}
    statusRunning=true;
    try{
      const data=await request('/api/extracted-assets/station-status',{ids:ids.slice(0,200)});
      let changed=false;
      for(const t of (data.tasks||[])){
        const item=items.find(a=>a.id===t.id);if(!item)continue;
        const next={status:t.status||item.status,task_phase:t.task_phase||'',task_id:t.task_id||'',
          task_progress:t.task_progress,task_message:t.task_message||'',task_error:t.task_error||'',
          image_url:t.image_url||item.image_url,continuity_upstream_updated:!!t.continuity_upstream_updated};
        for(const key of Object.keys(next)){
          if(JSON.stringify(item[key])!==JSON.stringify(next[key])){item[key]=next[key];changed=true;}
        }
        if(t.has_image&&['done','completed'].includes(String(t.status))){
          messages.delete(t.id);submissionErrors.delete(t.id);uncertain.delete(t.id);referenceChecks.delete(t.id);
        }
      }
      if(changed)render();
    }catch{/* 网络抖动时保留现有状态，下一次继续；不做任何提交或回写 */}
    finally{statusRunning=false;scheduleStatusPoll(document.hidden?15000:3000);}
  }
  function render(){
    if(imageViewer?.modal.open){deferredRender=true;return;}
    const restoreScroll=preserveScroll(grid);
    const fragment=document.createDocumentFragment();
    const visible=stationItems(managerEpisode);
    const resuming=savedBatch&&!savedBatch.finished;
    concurrencyInput.disabled=batching;
    modelSelect.disabled=batching||!stationModels.some(stationModelReady);
    generateAll.textContent=batching?'正在加入后台队列…':managerEpisode==null
      ?(resuming?'继续提交站位图批次':'生成未完成站位图'):(resuming?'继续提交本集站位图':'生成本集站位图');
    const batchModel=resuming&&savedBatch.image_model;
    const gateTip=stationAssetGate();
    generateAll.title=gateTip||(batchModel?'继续使用本批次的 '+(stationModels.find(model=>model.id===batchModel)?.label||batchModel):'');
    generateAll.disabled=batching||loading||!!gateTip||!visible.some(a=>!active(a)&&!referencesLocked(a)&&!completedImage(a));
    if(!visible.length){
      grid.replaceChildren(el('p',managerEpisode==null
        ?'本项目暂无站位。可以先上传旧站位图。完成分镜后，用“站位规划与质检”建立站位，再选择图片绑定。'
        :managerEpisode===0?'本集暂无可生成的站位图。':'本集暂无已规划的站位。请先在“站位规划与质检”中规划本集站位。'));
      restoreScroll();return;
    }
    for(const item of visible){
      const card=el('section');card.dataset.stationId=item.id;card.style.cssText='min-width:0;box-sizing:border-box;overflow-wrap:anywhere;padding:16px;border:1px solid var(--line,#aaa);border-radius:10px';card.append(el('h3',item.name));
      if(item.image_url){const img=el('img');img.loading='lazy';img.decoding='async';img.src=item.image_url+(item.image_url.includes('?')?'&':'?')+'preview=512';img.alt=item.name;img.style.cssText='width:100%;aspect-ratio:16/9;object-fit:contain';bindImagePreview(img,item.image_url);card.append(img);}
      const uploadingImage=uploading.has(item.id),submitting=pending.has(item.id), checking=uncertain.has(item.id), submissionError=uploadingImage?null:submissionErrors.get(item.id);
      const localActivity=uploadingImage||submitting||checking||!!submissionError;
      const revisionTask=item.station_revision_task;
      const revision=revisionActive(revisionTask)||(!localActivity&&!serverActive(item)&&item.status!=='failed')
        ?revisionProgress(revisionTask):null;
      const status=el('p',revision?(revision.id?'修正版任务编号 '+revision.id:revision.label)
        :messages.get(item.id)||submissionError?.message||(checking?'提交结果待核对，已锁定重复提交':active(item)?(['waiting_previous','blocked_previous','verification_required'].includes(item.task_phase)?item.task_message:(item.task_id?'任务已提交，正在生成（'+item.task_id.slice(-8)+'）':'正在提交，请稍候')):item.status==='failed'?'生成失败，请查看下方原因':item.status==='done'?'图片已保存':stationPhaseLabel(item)));
      const referenceState=referenceManagers.get(item.id);
      const refs=button(referenceState?.busy==='reading'?'正在读取参考图…':referenceState?.busy==='saving'?'正在保存参考设置…':'管理参考图'),settings=button('生图设置'),submit=button(item.image_url?'重新生成':'生成图片'),upload=button(uploadingImage?'正在上传…':'上传资产图片'),detail=el('div');
      settings.classList.add('ag-station-settings');settings.dataset.id=item.id;
      submit.disabled=active(item)||referencesLocked(item);
      upload.disabled=active(item)||referencesLocked(item);upload.onclick=()=>chooseStationUpload(item);
      refs.disabled=!!referenceState?.busy;refs.setAttribute('aria-busy',String(!!referenceState?.busy));refs.onclick=()=>loadReferences(item.id);
      if(referenceState||manifests.has(item.id))renderReferences(detail,item,manifests.get(item.id));
      const episode=managerEpisode;
      submit.onclick=()=>{if(item.image_url&&!confirm('重新生成将提交新的付费任务，完成后替换当前站位图。确定继续？'))return;submitOne(item,!!item.image_url,null,episode).then(load);};
      const progressBox=el('div');
      progressBox.style.cssText='margin:10px 0;padding:10px;border:1px solid var(--line,#aaa);border-radius:8px';
      const failed=revision?revision.failed:!uploadingImage&&!submitting&&!checking&&(!!submissionError||item.status==='failed');
      const completed=revision?revision.completed:!localActivity&&item.status==='done';
      const tone=failed?'#c95454':completed?'#54866a':'#b38a43';
      const raw=revision?revision.progress:item.task_progress;
      const percent=!revision&&localActivity?null:raw!==null&&raw!==undefined&&raw!==''&&Number.isFinite(Number(raw))?Math.max(0,Math.min(100,Number(raw))):(completed?100:null);
      const stageProgress=percent===null?(['waiting_previous','waiting_base'].includes(item.task_phase)?'等待中':'阶段进度待更新'):'阶段进度 '+Math.round(percent)+'%';
      const title=el('div',revision?revision.label+' · '+stageProgress
        :uploadingImage?'正在上传资产图片':submitting?(messages.get(item.id)||'正在提交，请稍候'):checking?'提交结果待核对':submissionError?(submissionError.stage==='preflight'?'参考校验未完成':submissionError.stage==='references'?'参考补齐未完成':'提交失败'):stationPhaseLabel(item)+' · '+stageProgress);
      title.style.color=tone;
      const track=el('div');track.setAttribute('role','progressbar');track.setAttribute('aria-label',item.name+(revision?'修正版':'')+'生成进度');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');
      if(percent!==null)track.setAttribute('aria-valuenow',String(percent));
      track.style.cssText='height:6px;background:rgba(128,128,128,.18);border-radius:9px;overflow:hidden;margin:8px 0';
      const fill=el('div');fill.style.cssText='height:100%;width:'+(percent===null?0:percent)+'%;background:'+tone+';transition:width .2s ease';track.append(fill);
      const message=el('div',revision?revision.message:messages.get(item.id)||submissionError?.message||(submitting||checking?'':item.task_error||item.task_message||''));message.style.cssText='font-size:12px;line-height:1.5;overflow-wrap:anywhere';if(failed)message.style.color=tone;
      progressBox.append(title,track,message);
      const edit=button('修改这张图');edit.disabled=serverActive(item)||pending.has(item.id)||uploadingImage||referencesLocked(item);edit.onclick=()=>openEditor(item);
      card.append(status,progressBox,refs,settings,submit,upload);
      if(item.continuity_upstream_updated)card.append(el('p','上游站位图已更新，建议重新生成本张（当前图片保留不动）。'));
      if(stationCancelStates.get(item.task_id)===item.id){
        const busy=stationCancelsInFlight.has(item.task_id),cancel=button(busy?'正在取消…':'取消生成');
        cancel.disabled=busy;cancel.onclick=()=>cancelStationGeneration(item);card.append(cancel);
      }
      if(item.image_url)card.append(edit);card.append(detail);fragment.append(card);
    }
    grid.replaceChildren(fragment);restoreScroll();
  }
  function stationManifestPatch(data){
    // The manifest endpoint returns authored assets without current job progress.
    // Keep the list's task state unless this response identifies an actual task.
    const patch={...data};
    if(!patch.task_id){
      delete patch.status;delete patch.station_revision_task;
      for(const key of Object.keys(patch))if(key.startsWith('task_'))delete patch[key];
    }
    return patch;
  }
  async function submitOne(item,force=false,batch=null,episode=batch?.episode??null){
    const ensureScope=(manifestAsset={})=>{
      if(episode==null)return;
      const current=items.find(candidate=>candidate.id===item.id);
      if(!current||!stationInEpisode(current,episode)||(manifestAsset.id&&manifestAsset.id!==item.id)
        ||!stationInEpisode({...current,...manifestAsset},episode))
        throw new Error('此站位已不属于第 '+episode+' 集，请刷新后再试。');
    };
    const report=text=>{if(managerEpisode===episode)notice.textContent=text;};
    if(referencesLocked(item))return {error:'参考图设置正在保存或尚待核对，请先重新读取确认。'};
    if(active(item))return {accepted:!!item.task_id};
    const update=patch=>{Object.assign(item,patch);const current=items.find(a=>a.id===item.id);if(current&&current!==item)Object.assign(current,patch);};
    submissionErrors.delete(item.id);pending.add(item.id);messages.set(item.id,'正在核对参考图…');render();
    let sent=false,referenceSent=false,referenceAcknowledged=false;
    try{
      ensureScope();
      const imageModel=batch?String(batch.requests[item.id]?.image_model??batch.image_model??''):await selectedStationImageModel();
      let data=await request('/api/extracted-assets/'+encodeURIComponent(item.id)+'?station_manifest=1');let m=data.station_manifest;
      ensureScope(data);
      update(stationManifestPatch(data));
      if(serverActive(item)||(!force&&completedImage(item))){messages.delete(item.id);return {accepted:true};}
      if(!m)throw new Error('请先重新拆镜并标注站位');
      if(m.blocked_by_assets){
        const text=m.blocking_reason||stationAssetGate()||'缺少人物 / 场景资产，已取消提交';
        report('未提交：'+text);
        throw new Error(text);
      }
      if(stationReferencesNeedPreparation(m)){
        messages.set(item.id,'正在补齐配角和场景参考图，完成后自动关联…');render();
        referenceSent=true;
        const prepared=await request('/api/extracted-assets/'+encodeURIComponent(item.id)+'/prepare-station-references',{});
        referenceAcknowledged=true;
        const taskIds=(prepared.tasks||[]).map(t=>t.task_id||t.job_id).filter(Boolean);
        await Promise.all(taskIds.map(id=>waitForReferenceTask(id,item)));
        data=await request('/api/extracted-assets/'+encodeURIComponent(item.id)+'?station_manifest=1');m=data.station_manifest;
        ensureScope(data);
        if(!m||stationReferencesNeedPreparation(m))throw new Error('参考素材仍未就绪：'+[...(m?.missing||[]),...(m?.unknown||[]),...(m?.excluded_required_characters||[])].join('、')+'。请核对场景或人物名称。');
      }
      const limit=stationReferenceLimit(imageModel);
      const referenceCount=Math.max(Number(m.reference_count)||0,(m.ref_urls||[]).length+(m.waiting?1:0));
      if(referenceCount>limit||(m.reference_limit_exceeded&&limit===9))throw new Error('参考图超过 '+limit+' 张（含待生成前张），请点击“管理参考图”手动移除多余图片后生成。');
      // 一张可用参考图都没有时直接拦住：否则会退化成纯文本生图，人物和场景跟资产对不上。
      const usableRefs=stationRefUrls(m);
      if(!usableRefs.length)throw new Error('站位图必须至少传入 1 张参考图（人物或场景）才能生成，请先在「参考图」里勾选');
      let body={id:item.id,submission_id:submissionId(),project_id:project,image_prompt:m.prompt,ref_urls:usableRefs,asset_name:item.name,asset_type:'人物站位'};
      if(imageModel)body.image_model=imageModel;
      if(item.status==='failed'&&item.task_id)body.retry_failed_task_id=item.task_id;
      if(batch){
        body=batch.requests[item.id]||{...body,skip_if_completed:true};
        if(episode!=null&&(body.id!==item.id||body.project_id!==project||body.asset_type!=='人物站位'))
          throw new Error('保存的批次任务与本站位不匹配，未提交。');
        // 旧批次里可能存过 base64 参考图，提交前统一换成 asset://id，避免再次撑爆请求体。
        body.ref_urls=stationRefUrls(m);
        batch.requests[item.id]=body;
        if(!saveBatch(batch))throw new Error('浏览器无法保存批次进度，请允许本站存储后再提交');
      }
      submissionBaselines.set(item.id,{task_id:item.task_id||'',image_url:item.image_url||''});
      messages.set(item.id,'正在提交生图任务…');render();sent=true;
      const slow=setTimeout(()=>{messages.set(item.id,'提交响应较慢，正在等待任务编号，请勿重复点击');render();},15000);
      let result;try{
        if(batch){
          const reply=await request('/api/generate-asset-image/batch',{batch_id:batch.id,concurrency:batch.concurrency,items:[body]});
          result=(reply.tasks||[]).find(t=>t.id===item.id);
          const skipped=(reply.skipped||[]).find(t=>t.id===item.id);
          if(skipped){update({image_url:skipped.image_url,status:'done',task_phase:'completed',task_progress:100,task_error:''});messages.delete(item.id);return {accepted:true};}
          if(!result){const failure=(reply.errors||[]).find(t=>t.id===item.id);const error=new Error(failure?.error||'提交结果待核对');error.rejected=!!failure;throw error;}
          if(result.error&&!result.task_id&&!result.image_url){
            const error=new Error(result.error);error.rejected=true;throw error;
          }
        }else result=await request('/api/generate-asset-image',body);
      }finally{clearTimeout(slow);}
      if(result.task_id){update({task_id:result.task_id,status:'generating',task_phase:result.phase||'queued',task_progress:result.progress_percent??5,task_error:'',task_message:result.message||'重试已提交，尚未开始生成，请勿重复提交'});uncertain.delete(item.id);}
      else if(result.image_url){update({image_url:result.image_url,status:'done',task_phase:'completed',task_progress:100,task_error:''});}
      else {uncertain.add(item.id);throw new Error('提交结果待核对');}
      messages.delete(item.id);report(item.name+'：'+(item.task_message||'已提交'));return {accepted:true};
    }catch(e){
      const referenceUnknown=!sent&&referenceSent&&(e.referencePending||!referenceAcknowledged&&!e.rejected||referenceAcknowledged&&e.networkFailure);
      const unknown=sent&&!e.rejected||referenceUnknown;
      let message=e.message;
      if(referenceUnknown)message='参考补齐的状态暂未确认，参考任务可能仍在运行；新主图尚未提交，已有图片保留。请刷新核对，勿重复提交。';
      else if(!sent&&e.networkFailure)message='参考素材读取中断，本次尚未提交新主图；已有图片保留。请刷新核对后重试。';
      if(unknown){
        uncertain.add(item.id);
        if(!submissionBaselines.has(item.id))submissionBaselines.set(item.id,{task_id:item.task_id||'',image_url:item.image_url||''});
        if(referenceUnknown){referenceChecks.add(item.id);referenceCheckAfter.set(item.id,Date.now()+30000);}
      }else submissionErrors.set(item.id,{task_id:item.task_id||'',image_url:item.image_url||'',stage:sent?'generation':referenceSent?'references':'preflight',message});
      messages.set(item.id,message);report(item.name+'：'+message);return {error:message,uncertain:unknown};
    }
    finally{pending.delete(item.id);render();}
  }
  async function load(force=false){
    if(referenceManagers.size)refreshReferenceLimits().catch(()=>{});
    if(loading){if(force===true)refreshRequested=true;return loadCompletion;}
    loading=true;refresh.disabled=true;
    let loaded=false,completeLoad;
    loadCompletion=new Promise(resolve=>{completeLoad=resolve;});
    try{const data=await request('/api/extracted-assets');if(!Array.isArray(data))throw new Error('资产列表格式异常');
      const previous=new Map(items.map(a=>[a.id,a]));
      stationCancelStates.clear();
      allAssets=data;items=data.filter(a=>a.type==='人物站位'&&!a.obsolete&&!a.sheet_index).sort(compareStationOrder);
      for(const a of items){
        if(a.task_id&&cancelledStationJobs.has(a.id)){
          if(a.task_id===cancelledStationJobs.get(a.id)){settleStationGeneration(a,a.task_id);continue;}
          cancelledStationJobs.delete(a.id);
        }
        const referenceState=referenceManagers.get(a.id);
        // An earlier list response cannot revive a durably cancelled wait task.
        if(referenceState?.cancelledTaskId){
          if(a.task_id===referenceState.cancelledTaskId)Object.assign(a,{status:a.image_url?'done':'cancelled',task_phase:'reference_edit_ready',
            task_progress:0,task_error:'',task_message:'等待已停止，参考图更新后可重新生成',station_reference_edit_ready:true});
          else if(a.task_id)referenceState.cancelledTaskId='';
        }
        const error=submissionErrors.get(a.id),baseline=error||submissionBaselines.get(a.id)||previous.get(a.id)||{};
        const newTask=!!a.task_id&&a.task_id!==(baseline.task_id||'');
        const newImage=!!a.image_url&&a.image_url!==(baseline.image_url||'')&&['done','completed','succeeded','success'].includes(a.status);
        // An unchanged old done image proves nothing about the failed attempt.
        if(serverActive(a)||newTask||newImage){
          if((error||uncertain.has(a.id))&&notice.textContent.startsWith(a.name+'：'))notice.textContent=a.name+'：'+(newImage?'最新站位图已保存':'已恢复后台任务进度');
          submissionErrors.delete(a.id);uncertain.delete(a.id);referenceChecks.delete(a.id);submissionBaselines.delete(a.id);
        }
        if(referenceChecks.has(a.id)){
          if(force!==true&&Date.now()<(referenceCheckAfter.get(a.id)||0))continue;
          referenceCheckAfter.set(a.id,Date.now()+30000);
          try{
            const checked=await request('/api/extracted-assets/'+encodeURIComponent(a.id)+'?station_manifest=1');
            if(checked.station_manifest&&!stationReferencesNeedPreparation(checked.station_manifest)){
              referenceChecks.delete(a.id);referenceCheckAfter.delete(a.id);uncertain.delete(a.id);submissionBaselines.delete(a.id);
              messages.set(a.id,'参考素材已就绪，新主图尚未提交；可点击生成，已有图片保留。');
              if(notice.textContent.startsWith(a.name+'：'))notice.textContent=a.name+'：'+messages.get(a.id);
            }
          }catch{/* Keep the lock; recovery reads must never resubmit reference or main images. */}
          continue;
        }
        if(!pending.has(a.id)&&!uncertain.has(a.id)&&!uploading.has(a.id)&&!submissionErrors.has(a.id))messages.delete(a.id);
      }
      if(isOpen())await refreshStationCancelStates();
      if(assetHost){const summary=assetHost.querySelector('summary');summary.textContent=items.length?'已有分镜站位图 · '+items.length+' 张 · 已完成 '+items.filter(a=>a.status==='done').length+' 张':'分镜站位图 · 尚未生成';summary.title='这里显示当前项目已保存的分镜站位，重新提取资产不会自动重新拆镜或清除已有图片。';}
      loaded=true;
    }catch(e){notice.textContent=e.message;}finally{loading=false;completeLoad(loaded);refresh.disabled=false;render();paintRevisions();clearTimeout(timer);if(refreshRequested){refreshRequested=false;load();}else if((isOpen()||editor.open)&&!document.hidden)timer=setTimeout(load,items.some(active)?20000:30000);
      // 全量对账之后立刻接上批量状态轮询：进入页面/刷新都以服务端状态为准。
      if(isOpen())scheduleStatusPoll(document.hidden?15000:3000);}
    return loaded;
  }
  async function runStationBatch(retryTerminal=false){
    if(batching)return;
    const episode=managerEpisode;
    let batch=savedBatch;
    const concurrency=Math.max(1,Math.min(9,parseInt(concurrencyInput.value,10)||9));
    const report=text=>{if(managerEpisode===episode)notice.textContent=text;};
    batching=true;render();
    try{
      const loaded=await load();
      if(episode!=null&&!loaded)return;
      const available=stationItems(episode);
      if(episode!=null&&batch){
        const scopedIds=new Set(available.map(item=>item.id));
        batch.ids=batch.ids.filter(id=>scopedIds.has(id));
        batch.accepted=batch.accepted.filter(id=>scopedIds.has(id));
        if(!batch.ids.length)batch=null;
      }
      // Only a deliberate batch click may replace a confirmed terminal attempt.
      // Automatic manager recovery keeps the original submission identities.
      if(retryTerminal&&batch)for(const item of available){
        if(!batch.ids.includes(item.id)||!batch.accepted.includes(item.id)||!['failed','cancelled','canceled'].includes(item.status)
          ||['queued','submitting','running'].includes(item.station_revision_task?.status)
          ||(item.status==='failed'&&referenceSubmissionUnknown(item)))continue;
        batch.accepted=batch.accepted.filter(id=>id!==item.id);
        delete batch.requests[item.id];delete batch.errors[item.id];
        uncertain.delete(item.id);referenceChecks.delete(item.id);referenceCheckAfter.delete(item.id);
        submissionErrors.delete(item.id);submissionBaselines.delete(item.id);
      }
      if(!batch||batch.finished){
        const queue=available.filter(a=>!active(a)&&!referencesLocked(a)&&!completedImage(a));
        if(!queue.length){
          const reason=stationAssetGate();
          report(reason?'未生成 0 张。'+reason:'没有待生成的站位图（已全部完成或任务进行中）。');
          return;
        }
        const imageModel=await selectedStationImageModel();
        batch={project,episode,id:submissionId(),concurrency,image_model:imageModel,ids:queue.map(a=>a.id),accepted:[],requests:{},errors:{},finished:false};
      }else await readStationImageCatalog(15000);
      if(!saveBatch(batch))throw new Error('浏览器无法保存批次进度，请允许本站存储后再提交');
      runningBatch=batch;
      if(managerEpisode===episode)savedBatch=batch;
      const queue=batch.ids.filter(id=>!batch.accepted.includes(id)).map(id=>available.find(a=>a.id===id)).filter(Boolean);
      // Register in station order so a child can see its parent's new job.
      // Only wait for registration; independent scenes still generate concurrently.
      for(const item of queue){
        const outcome=await submitOne(item,false,batch,episode);
        if(outcome?.accepted){if(!batch.accepted.includes(item.id))batch.accepted.push(item.id);delete batch.errors[item.id];}
        else batch.errors[item.id]=outcome?.error||'任务状态待核对';
        saveBatch(batch);
        report(`已加入后台 ${batch.accepted.length}/${batch.ids.length} 张；按账号和供应商可用容量排队生成。`);
      }
      batch.finished=batch.accepted.length===batch.ids.length;saveBatch(batch);
      report(batch.finished
        ?`全部 ${batch.ids.length} 张已加入后台，按账号和供应商可用容量排队生成；可以关闭页面。`
        :`已加入后台 ${batch.accepted.length}/${batch.ids.length} 张；其余请核对卡片提示后继续提交。已提交任务关闭页面后仍会运行。`);
    }catch(e){report(e.message);}
    finally{runningBatch=null;batching=false;await load();}
  }
  generateAll.onclick=()=>runStationBatch(true);
  let resumedBatch=false;
  async function openManager(episode=null,trigger=entry){
    managerEpisode=episode;managerTrigger=trigger;
    savedBatch=runningBatch&&(runningBatch.episode??null)===episode?runningBatch:readBatch(episode);
    concurrencyInput.value=String(savedBatch?.concurrency||9);
    heading.textContent=episode==null?'站位图管理':`第 ${episode} 集站位图`;
    dialog.setAttribute('aria-label',heading.textContent);
    uploadImages.hidden=episode!=null;
    notice.textContent='';
    if(assetHost){assetHost.open=true;assetHost.scrollIntoView({behavior:'smooth',block:'start'});}else if(!dialog.open)dialog.showModal();
    const loadingStations=load();render();
    readStationImageCatalog(15000).catch(()=>{});
    const loaded=await loadingStations;
    if(loaded&&isOpen()&&episode==null&&managerEpisode==null&&!batching&&!resumedBatch&&savedBatch&&!savedBatch.finished){
      resumedBatch=true;await runStationBatch();
    }
  }
  entry.onclick=()=>openManager();
  if(episodeEntry)episodeEntry.onclick=()=>{
    const value=episodeEntry.dataset.episode;
    const episode=Number(value);
    if(/^\d+$/.test(value)&&Number.isSafeInteger(episode))openManager(episode,episodeEntry);
  };
  refresh.onclick=()=>load(true);close.onclick=()=>{clearTimeout(timer);clearTimeout(statusTimer);if(assetHost){assetHost.open=false;entry.focus();}else dialog.close();};
  dialog.addEventListener('close',()=>{clearTimeout(timer);clearTimeout(statusTimer);managerTrigger.focus();});
  if(assetHost){assetHost.addEventListener('toggle',()=>{if(assetHost.open){load();scheduleStatusPoll(0);}else{clearTimeout(timer);clearTimeout(statusTimer);}});load();}
  document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden&&isOpen()){load();scheduleStatusPoll(0);}else if(isOpen())scheduleStatusPoll(15000);});
  window.addEventListener('focus',()=>{if(!document.hidden&&isOpen())load();});
  document.addEventListener('change',()=>{if(referenceManagers.size&&isOpen())refreshReferenceLimits().catch(()=>{});});
})();
