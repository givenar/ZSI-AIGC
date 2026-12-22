(async () => {
  window.__DREAMMAN_CANVAS_INITIALIZED__ = false;
  const studio = document.querySelector('#canvasStudio');
  if (!studio) throw new Error('画布容器未加载，请刷新页面重试');
  const accountStorage = window.DreammanAccountScope;
  const videoContext = await window.__DREAMMAN_VIDEO_CONTEXT_READY__;
  // 从首页直接进画布且未打开任何项目时，页面已显示“还没有打开项目”空状态，
  // 这里静默停止初始化，不再抛出误导性的“未能初始化”错误。
  if (document.querySelector('#canvasNoProject') && !document.querySelector('#canvasNoProject').hidden) return;
  if (!accountStorage || !videoContext?.accountId || !videoContext?.projectId) throw new Error(window.__DREAMMAN_VIDEO_INIT_ERROR__ || '画布账号或项目未能初始化，请刷新页面重试');
  if (String(accountStorage.account()?.id || '') !== String(videoContext.accountId)) throw new Error('账号会话已变化，请刷新页面后重新导入');

  const viewport = document.querySelector('#canvasViewport');
  const world = document.querySelector('#canvasWorld');
  const nodesLayer = document.querySelector('#canvasNodes');
  const groupsLayer = document.querySelector('#canvasGroupsLayer');
  const groupSelectionButton = document.querySelector('#canvasGroupSelection');
  const deleteSelectionButton = document.querySelector('#canvasDeleteSelectionButton');
  const batchDownloadButton = document.querySelector('#canvasBatchDownload');
  const batchDownloadDialog = document.querySelector('#canvasBatchDownloadDialog');
  const batchDownloadSummary = document.querySelector('#canvasBatchDownloadSummary');
  const batchDownloadFiles = document.querySelector('#canvasBatchDownloadFiles');
  const batchDownloadSave = document.querySelector('#canvasBatchDownloadSave');
  const batchDownloadBrowser = document.querySelector('#canvasBatchDownloadBrowser');
  const batchDownloadClose = document.querySelector('#canvasBatchDownloadClose');
  const edgesLayer = document.querySelector('#canvasEdges');
  const minimap = document.querySelector('#canvasMinimap');
  const minimapPanel = document.querySelector('#canvasMinimapPanel');
  const zoomValue = document.querySelector('#canvasZoomValue');
  const emptyHint = document.querySelector('#canvasEmptyHint');
  const nodeCount = document.querySelector('#canvasNodeCount');
  const saveState = document.querySelector('#canvasSaveState');
  const retrySaveButton = document.querySelector('#canvasRetrySave');
  const syncLoginLink = document.querySelector('#canvasSyncLogin');
  const connectionState = document.querySelector('#canvasConnection');
  const generateAllButton = document.querySelector('#canvasGenerateAll');
  const batchModelSelect = document.querySelector('#canvasBatchModel');
  const filmstrip = document.querySelector('#canvasFilmstrip');
  const toast = document.querySelector('#canvasToast');
  const contextMenu = document.querySelector('#canvasContextMenu');
  const hiddenGenerate = document.querySelector('#generate');
  const projectName = document.querySelector('#canvasProjectName');
  const searchPanel = document.querySelector('#canvasSearchPanel');
  const searchInput = document.querySelector('#canvasSearchInput');
  const searchResults = document.querySelector('#canvasSearchResults');
  const undoButton = document.querySelector('#canvasUndo');
  const redoButton = document.querySelector('#canvasRedo');
  const mediaToolbar = document.querySelector('#canvasMediaToolbar');
  const composer = document.querySelector('#canvasComposer');
  const composerParking = document.querySelector('#canvasComposerParking');
  const creatorPreview = document.querySelector('#canvasCreatorPreview');
  const creatorVersions = document.querySelector('#canvasCreatorVersions');
  const composerPrompt = document.querySelector('#canvasComposerPrompt');
  const composerMentionMenu = document.querySelector('#canvasMentionMenu');
  const composerAssets = document.querySelector('#canvasComposerAssets');
  const composerGuide = document.querySelector('#canvasComposerGuide');
  const assetStrip = document.querySelector('#canvasAssetStrip');
  const composerFile = document.querySelector('#canvasComposerFile');
  const composerModel = document.querySelector('#canvasComposerModel');
  const composerRatio = document.querySelector('#canvasComposerRatio');
  const composerDuration = document.querySelector('#canvasComposerDuration');
  const composerResolution = document.querySelector('#canvasComposerResolution');
  const composerSkill = document.querySelector('#canvasComposerSkill');
  const composerCost = document.querySelector('#canvasComposerCost');
  const composerGenerate = document.querySelector('#canvasComposerGenerate');
  const composerAdvanced = document.querySelector('#canvasComposerAdvanced');
  const composerNegativePrompt = document.querySelector('#canvasNegativePrompt');
  const composerShotStrategy = document.querySelector('#canvasShotStrategy');
  const composerSpeedMode = document.querySelector('#canvasSpeedMode');
  const composerBitrate = document.querySelector('#canvasBitrate');
  const composerOutputFormat = document.querySelector('#canvasOutputFormat');
  const composerMotionStrength = document.querySelector('#canvasMotionStrength');
  const composerCfgScale = document.querySelector('#canvasCfgScale');
  const composerCfgScaleValue = document.querySelector('#canvasCfgScaleValue');
  const composerGenerateCount = document.querySelector('#canvasGenerateCount');
  const composerSound = document.querySelector('#canvasSound');
  const composerAmbienceAudio = document.querySelector('#canvasAmbienceAudio');
  const composerKeepOriginalSound = document.querySelector('#canvasKeepOriginalSound');
  const composerPromptExtend = document.querySelector('#canvasPromptExtend');
  const videoDialog = document.querySelector('#canvasVideoDialog');
  const videoDialogTitle = document.querySelector('#canvasVideoDialogTitle');
  const videoDialogMeta = document.querySelector('#canvasVideoDialogMeta');
  const videoDialogPrompt = document.querySelector('#canvasVideoDialogPrompt');
  const videoDialogPlayer = document.querySelector('#canvasVideoDialogPlayer');
  const audioDialogPlayer = document.querySelector('#canvasAudioDialogPlayer');
  const videoDialogStatus = document.querySelector('#canvasVideoDialogStatus');
  const clipPanel = document.querySelector('#canvasClipPanel');
  const clipStart = document.querySelector('#canvasClipStart');
  const clipEnd = document.querySelector('#canvasClipEnd');
  const advancedPanel = document.querySelector('#canvasAdvancedPanel');
  const videoEditPrompt = document.querySelector('#canvasVideoEditPrompt');
  const videoEditStrength = document.querySelector('#canvasVideoEditStrength');
  const videoEditStrengthValue = document.querySelector('#canvasVideoEditStrengthValue');
  const videoEditPreserveAudio = document.querySelector('#canvasVideoEditPreserveAudio');
  const videoEditProviderHint = document.querySelector('#canvasVideoEditProviderHint');
  const videoEditModel = document.querySelector('#canvasVideoEditModel');
  const wanEditOptions = document.querySelector('#canvasWanEditOptions');
  const wanEditResolution = document.querySelector('#canvasWanEditResolution');
  const wanEditDuration = document.querySelector('#canvasWanEditDuration');
  const wanEditReferenceJobs = document.querySelector('#canvasWanEditReferenceJobs');
  const videoEditStrengthField = document.querySelector('#canvasVideoEditStrengthField');
  const videoEditAudioField = document.querySelector('#canvasVideoEditAudioField');
  const videoEditSubmit = document.querySelector('#canvasVideoEditSubmit');
  const videoEditComfySubmit = document.querySelector('#canvasVideoEditComfySubmit');
  const versionDialog = document.querySelector('#canvasVersionDialog');
  const versionDialogTitle = document.querySelector('#canvasVersionDialogTitle');
  const versionDialogMeta = document.querySelector('#canvasVersionDialogMeta');
  const versionList = document.querySelector('#canvasVersionList');
  const versionCompareButton = document.querySelector('#canvasVersionCompare');
  const versionCompareStage = document.querySelector('#canvasVersionCompareStage');
  const workbenchConflictPanel = document.createElement('section');
  workbenchConflictPanel.className = 'canvas-workbench-conflict';
  workbenchConflictPanel.hidden = true;
  workbenchConflictPanel.setAttribute('role', 'alertdialog');
  workbenchConflictPanel.setAttribute('aria-labelledby', 'canvasWorkbenchConflictTitle');
  studio.appendChild(workbenchConflictPanel);
  const selectionBox = document.createElement('div');
  selectionBox.className = 'canvas-selection-box';
  selectionBox.hidden = true;
  viewport.appendChild(selectionBox);
  const projectKey = String(videoContext.projectId);
  const isLocalWorkspaceProject = projectKey === 'local-workspace';
  const WAN_VIDEO_EDIT_ENDPOINT = '/api/video/edit';
  const WAN_VIDEO_EDIT_CREDITS_PER_SECOND = 2.4;
  const storageName = `dreamman-video-canvas-v2--${encodeURIComponent(projectKey)}`;
  const minZoom = .2;
  const maxZoom = 2;
  const READABLE_VIEW_VERSION = 1;
  const AUTO_LAYOUT_COLUMNS = 5;
  const AUTO_LAYOUT_COLUMN_GAP = 70;
  const AUTO_LAYOUT_ROW_GAP = 90;
  const AUTO_LAYOUT_OUTPUT_GAP = 36;
  let saveTimer = null;
  let committedProjectName = '';
  let projectNameEditing = false;
  let projectNameSavePromise = null;
  let toastTimer = null;
  let preparingNodeGeneration = false;
  let pointerState = null;
  let undoStack = [];
  let redoStack = [];
  let spacePressed = false;
  let dialogJobClientId = '';
  let versionAnchorClientId = '';
  let contextTargetId = '';
  let contextWorldPoint = { x: 560, y: 180 };
  let promptClipboard = null;
  let minimapMetrics = null;
  const versionCompareSelection = new Set();
  const regenerating2KSources = new Set();
  const editingWanSources = new Set();
  let costEstimateTimer = null;
  let costEstimateController = null;
  const costEstimateCache = new Map();
  let composerMentionIndex = 0;
  let composerAudioPreview = null;
  let composerAudioPreviewIndex = -1;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const safe = (value) => String(value ?? '').replace(/\bundefined\b/gi, '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const CANVAS_NODE_TYPES = Object.freeze(['text', 'image', 'video', 'audio', 'document', 'prompt', 'output']);
  const CANVAS_NODE_TYPE_SET = new Set(CANVAS_NODE_TYPES);
  const CANVAS_COMPOSER_MODE_SET = new Set(['reference', 'image', 'frames', 'multiframe', 'edit', 'continue', 'text']);
  const LEGACY_CANVAS_COMPOSER_MODES = Object.freeze({
    t2v: 'text',
    i2v: 'image',
    firstlast: 'frames',
    ref2v: 'reference',
    video_edit: 'edit',
    clip2v: 'continue',
  });

  function normalizeMediaAlias(value = '') {
    const match = String(value || '').trim().match(/^文件([1-9]\d*)$/);
    return match ? `文件${Number(match[1])}` : '';
  }

  function normalizeMediaProbe(value) {
    if (!value || typeof value !== 'object') return null;
    const rawHasAudio = value.has_audio_track ?? value.has_audio ?? value.hasAudioTrack ?? value.hasAudio;
    const hasAudioTrack = rawHasAudio === true || rawHasAudio === 1 || rawHasAudio === '1' || rawHasAudio === 'true'
      ? true
      : rawHasAudio === false || rawHasAudio === 0 || rawHasAudio === '0' || rawHasAudio === 'false' ? false : null;
    const durationMs = Math.max(0, Number(value.duration_ms ?? value.durationMs ?? (Number(value.duration_seconds ?? value.duration ?? 0) * 1000)) || 0);
    const channels = Math.max(0, Math.floor(Number(value.channels ?? value.audio_channels ?? value.audioChannels) || 0));
    const sampleRateHz = Math.max(0, Math.floor(Number(value.sample_rate_hz ?? value.sampleRateHz ?? value.sample_rate) || 0));
    return {
      status: String(value.status || (hasAudioTrack === null ? 'unknown' : 'ready')),
      durationMs,
      hasAudioTrack,
      audioCodec: String(value.audio_codec ?? value.audioCodec ?? value.codec ?? ''),
      sampleRateHz,
      channels,
    };
  }

  function mediaProbeFrom(value = {}) {
    return normalizeMediaProbe(value.mediaProbe || value.media_probe || value.probe);
  }

  function mediaProbePresentation(value = {}) {
    const probe = mediaProbeFrom(value);
    if (probe?.hasAudioTrack === true) {
      const detail = [probe.audioCodec, probe.channels ? `${probe.channels} 声道` : '', probe.sampleRateHz ? `${probe.sampleRateHz} Hz` : ''].filter(Boolean).join(' · ');
      return { className: 'has-audio', label: '含原声', title: detail || '后端已检测到内嵌音轨' };
    }
    if (probe?.hasAudioTrack === false) return { className: 'no-audio', label: '无音轨', title: '后端未检测到内嵌音轨' };
    return { className: 'audio-unknown', label: '未检测', title: probe?.status ? `音轨检测状态：${probe.status}` : '尚未获得后端音轨检测结果' };
  }

  function assignMediaAliases(values) {
    const refs = Array.isArray(values) ? values : [];
    const used = new Set();
    for (const item of refs) {
      const alias = normalizeMediaAlias(item.fileAlias);
      item.fileAlias = alias && !used.has(alias) ? alias : '';
      if (item.fileAlias) used.add(item.fileAlias);
    }
    let next = 1;
    for (const item of refs) {
      if (item.fileAlias) continue;
      while (used.has(`文件${next}`)) next += 1;
      item.fileAlias = `文件${next}`;
      used.add(item.fileAlias);
      next += 1;
    }
    return refs;
  }

  function nextMediaAlias(values, reservedText = '') {
    const used = new Set((Array.isArray(values) ? values : []).map((item) => normalizeMediaAlias(item?.fileAlias)).filter(Boolean));
    for (const match of String(reservedText || '').matchAll(/@文件([1-9]\d*)/gu)) used.add(`文件${Number(match[1])}`);
    let next = 1;
    while (used.has(`文件${next}`)) next += 1;
    return `文件${next}`;
  }

  function normalizeShotNumber(value) {
    const number = Math.floor(Number(value));
    return Number.isSafeInteger(number) && number > 0 ? number : 0;
  }

  function normalizeMediaRef(value = {}) {
    if (!value || typeof value !== 'object') return null;
    const kind = String(value.kind || value.mediaKind || value.media_type || value.mediaType || '').toLowerCase();
    const normalizedKind = ['image', 'video', 'audio'].includes(kind)
      ? kind
      : canvasNodeTypeForAsset(value);
    if (!['image', 'video', 'audio'].includes(normalizedKind)) return null;
    const url = String(value.url || value.result_url || '');
    return {
      kind: normalizedKind,
      name: normalizeTaskName(value.name || value.title, `${normalizedKind === 'image' ? '参考图片' : normalizedKind === 'video' ? '参考视频' : '参考音频'}`),
      referenceId: String(value.referenceId || value.reference_id || ''),
      assetId: String(value.assetId || value.asset_id || ''),
      provider: String(value.provider || ''),
      providerFileId: String(value.providerFileId || value.provider_file_id || ''),
      url: url.startsWith('blob:') ? '' : url,
      thumbnailUrl: String(value.thumbnailUrl || value.thumbnail_url || value.thumbUrl || value.thumb_url || value.previewUrl || value.preview_url || ''),
      sourceNodeId: String(value.sourceNodeId || value.source_node_id || ''),
      fileAlias: normalizeMediaAlias(value.fileAlias || value.file_alias || value.alias),
      role: ['start', 'end'].includes(String(value.role || '')) ? String(value.role) : '',
      category: String(value.category || value.assetCategory || value.asset_category || ''),
      primary: Boolean(value.primary),
      confirmed: Boolean(value.confirmed),
      order: Number.isFinite(Number(value.order)) ? Number(value.order) : undefined,
      isPositioning: Boolean(value.isPositioning || value.is_positioning),
      isLead: Boolean(value.isLead || value.is_lead),
      duration: Math.max(0, Number(value.duration || 0)),
      mediaProbe: mediaProbeFrom(value),
    };
  }

  function mediaRefKey(value = {}) {
    const item = normalizeMediaRef(value);
    if (!item) return '';
    const role = item.role ? `:${item.role}` : '';
    if (item.providerFileId) return `${item.kind}:provider:${item.providerFileId}${role}`;
    if (item.referenceId) return `${item.kind}:reference:${item.referenceId}${role}`;
    if (item.assetId) return `${item.kind}:asset:${item.assetId}${role}`;
    if (item.sourceNodeId) return `${item.kind}:node:${item.sourceNodeId}${role}`;
    if (item.url) return `${item.kind}:url:${item.url}${role}`;
    return `${item.kind}:name:${item.name}${role}`;
  }

  function normalizeMediaRefs(values) {
    const result = [];
    const keys = new Set();
    for (const raw of Array.isArray(values) ? values : []) {
      const item = normalizeMediaRef(raw);
      const key = mediaRefKey(item);
      if (!item || !key || keys.has(key)) continue;
      keys.add(key);
      result.push(item);
    }
    return assignMediaAliases(result);
  }

  function canvasNodeTypeForAsset(asset = {}) {
    const requested = String(asset.nodeType || asset.type || '').toLowerCase();
    if (CANVAS_NODE_TYPE_SET.has(requested) && requested !== 'prompt') return requested;
    const mediaType = String(asset.media_type || asset.mediaType || asset.mime_type || asset.mimeType || '').toLowerCase();
    const url = String(asset.url || asset.result_url || '').toLowerCase();
    if (mediaType.startsWith('image/') || mediaType === 'image' || /\.(?:jpe?g|png|webp|gif|heic|heif)(?:$|[?#])/.test(url)) return 'image';
    if (mediaType.startsWith('video/') || mediaType === 'video' || /\.(?:mp4|mov|webm|mkv)(?:$|[?#])/.test(url)) return 'video';
    if (mediaType.startsWith('audio/') || mediaType === 'audio' || /\.(?:mp3|wav|m4a|aac|flac|ogg)(?:$|[?#])/.test(url)) return 'audio';
    if (mediaType === 'text' || mediaType.startsWith('text/plain')) return 'text';
    return 'document';
  }

  function stripLegacyExactDialogueAppendix(value) {
    const source = String(value || '').replace(/\r\n?/g, '\n');
    const marker = source.search(/(?:^|\n{2,})【本镜头唯一台词】/u);
    return (marker >= 0 ? source.slice(0, marker) : source).trim();
  }

  function normalizePersistedCanvasNode(node, index = 0) {
    if (!node || typeof node !== 'object') return null;
    const type = String(node.type || '').toLowerCase();
    if (!CANVAS_NODE_TYPE_SET.has(type)) return null;
    const fallbackTitle = type === 'prompt' ? `视频${String(index + 1).padStart(2, '0')}` : ({
      text: '文本', image: '图片素材', video: '视频素材', audio: '音频素材', document: '文档素材', output: '生成结果',
    }[type] || '画布节点');
    const normalized = {
      ...node,
      id: String(node.id || uid(type)),
      type,
      x: Number.isFinite(Number(node.x)) ? Number(node.x) : 560,
      y: Number.isFinite(Number(node.y)) ? Number(node.y) : 180,
      title: normalizeTaskName(node.title || node.name, fallbackTitle),
      url: String(node.url || node.result_url || ''),
      summary: String(node.summary || node.text || node.content || '').slice(0, 5000),
      mimeType: String(node.mimeType || node.mime_type || ''),
      mediaType: String(node.mediaType || node.media_type || ''),
      assetId: String(node.assetId || node.asset_id || ''),
      referenceId: String(node.referenceId || node.reference_id || ''),
      providerFileId: String(node.providerFileId || node.provider_file_id || ''),
      localJobId: String(node.localJobId || node.local_job_id || node.sourceJobId || node.source_job_id || ''),
      mediaProbe: mediaProbeFrom(node),
    };
    if (type === 'prompt') {
      normalized.prompt = window.DreammanStoryboardHandoff.stripIdentityDirection(stripLegacyExactDialogueAppendix(node.prompt));
      if (node.importedPromptBaseline !== undefined) normalized.importedPromptBaseline = window.DreammanStoryboardHandoff.stripIdentityDirection(node.importedPromptBaseline);
      delete normalized.storyboardDialogue;
      delete normalized.dialoguePolicy;
      normalized.mediaRefs = normalizeMediaRefs(node.mediaRefs || node.media_refs);
      normalized.shotNumber = normalizeShotNumber(node.shotNumber || node.shot_number);
    }
    return normalized;
  }

  // 历史数据里多个分镜节点可能共用了同一个 id（旧导入 bug），会导致任务对不上卡片、
  // 状态和成片无法显示。加载时对重复 id 重新分配，保证每个节点唯一。
  function dedupeCanvasNodeIds(nodes) {
    if (!Array.isArray(nodes)) return [];
    const seen = new Set();
    return nodes.map(node => {
      const id = String(node?.id || '');
      if (id && !seen.has(id)) { seen.add(id); return node; }
      let nextId = uid(node?.type || 'node');
      while (seen.has(nextId)) nextId = uid(node?.type || 'node');
      seen.add(nextId);
      return { ...node, id: nextId };
    });
  }

  const PROMPT_CARD_WIDTH = 348;
  const PROMPT_CARD_HEIGHT = 276;
  const PROMPT_CARD_ASPECT = PROMPT_CARD_HEIGHT / PROMPT_CARD_WIDTH;
  const SHOW_FRAME_REFERENCE_NODES = false;

  function canvasNodeDimensions(nodeOrType) {
    const type = typeof nodeOrType === 'string' ? nodeOrType : String(nodeOrType?.type || 'text');
    if (type === 'prompt') {
      const width = clamp(Number(nodeOrType?.width || PROMPT_CARD_WIDTH), 280, 920);
      const height = clamp(Number(nodeOrType?.height || Math.round(width * PROMPT_CARD_ASPECT)), 210, 720);
      return { width, height };
    }
    if (type === 'audio') return { width: 348, height: 220 };
    if (type === 'document') return { width: 360, height: 240 };
    if (['image', 'video', 'output'].includes(type)) return { width: 348, height: 276 };
    return { width: 380, height: 270 };
  }

  const parseSaved = () => {
    try {
      return accountStorage.getJSON(storageName);
    } catch (_) {
      return null;
    }
  };

  const saved = parseSaved();
  const defaultView = { panX: 40, panY: 40, zoom: .82 };
  const needsReadableViewMigration = Number(saved?.readableViewVersion || 0) < READABLE_VIEW_VERSION;
  const savedView = saved?.view;
  const restoredView = savedView
    && [savedView.panX, savedView.panY, savedView.zoom].every(Number.isFinite)
    && savedView.zoom >= minZoom
    && savedView.zoom <= maxZoom
    ? { panX: savedView.panX, panY: savedView.panY, zoom: savedView.zoom }
    : defaultView;
  const restoredNodes = Array.isArray(saved?.nodes) ? saved.nodes.map(normalizePersistedCanvasNode).filter(Boolean) : [];
  const pendingFocusNodeId = String(saved?.pendingFocusNodeId || '');
  const hasPendingPromptFocus = restoredNodes.some((node) => node.type === 'prompt' && String(node.id) === pendingFocusNodeId);
  const state = {
    nodes: restoredNodes,
    groups: normalizeCanvasGroups(saved?.groups),
    retiredStoryboardPrompts: saved?.retiredStoryboardPrompts || {},
    hiddenCanvasJobs: normalizeHiddenCanvasJobs(saved?.hiddenCanvasJobs),
    view: restoredView,
    selectedId: hasPendingPromptFocus ? pendingFocusNodeId : '',
    selectedIds: hasPendingPromptFocus ? [pendingFocusNodeId] : [],
    outputPositions: saved?.outputPositions && typeof saved.outputPositions === 'object' ? saved.outputPositions : {},
    outputSizes: saved?.outputSizes && typeof saved.outputSizes === 'object' ? saved.outputSizes : {},
    outputNames: saved?.outputNames && typeof saved.outputNames === 'object' ? saved.outputNames : {},
    canvasHistoryClearedAt: latestCanvasClearTime(saved?.canvasHistoryClearedAt),
    tool: 'select',
    edgesVisible: false,
    minimapCollapsed: Boolean(saved?.minimapCollapsed),
    composerMode: saved?.composerMode || 'reference',
    composerExpanded: Boolean(saved?.composerExpanded),
    largeCardLayoutVersion: Number(saved?.largeCardLayoutVersion || 0),
    // A storyboard handoff focuses its newly imported prompt exactly once.
    // Ordinary project opens still begin from the project history/result view.
    composerOpen: hasPendingPromptFocus,
    shotNumberCursor: normalizeShotNumber(saved?.shotNumberCursor),
  };
  const composerFiles = [];
  const promptSessionFiles = new Map();
  const sessionMediaObjectUrls = new Map();
  // Files that have not reached the local asset service yet stay scoped to
  // their prompt for the lifetime of this browser session. They must not be
  // written into node.mediaRefs because File/blob values are not remotely
  // recoverable, but they still need to survive card switches and re-renders.
  const pendingComposerFiles = new Map();
  const composerFileQueues = new Map();
  // Large source videos can take several minutes on a laptop uplink. Match the
  // reverse proxy's ten-minute transport window instead of aborting at 60s.
  const LOCAL_MEDIA_UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
  let activeCreatorJobId = '';
  let completedImportViewKey = String(saved?.completedImportViewKey || '');
  let remoteWorkbenchRevision = Math.max(0, Number(saved?.remoteWorkbenchRevision || 0));
  let remoteWorkbenchReady = false;
  let storyboardReplacementSaving = false;
  const storyboardImportMode = new URLSearchParams(location.search).get('import');
  const storyboardEpisodeImport = storyboardImportMode === 'storyboard-episode';
  let storyboardReplacementPreviewPending = storyboardImportMode === 'storyboard-replace' || storyboardEpisodeImport;
  let previousEpisodeWorkbench = null;
  let episodeWorkbenchDirty = false;
  let episodeWorkbenchNodes = '';
  let remoteWorkbenchRestoring = false;
  let remoteWorkbenchRestoreBaseline = null;
  let remoteWorkbenchGroupBaseline = null;
  let remoteWorkbenchRetryTimer = null;
  const WORKBENCH_RETRY_DELAYS = [30000, 60000, 120000, 240000, 300000];
  let remoteWorkbenchRetryAttempts = 0;
  let remoteWorkbenchRetryFingerprint = null;
  let remoteWorkbenchLoginRequired = false;
  let remoteWorkbenchReadBlocked = false;
  let remoteWorkbenchSyncMessage = '';
  function retryWorkbenchSync(delay = 15000) {
    clearTimeout(remoteWorkbenchRetryTimer);
    if (isLocalWorkspaceProject || remoteWorkbenchConflict || remoteWorkbenchLoginRequired || remoteWorkbenchReadBlocked || !canvasAccountIsActive()) return;
    if (remoteWorkbenchReady && remoteWorkbenchFingerprint() === rejectedWorkbenchFingerprint) return;
    remoteWorkbenchRetryTimer = setTimeout(async () => {
      if (document.hidden) { retryWorkbenchSync(); return; }
      if (remoteWorkbenchReady) await saveRemoteWorkbenchState();
      else if (await restoreRemoteWorkbenchState()) {
        syncLegacyPrompts(); renderNodes(); updateTransform(); ensureCanvasContentVisible();
      }
    }, Math.max(delay, remoteWorkbenchRetryAfter - Date.now()));
  }
  function refreshWorkbenchSaveLabel(fingerprint = null) {
    if (fingerprint === null) fingerprint = remoteWorkbenchFingerprint();
    const blocked = remoteWorkbenchLoginRequired || remoteWorkbenchReadBlocked || fingerprint === rejectedWorkbenchFingerprint;
    if (retrySaveButton) {
      retrySaveButton.hidden = isLocalWorkspaceProject || Boolean(remoteWorkbenchConflict) || (!blocked && !remoteWorkbenchRetryAttempts);
      retrySaveButton.disabled = Boolean(remoteWorkbenchSavePromise || remoteWorkbenchRestoring);
      retrySaveButton.title = remoteWorkbenchSyncMessage || '重新同步当前画布；本机内容会保留';
    }
    if (syncLoginLink) syncLoginLink.hidden = !remoteWorkbenchLoginRequired || isLocalWorkspaceProject;
    saveState.title = blocked ? remoteWorkbenchSyncMessage : '';
    if (isLocalWorkspaceProject) { saveState.textContent=localWorkbenchSaved?'已保存到本机':'尚未保存：本机缓存不可用'; return; }
    if (remoteWorkbenchConflict) { saveState.textContent='等待选择多设备版本'; return; }
    if (blocked) { saveState.textContent=`${localWorkbenchSaved ? '本机已保存' : '尚未保存，请勿关闭'}，${remoteWorkbenchLoginRequired ? '请重新登录后同步' : '同步已暂停，请重试'}`; return; }
    if (!remoteWorkbenchReady) { saveState.textContent=localWorkbenchSaved?'本机已保存，正在重试账号同步':'尚未保存，正在重试账号同步'; return; }
    saveState.textContent = fingerprint===lastRemoteWorkbenchFingerprint ? '已同步到账号'
      : Date.now()<remoteWorkbenchRetryAfter ? (localWorkbenchSaved?'本机已保存，账号同步重试中':'尚未保存，账号同步重试中') : (localWorkbenchSaved?'本机已保存，等待账号同步':'正在保存到账号，请勿关闭');
  }
  function resetWorkbenchSyncRetry() {
    clearTimeout(remoteWorkbenchRetryTimer);
    remoteWorkbenchRetryAttempts = 0;
    remoteWorkbenchRetryFingerprint = null;
    remoteWorkbenchRetryAfter = 0;
    rejectedWorkbenchFingerprint = null;
    remoteWorkbenchReadBlocked = false;
    remoteWorkbenchSyncMessage = '';
  }
  function handleWorkbenchSyncError(error, fingerprint, { reading = false } = {}) {
    if (!canvasAccountIsActive()) return;
    clearTimeout(remoteWorkbenchRetryTimer);
    clearTimeout(remoteWorkbenchSaveTimer);
    const status = Number(error?.status) || 0;
    if (remoteWorkbenchRetryFingerprint !== fingerprint) {
      remoteWorkbenchRetryFingerprint = fingerprint;
      remoteWorkbenchRetryAttempts = 0;
    }
    if (status === 401) {
      remoteWorkbenchLoginRequired = true;
      remoteWorkbenchSyncMessage = '登录已过期。请重新登录当前账号，再点击“重试同步”；画布内容仍保留在当前页面。';
    } else if ((status === 0 || status === 429 || status >= 500) && remoteWorkbenchRetryAttempts < WORKBENCH_RETRY_DELAYS.length) {
      const advisedDelay = Math.max(0, Number(error?.data?.retry_after_seconds) || 0) * 1000;
      const delay = Math.max(WORKBENCH_RETRY_DELAYS[remoteWorkbenchRetryAttempts++], Math.min(300000, advisedDelay));
      remoteWorkbenchRetryAfter = Date.now() + delay;
      remoteWorkbenchSyncMessage = '账号连接暂时不可用，将逐步延长重试间隔；也可手动重试同步。';
      retryWorkbenchSync(delay + 1000);
    } else {
      rejectedWorkbenchFingerprint = fingerprint;
      remoteWorkbenchReadBlocked = reading;
      remoteWorkbenchRetryAfter = 0;
      remoteWorkbenchSyncMessage = status === 413
        ? '画布超过服务器保存上限，已停止重复提交。请减少内容或联系管理员，再点击“重试同步”。'
        : status >= 400 && status < 500 && status !== 429
          ? '画布或素材校验未通过，已停止重复提交。请修复失效的素材引用或联系管理员，再点击“重试同步”。'
          : '多次连接失败，已暂停自动同步。网络恢复后请点击“重试同步”。';
      showToast(remoteWorkbenchSyncMessage);
    }
    refreshWorkbenchSaveLabel();
  }
  async function retryWorkbenchSaveManually() {
    if (isLocalWorkspaceProject || remoteWorkbenchConflict || remoteWorkbenchSavePromise || remoteWorkbenchRestoring || !canvasAccountIsActive()) return false;
    if (remoteWorkbenchLoginRequired) {
      try {
        const session = await getJSON('/api/accounts/session', { cache: 'no-store' });
        if (!canvasAccountIsActive() || String(session?.account?.id || '') !== String(videoContext.accountId)) {
          showToast('请重新登录打开本画布的账号；当前画布尚未同步。');
          return false;
        }
      } catch (_) {
        showToast('请先点击“重新登录”，登录当前账号后再重试同步。');
        return false;
      }
      remoteWorkbenchLoginRequired = false;
    }
    resetWorkbenchSyncRetry();
    const result = remoteWorkbenchReady ? await saveRemoteWorkbenchState() : await restoreRemoteWorkbenchState();
    refreshWorkbenchSaveLabel();
    return result;
  }
  retrySaveButton?.addEventListener('click', () => { void retryWorkbenchSaveManually(); });
  window.addEventListener('online', () => retryWorkbenchSync(0));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) retryWorkbenchSync(0); });
  let remoteWorkbenchConflict = null;
  let remoteWorkbenchSaveTimer = null;
  let remoteWorkbenchSavePromise = null;
  let rejectedWorkbenchFingerprint = null;
  let remoteWorkbenchRetryAfter = 0;
  let localWorkbenchSaved = true;
  let localWorkbenchWarningShown = false;
  let lastRemoteWorkbenchFingerprint = saved?.remoteWorkbenchSynced === true ? remoteWorkbenchFingerprint() : String(saved?.remoteWorkbenchFingerprint || '');
  const jobMetadataSyncTimers = new Map();
  const lastJobMetadataPayloads = new Map();
  let activePromptId = state.selectedId && state.nodes.some((node) => node.id === state.selectedId && node.type === 'prompt')
    ? state.selectedId
    : (state.nodes.find((node) => node.type === 'prompt')?.id || '');

  function normalizeTaskName(value, fallback = '未命名视频') {
    const normalized = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 48);
    return normalized || fallback;
  }

  function nextDefaultPromptName() {
    const used = new Set(state.nodes.filter((node) => node.type === 'prompt').map((node) => String(node.title || '').match(/^视频\s*(\d+)$/)?.[1]).filter(Boolean).map(Number));
    let number = 1;
    while (used.has(number)) number += 1;
    return `视频${String(number).padStart(2, '0')}`;
  }

  function nextPromptShotNumber() {
    const highestPrompt = state.nodes
      .filter((node) => node.type === 'prompt')
      .reduce((maximum, node) => Math.max(maximum, normalizeShotNumber(node.shotNumber)), 0);
    const highestOutput = currentJobs().reduce((maximum, job) => Math.max(
      maximum,
      normalizeShotNumber(job?.shotNumber || job?.request?.shot_number),
    ), 0);
    const next = Math.max(state.shotNumberCursor, highestPrompt, highestOutput) + 1;
    state.shotNumberCursor = next;
    return next;
  }

  function assignPromptShotNumbers() {
    const used = new Set();
    let next = Math.max(1, state.shotNumberCursor + 1);
    for (const node of state.nodes.filter((item) => item.type === 'prompt')) {
      const current = normalizeShotNumber(node.shotNumber);
      if (current && !used.has(current)) {
        node.shotNumber = current;
        used.add(current);
        next = Math.max(next, current + 1);
        continue;
      }
      while (used.has(next)) next += 1;
      node.shotNumber = next;
      used.add(next);
      next += 1;
    }
    state.shotNumberCursor = Math.max(
      state.shotNumberCursor,
      ...Array.from(used),
    );
  }

  function inferredPromptSettings(prompt = '', modelId = H3_VIDEO_MODEL_ID) {
    const text = String(prompt || '');
    const durationMatch = text.match(/(?:时长\s*[：:]?\s*)?(\d{1,2}(?:\.\d+)?)\s*(?:秒|s(?:ec(?:onds?)?)?)(?![a-z])/i);
    const resolvedDuration = canvasConfiguredModel(modelId)||canvasWan30ModelId(modelId)||canvasSeedanceModelId(modelId)===SEEDANCE20_VIDEO_MODEL_ID ? 0 : window.DreammanStoryboardHandoff?.explicitDuration(text, modelId);
    const duration = canvasConfiguredModel(modelId) ? Number(durationMatch?.[1] || canvasConfiguredDurations(modelId)[0] || 5) : resolvedDuration || (durationMatch ? (canvasSeedanceModelId(modelId)===SEEDANCE20_VIDEO_MODEL_ID ? Number(durationMatch[1]) : clamp(Math.round(Number(durationMatch[1]) || 5), canvasDurationMinimum(modelId), canvasDurationLimit(modelId))) : 5);
    const resolutionMatch = text.match(/(?:分辨率\s*[：:]?\s*)?(480\s*p|720\s*p|768\s*p|1080\s*p|2\s*k|4\s*k|2160\s*p)(?![\da-z])/i);
    const declared = resolutionMatch?.[1]?.replace(/\s/g, '').toUpperCase();
    const resolution = canvasNormalizeResolution(!canvasConfiguredModel(modelId) && declared === '2160P' ? '2K' : declared, modelId);
    const ratioMatch = text.match(/(?:画幅|比例|宽高比)?\s*[：:]?\s*(21:9|16:9|9:16|4:3|3:4|1:1)/i);
    return {
      duration,
      durationSource: resolvedDuration || durationMatch ? 'prompt' : 'default',
      resolution,
      resolutionSource: resolutionMatch ? 'prompt' : 'default',
      ratio: ['16:9','9:16','21:9','4:3','3:4','1:1'].includes(videoContext.aspectRatio) ? videoContext.aspectRatio : (ratioMatch?.[1] || canvasRatiosForResolution(canvasModelConfig(modelId)?.constraints || {}, resolution)[0] || '16:9'),
      ratioSource: ['16:9','9:16','21:9','4:3','3:4','1:1'].includes(videoContext.aspectRatio) ? 'project' : (ratioMatch ? 'prompt' : 'default'),
    };
  }

  function canvasWan30ModelId(value) { return !canvasConfiguredModel(value) && String(value || '').trim() === 'tianyue:wan3.0'; }
  function canvasDurationMinimum(modelId) { if(canvasConfiguredModel(modelId))return canvasConfiguredDurations(modelId)[0]??1;const declared=Number(canvasModelConfig(canvasSeedanceModelId(modelId)||modelId)?.constraints?.duration_min);return Number.isInteger(declared)&&declared>=4?declared:canvasWan30ModelId(modelId)||canvasSeedanceModelId(modelId)===SEEDANCE20_VIDEO_MODEL_ID?5:4; }
  function canvasWan30IncomingIssue(node, kind, refs = normalizeMediaRefs([...(node?.mediaRefs || []), ...pendingPromptMediaRefs(node)])) {
    return canvasConfiguredModel(node?.settings?.modelId) ? videoReferenceLimitIssue([...refs, {kind}], node.settings.modelId) : canvasWan30ModelId(node?.settings?.modelId) ? wan30MediaIssue([...refs, { kind }], {requireImage:false}) : '';
  }

  const H3_VIDEO_MODEL_ID = 'metaso:MiniMax-H3';
  const SEEDANCE_VIDEO_MODEL_ID = 'metaso:seedance2.5-A';
  const SEEDANCE20_VIDEO_MODEL_ID = 'metaso:seedance2.0-A';
  const SEEDANCE20_MINI_VIDEO_MODEL_ID = 'metaso:seedance2.0-mini';

  function canvasSeedanceModelId(value) {
    if (canvasConfiguredModel(value)) return '';
    const id = String(value || '').trim();
    if ([SEEDANCE20_MINI_VIDEO_MODEL_ID, 'seedance2.0-mini', 'seedance-2.0-mini'].includes(id)) return SEEDANCE20_MINI_VIDEO_MODEL_ID;
    if ([SEEDANCE20_VIDEO_MODEL_ID, 'seedance2.0-A', 'seedance-2.0'].includes(id)) return SEEDANCE20_VIDEO_MODEL_ID;
    if ([SEEDANCE_VIDEO_MODEL_ID, 'seedance2.5-A'].includes(id)) return SEEDANCE_VIDEO_MODEL_ID;
    return '';
  }

  function canvasH3ModelId(value) {
    const id = String(value || '').trim();
    return /^(?:metaso|minimax_h3|minimax-h3)\s*:\s*minimax[-\s]?h3$/i.test(id) || /^minimax[-\s]?h3$/i.test(id) ? id : '';
  }

  function canvasPublicModelId(value) {
    const id = String(value || '').trim();
    if (id === 'fanke:seedance2.0fast-900') return 'fanke:seedance2.0fast';
    if (canvasH3ModelId(id)) {
      const catalog = (typeof videoModels === 'undefined' ? [] : (Array.isArray(videoModels) ? videoModels : []))
        .find(model => canvasH3ModelId(model?.id));
      return catalog?.id || H3_VIDEO_MODEL_ID;
    }
    return id;
  }

  function canvasModelConfig(modelId) {
    try { return (Array.isArray(videoModels) ? videoModels : []).find(model => model.id === canvasPublicModelId(modelId)); }
    catch { return undefined; }
  }

  function canvasConfiguredModel(value) {
    const model = value && typeof value === 'object' ? value : canvasModelConfig(value);
    return model && (model.provider === 'configured-channel' || model.channel_id) ? model : null;
  }

  function canvasConfiguredDurations(modelId) {
    if (typeof configuredVideoDurations === 'function') return configuredVideoDurations(modelId);
    const c = canvasConfiguredModel(modelId)?.constraints || {};
    if (Array.isArray(c.durations)) return c.durations.map(Number).filter(Number.isInteger).sort((a,b) => a-b);
    const min = Number(c.duration_min), max = Number(c.duration_max);
    return Number.isInteger(min) && min >= 1 && Number.isInteger(max) && max >= min && max <= 300 ? Array.from({length:max-min+1},(_,i)=>min+i) : [];
  }

  function canvasModelResolutions(modelId) {
    if (typeof videoModelResolutions === 'function') return videoModelResolutions(modelId);
    const managed = canvasConfiguredModel(modelId);
    if (managed) return managed.constraints?.resolutions || managed.constraints?.available_resolutions || managed.available_resolutions || [];
    const tiers = canvasWan30ModelId(modelId) ? ['480P', '720P', '1080P'] : canvasSeedanceModelId(modelId) === SEEDANCE20_MINI_VIDEO_MODEL_ID ? ['480P', '720P']
      : canvasSeedanceModelId(modelId) ? ['480P', '720P', '1080P_FROM_480P', '1080P_FROM_720P', '2K_FROM_480P', '2K_FROM_720P'] : ['768P', '2K'];
    const declared = canvasModelConfig(modelId)?.constraints?.resolutions;
    return Array.isArray(declared) ? tiers.filter(value => declared.includes(value)) : tiers;
  }

  function canvasResolutionLabel(value, modelId) {
    const resolution = String(value || '').toUpperCase();
    if (isSeedanceFlatVideoModel(modelId)) return '720P';
    return ({ '1080P_FROM_480P': '1080P超分（原始480P）', '1080P_FROM_720P': '1080P超分（原始720P）', '2K_FROM_480P': '2K超分（原始480P）', '2K_FROM_720P': '2K超分（原始720P）' })[resolution] || String(value || '');
  }

  function canvasVideoJobSpec(job, fallback) {
    const modelId = job?.modelId || job?.settings?.modelId || job?.settings?.model_id || job?.request?.model_id;
    let spec = publicVideoJobSpec(job, fallback);
    if (isSeedanceFlatVideoModel(modelId)) {
      const resolution = canvasResolutionLabel('', modelId);
      const declared = /\b(?:480P|720P|960P|1080P|2K)\b/gi;
      spec = declared.test(spec) ? spec.replace(declared, resolution) : [spec, resolution].filter(Boolean).join(' / ');
    }
    return spec;
  }

  function canvasSourceResolution(value) {
    const resolution = String(value || '').toUpperCase();
    return ({ '1080P_FROM_480P': '480P', '1080P_FROM_720P': '720P', '2K_FROM_480P': '480P', '2K_FROM_720P': '720P' })[resolution] || resolution;
  }

  function canvasRatiosForResolution(constraints, resolution) {
    const source = canvasSourceResolution(resolution);
    return constraints.ratios_by_resolution?.[source === '768P' ? '720P' : source] || constraints.ratios || [];
  }

  function canvasDurationLimit(modelId) {
    if (canvasConfiguredModel(modelId)) return canvasConfiguredDurations(modelId).at(-1) ?? 1;
    const limit = canvasWan30ModelId(modelId) || canvasSeedanceModelId(modelId) === SEEDANCE_VIDEO_MODEL_ID ? 30 : 15;
    const declared = Number(canvasModelConfig(modelId)?.constraints?.duration_max);
    return Number.isFinite(declared) && declared >= 4 ? Math.min(limit, declared) : limit;
  }

  function canvasNormalizeResolution(value, modelId) {
    const resolution = String(value || '').toUpperCase();
    if (isSeedanceFlatVideoModel(modelId)) return normalizeRoutedVideoResolution(resolution, modelId);
    if (canvasConfiguredModel(modelId)) return normalizeRoutedVideoResolution(resolution, modelId) || canvasModelResolutions(modelId)[0] || '';
    if (canvasWan30ModelId(modelId)) return resolution || '720P';
    if (canvasSeedanceModelId(modelId)) {
      // Preserve old unsupported SD tiers so submission can reject them rather
      // than silently spending a 720P key on a different requested resolution.
      return resolution === '768P' ? '720P' : resolution || '720P';
    }
    return ['768P', '2K'].includes(resolution) ? resolution : '768P';
  }

  function canvasResolutionAvailable(model, resolution) {
    if (canvasConfiguredModel(model)) return (model.constraints?.available_resolutions || model.available_resolutions || canvasModelResolutions(model.id)).includes(resolution);
    const available = model?.constraints?.available_resolutions;
    return Array.isArray(available) ? available.includes(resolution) : !canvasSeedanceModelId(model?.id);
  }

  function normalizePromptSettings(settings, prompt = '', mediaRefs = []) {
    const current = settings && typeof settings === 'object' ? settings : {};
    const requestedModel = canvasPublicModelId(current.modelId || current.model_id);
    const modelId = canvasSeedanceModelId(requestedModel) || (requestedModel && requestedModel !== 'auto' ? requestedModel : H3_VIDEO_MODEL_ID);
    const inferred = inferredPromptSettings(prompt, modelId);
    const requestedMode = String(current.mode || '').toLowerCase();
    const mappedMode = LEGACY_CANVAS_COMPOSER_MODES[requestedMode] || requestedMode;
    const mode = CANVAS_COMPOSER_MODE_SET.has(mappedMode)
      ? mappedMode
      : 'reference';
    const durationSource = (current.durationSource === 'manual' || current.durationSource === 'content')
      ? current.durationSource : inferred.durationSource;
    const resolutionSource = current.resolutionSource === 'manual' ? 'manual' : inferred.resolutionSource;
    const ratioSource = current.ratioSource === 'manual' ? 'manual' : inferred.ratioSource;
    return {
      ...current,
      modelId,
      skillId: String(current.skillId || ''),
      mode,
      sound: current.sound === undefined ? true : Boolean(current.sound),
      ambienceAudio: Boolean(current.ambienceAudio),
      keepOriginalSound: current.keepOriginalSound === undefined ? true : Boolean(current.keepOriginalSound),
      duration: (durationSource === 'manual' || durationSource === 'content') ? (isSeedanceFlatVideoModel(modelId)||canvasConfiguredModel(modelId)||canvasWan30ModelId(modelId)||[SEEDANCE20_VIDEO_MODEL_ID,SEEDANCE20_MINI_VIDEO_MODEL_ID].includes(canvasSeedanceModelId(modelId)) ? Number(current.duration ?? 5) : clamp(Math.round(Number(current.duration) || 5), 4, canvasDurationLimit(modelId))) : inferred.duration,
      durationSource,
      resolution: canvasNormalizeResolution(resolutionSource === 'manual' ? current.resolution : inferred.resolution, modelId),
      resolutionSource,
      ratio: ratioSource === 'manual' && (isSeedanceFlatVideoModel(modelId) || canvasConfiguredModel(modelId) || ['21:9', '16:9', '9:16', '4:3', '3:4', '1:1', 'adaptive'].includes(String(current.ratio || ''))) ? String(current.ratio) : inferred.ratio,
      ratioSource,
    };
  }

  function promptSettingsForModel(node, modelId, { preserveParameters = false } = {}) {
    const original = { ...normalizePromptSettings(node.settings, node.prompt, node.mediaRefs), ...node.settings };
    const settings = { ...original, modelId };
    if (preserveParameters || canvasSeedanceModelId(modelId) === SEEDANCE20_MINI_VIDEO_MODEL_ID) {
      for (const key of ['duration', 'resolution', 'ratio']) settings[`${key}Source`] = 'manual';
      const normalized = normalizePromptSettings(settings, node.prompt, node.mediaRefs);
      // Batch selection changes the model, not a card's declared parameters.
      const resolution = normalizeRoutedVideoResolution(original.resolution, modelId);
      return { ...normalized, duration: Number(original.duration), resolution, ratio: original.ratio, mode: original.mode };
    }
    const resolution = canvasNormalizeResolution(settings.resolution, modelId);
    settings.resolution = canvasModelResolutions(modelId).includes(resolution) ? resolution : canvasConfiguredModel(modelId) ? canvasModelResolutions(modelId)[0] || '' : canvasSeedanceModelId(modelId) || canvasWan30ModelId(modelId) ? '720P' : '768P';
    settings.resolutionSource = 'manual';
    if (canvasWan30ModelId(modelId)) {
      settings.mode = 'reference';
      settings.duration = Math.max(5, Math.min(30, Math.round(Number(settings.duration) || 5)));
      settings.durationSource = 'manual';
      if (!['16:9','9:16','4:3','3:4','1:1'].includes(settings.ratio)) { settings.ratio = '16:9'; settings.ratioSource = 'manual'; }
    }
    return normalizePromptSettings(settings, node.prompt, node.mediaRefs);
  }

  function refreshPromptAutoSettings(node) {
    if (!node || node.type !== 'prompt') return false;
    const previous = JSON.stringify(node.settings || {});
    node.settings = normalizePromptSettings(node.settings, node.prompt, node.mediaRefs);
    return previous !== JSON.stringify(node.settings);
  }

  function promptNode(index, value = '', preferredPosition = null) {
    const preferredX = Number(preferredPosition?.x);
    const preferredY = Number(preferredPosition?.y);
    const hasFixedPosition = Number.isFinite(preferredX) && Number.isFinite(preferredY);
    const position = hasFixedPosition
      ? { x: preferredX, y: preferredY }
      : findNonOverlappingPosition(PROMPT_CARD_WIDTH, PROMPT_CARD_HEIGHT, occupiedCanvasRectangles(), { x: 560, y: 180 });
    const shotNumber = nextPromptShotNumber();
    return {
      id: uid('video'),
      type: 'prompt',
      x: position.x,
      y: position.y,
      width: PROMPT_CARD_WIDTH,
      height: PROMPT_CARD_HEIGHT,
      title: `视频${String(shotNumber).padStart(2, '0')}`,
      shotNumber,
      prompt: value,
      settings: normalizePromptSettings({}, value, []),
      mediaRefs: [],
    };
  }

  function alignGenericPromptTitlesWithShotNumbers() {
    let changed = false;
    for (const node of state.nodes.filter((item) => item.type === 'prompt')) {
      if (!/^视频\s*\d+$/u.test(String(node.title || '').trim())) continue;
      const expected = `视频${String(normalizeShotNumber(node.shotNumber) || 1).padStart(2, '0')}`;
      if (node.title === expected) continue;
      node.title = expected;
      changed = true;
    }
    return changed;
  }

  function ensureBaseNodes() {
    if (SHOW_FRAME_REFERENCE_NODES) {
      if (!state.nodes.some((node) => node.id === 'start-image')) state.nodes.push({ id: 'start-image', type: 'image', role: 'start', x: 150, y: 180, title: '起始参考图' });
      if (!state.nodes.some((node) => node.id === 'end-image')) state.nodes.push({ id: 'end-image', type: 'image', role: 'end', x: 150, y: 500, title: '结束参考图' });
    }
    if (!state.nodes.some((node) => node.type === 'prompt') &&
        !Object.keys(state.retiredStoryboardPrompts).length && !state.hiddenCanvasJobs.length) {
      const initial = document.querySelector('#prompt')?.value?.trim() || '';
      const starter = promptNode(0, initial);
      starter.autoStarter = !initial;
      state.nodes.push(starter);
    }
  }

  let didAlignGenericPromptTitles = false;
  if (!storyboardEpisodeImport) {
    ensureBaseNodes();
    assignPromptShotNumbers();
    didAlignGenericPromptTitles = alignGenericPromptTitlesWithShotNumbers();
    promptNodes().forEach((node, index) => {
      node.title = normalizeTaskName(node.title, `视频${String(index + 1).padStart(2, '0')}`);
      node.settings = normalizePromptSettings(node.settings, node.prompt, node.mediaRefs);
      node.mediaRefs = normalizeMediaRefs(node.mediaRefs);
    });
  }
  function migrateLargeCardLayout() {
    if ((storyboardEpisodeImport && storyboardReplacementPreviewPending) || state.largeCardLayoutVersion >= 2) return false;
    // Match prompt/text cards to the standard video-result card without
    // changing their saved canvas coordinates or ordering.
    for (const node of state.nodes.filter((item) => item.type === 'prompt')) {
      node.width = PROMPT_CARD_WIDTH;
      node.height = PROMPT_CARD_HEIGHT;
    }
    state.largeCardLayoutVersion = 2;
    return true;
  }
  let didMigrateLargeCards = migrateLargeCardLayout();
  function normalizeProjectName(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 48);
  }

  function explicitEpisodeNumberFromProjectName(value = committedProjectName) {
    const name = normalizeProjectName(value);
    const explicit = name.match(/第\s*(\d{1,4})\s*(?:集|话|章)/u)
      || name.match(/(?:^|[^\d])(\d{1,4})\s*(?:集|话|章)/u)
      || name.match(/^\s*(\d{1,4})\s*[-_]/u);
    return normalizeShotNumber(explicit?.[1]);
  }

  function episodeNumberFromProjectName(value = committedProjectName) {
    return explicitEpisodeNumberFromProjectName(value) || 1;
  }

  function explicitEpisodeNumberFromText(value = '') {
    const text = String(value || '');
    const explicit = text.match(/第\s*(\d{1,4})\s*(?:集|话|章)/u)
      || text.match(/(?:^|[\s【\[(])(?:集|话|章)\s*(\d{1,4})(?=$|[\s】\])：:._-])/u)
      || text.match(/(?:^|\n)\s*(\d{1,4})\s*[-_]\s*\d{1,4}(?=$|[\s：:._-])/u);
    return normalizeShotNumber(explicit?.[1]);
  }

  function cachedOutputName(job) {
    const localName = outputNameKeys(job).map((key) => state.outputNames[key]).find(Boolean);
    return String(localName || job?.customName || job?.request?.output_name || '').trim();
  }

  function episodeShotNumbersFromName(job) {
    const match = cachedOutputName(job).match(/(?:^|[^\d])(\d{1,4})\s*[-_/]\s*(\d{1,4})(?=$|[^\d])/u);
    return {
      episode: normalizeShotNumber(match?.[1]),
      shot: normalizeShotNumber(match?.[2]),
    };
  }

  function promptStoryboardNumbers(node) {
    const title = String(node?.title || '').match(/^第\s*(\d+)\s*集\s*[·・.\-]\s*分镜\s*(\d+)/u);
    return {
      episode: normalizeShotNumber(node?.sourceEpisodeNumber || title?.[1]),
      shot: normalizeShotNumber(node?.sourceShotNumber || title?.[2]),
    };
  }

  function promptSequenceLabel(node) {
    const numbers = promptStoryboardNumbers(node);
    return `${numbers.episode || explicitEpisodeNumberFromText(node?.prompt) || episodeNumberFromProjectName()}-${numbers.shot || normalizeShotNumber(node?.shotNumber) || 1}`;
  }

  function jobShotNumber(job) {
    const original = promptStoryboardNumbers(promptNodes().find(node => node.id === job?.canvasNodeId));
    if (original.shot) return original.shot;
    const named = episodeShotNumbersFromName(job).shot;
    if (named) return named;
    const stored = normalizeShotNumber(job?.shotNumber || job?.request?.shot_number);
    if (stored) return stored;
    const source = promptNodes().find((node) => node.id === job?.canvasNodeId);
    const sourceNumber = normalizeShotNumber(source?.shotNumber);
    if (sourceNumber) return sourceNumber;
    const index = currentJobs().indexOf(job);
    return index >= 0 ? index + 1 : 1;
  }

  function jobEpisodeNumber(job) {
    const original = promptStoryboardNumbers(promptNodes().find(node => node.id === job?.canvasNodeId));
    if (original.episode) return original.episode;
    const namedEpisode = episodeShotNumbersFromName(job).episode;
    if (namedEpisode) return namedEpisode;
    const storedEpisode = normalizeShotNumber(job?.episodeNumber || job?.request?.episode_number);
    if (storedEpisode > 1) return storedEpisode;
    const projectEpisode = explicitEpisodeNumberFromProjectName();
    if (projectEpisode) return projectEpisode;
    const source = promptNodes().find((node) => node.id === job?.canvasNodeId);
    const sourceEpisode = normalizeShotNumber(source?.episodeNumber || source?.settings?.episodeNumber);
    if (sourceEpisode) return sourceEpisode;
    const promptEpisode = explicitEpisodeNumberFromText([
      source?.title,
      source?.prompt,
      job?.shotTitle,
      job?.prompt,
      job?.request?.prompt,
    ].filter(Boolean).join('\n'));
    return promptEpisode || storedEpisode || episodeNumberFromProjectName();
  }

  function episodeShotLabel(job) {
    const episode = jobEpisodeNumber(job);
    const shot = jobShotNumber(job);
    if (episode && shot) return `${episode}-${shot}`;
    return shot ? `分镜${String(shot).padStart(2, '0')}` : '视频';
  }

  function safeDownloadName(value, fallback = '视频') {
    const normalized = normalizeTaskName(value, fallback)
      .replace(/[\u0000-\u001f<>:"/\\|?*]+/gu, '-')
      .replace(/[.\s]+$/gu, '')
      .slice(0, 120);
    return normalized || fallback;
  }

  function chooseVideoDownloadBaseName(numbered, displayed, automatic) {
    return displayed || automatic || numbered;
  }

  function videoDownloadBaseName(job) {
    const numbered = episodeShotLabel(job);
    const displayed = unifiedVideoName(job, numbered);
    const automatic = normalizeTaskName(
      defaultOutputName(job).replace(/\s*·\s*成片$/u, ''),
      numbered,
    );
    return chooseVideoDownloadBaseName(numbered, displayed, automatic);
  }

  function videoDownloadFilename(job) {
    const extension = job?.mediaKind === 'audio' ? 'mp3' : 'mp4';
    const fallback = job?.mediaKind === 'audio' ? '音频' : '视频';
    return `${safeDownloadName(videoDownloadBaseName(job), fallback)}.${extension}`;
  }

  function fallbackProjectName() {
    return normalizeProjectName(saved?.projectName) || (isLocalWorkspaceProject ? '未命名视频项目' : projectKey);
  }

  function setProjectNameEditing(editing) {
    projectNameEditing = Boolean(editing);
    projectName.readOnly = !projectNameEditing;
    projectName.dataset.editing = projectNameEditing ? 'true' : 'false';
  }

  committedProjectName = fallbackProjectName();
  projectName.value = committedProjectName;
  setProjectNameEditing(false);

  function canvasAccountIsActive() {
    return String(accountStorage.account()?.id || '') === String(videoContext.accountId);
  }

  function portableWorkbenchValue(value) {
    return JSON.parse(JSON.stringify(value, (key, item) => {
      if (key === 'file' || key === 'blob' || key === 'objectUrl') return undefined;
      if (typeof File !== 'undefined' && item instanceof File) return undefined;
      if (typeof Blob !== 'undefined' && item instanceof Blob) return undefined;
      if (typeof item === 'string' && /^(?:blob:|data:)/i.test(item)) return '';
      return item;
    }));
  }

  function remoteWorkbenchState() {
    return portableWorkbenchValue({
      schemaVersion: 1,
      nodes: state.nodes,
      ...(Object.keys(state.retiredStoryboardPrompts).length ? {retiredStoryboardPrompts: state.retiredStoryboardPrompts} : {}),
      ...(state.hiddenCanvasJobs.length ? {hiddenCanvasJobs: state.hiddenCanvasJobs} : {}),
      ...(state.groups.length ? { groups: state.groups } : {}),
      outputPositions: state.outputPositions,
      outputSizes: state.outputSizes,
      outputNames: state.outputNames,
      ...(state.canvasHistoryClearedAt ? {canvasHistoryClearedAt: state.canvasHistoryClearedAt} : {}),
      shotNumberCursor: state.shotNumberCursor,
      largeCardLayoutVersion: state.largeCardLayoutVersion,
    });
  }

  function remoteWorkbenchFingerprint(snapshot = remoteWorkbenchState()) {
    const clearTime = latestCanvasClearTime(snapshot.canvasHistoryClearedAt);
    if (clearTime) snapshot = {...snapshot, canvasHistoryClearedAt: clearTime};
    return JSON.stringify(snapshot);
  }

  function hasPortableWorkbenchData(snapshot) {
    return Boolean(
      snapshot?.nodes?.length
      || snapshot?.groups?.length
      || Object.keys(snapshot?.retiredStoryboardPrompts || {}).length
      || snapshot?.hiddenCanvasJobs?.length
      || Object.keys(snapshot?.outputNames || {}).length
      || Object.keys(snapshot?.outputPositions || {}).length
      || latestCanvasClearTime(snapshot?.canvasHistoryClearedAt)
    );
  }

  function applyRemoteWorkbenchState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return false;
    state.nodes = Array.isArray(snapshot.nodes)
      ? dedupeCanvasNodeIds(snapshot.nodes.map(normalizePersistedCanvasNode).filter(Boolean))
      : [];
    state.groups = normalizeCanvasGroups(snapshot.groups);
    state.retiredStoryboardPrompts = snapshot.retiredStoryboardPrompts || {};
    state.hiddenCanvasJobs = normalizeHiddenCanvasJobs(snapshot.hiddenCanvasJobs);
    state.outputPositions = snapshot.outputPositions && typeof snapshot.outputPositions === 'object' ? snapshot.outputPositions : {};
    state.outputSizes = snapshot.outputSizes && typeof snapshot.outputSizes === 'object' ? snapshot.outputSizes : {};
    state.outputNames = snapshot.outputNames && typeof snapshot.outputNames === 'object' ? snapshot.outputNames : {};
    state.canvasHistoryClearedAt = latestCanvasClearTime(snapshot.canvasHistoryClearedAt);
    state.shotNumberCursor = normalizeShotNumber(snapshot.shotNumberCursor);
    state.largeCardLayoutVersion = Number(snapshot.largeCardLayoutVersion || 0);
    didMigrateLargeCards = migrateLargeCardLayout() || didMigrateLargeCards;
    state.selectedId = '';
    state.selectedIds = [];
    state.composerOpen = false;
    return true;
  }

  function workbenchNodeLabel(node) {
    return normalizeTaskName(node?.title || node?.name, node?.type === 'prompt' ? '未命名视频卡片' : '未命名画布内容');
  }

  function workbenchConflictSummary(remoteSnapshot, localSnapshot) {
    const remoteNodes = new Map((remoteSnapshot?.nodes || []).map(node => [String(node?.id || ''), node]).filter(([id]) => id));
    const localNodes = new Map((localSnapshot?.nodes || []).map(node => [String(node?.id || ''), node]).filter(([id]) => id));
    const serverOnly = [...remoteNodes.entries()].filter(([id]) => !localNodes.has(id)).map(([, node]) => workbenchNodeLabel(node));
    const localOnly = [...localNodes.entries()].filter(([id]) => !remoteNodes.has(id)).map(([, node]) => workbenchNodeLabel(node));
    const changed = [...localNodes.entries()].filter(([id, node]) => remoteNodes.has(id) && JSON.stringify(remoteNodes.get(id)) !== JSON.stringify(node)).map(([, node]) => workbenchNodeLabel(node));
    return { serverOnly, localOnly, changed };
  }

  function mergeWorkbenchSnapshots(remoteSnapshot = {}, localSnapshot = {}) {
    if (hasNewerCanvasClear(remoteSnapshot, localSnapshot)) return portableWorkbenchValue(remoteSnapshot);
    const retiredStoryboardPrompts = {...(remoteSnapshot.retiredStoryboardPrompts || {}), ...(localSnapshot.retiredStoryboardPrompts || {})};
    const hiddenCanvasJobs = normalizeHiddenCanvasJobs([
      ...normalizeHiddenCanvasJobs(remoteSnapshot.hiddenCanvasJobs), ...normalizeHiddenCanvasJobs(localSnapshot.hiddenCanvasJobs),
    ]);
    const activeEntries = nodes => (nodes || []).map(node => [String(node?.id || ''), node])
      .filter(([id]) => id && !Object.hasOwn(retiredStoryboardPrompts, id));
    const remoteNodes = new Map(activeEntries(remoteSnapshot.nodes));
    const localNodes = new Map(activeEntries(localSnapshot.nodes));
    const usedIds = new Set([...remoteNodes.keys(), ...localNodes.keys()]);
    const mergedNodes = [];
    for (const [id, remoteNode] of remoteNodes) {
      const localNode = localNodes.get(id);
      if (!localNode) {
        mergedNodes.push(remoteNode);
        continue;
      }
      if (JSON.stringify(remoteNode) === JSON.stringify(localNode)) {
        mergedNodes.push(localNode);
      } else {
        let copyId = `server-copy-${id}`;
        let suffix = 2;
        while (usedIds.has(copyId)) copyId = `server-copy-${id}-${suffix++}`;
        usedIds.add(copyId);
        mergedNodes.push({
          ...remoteNode,
          id: copyId,
          title: `${workbenchNodeLabel(remoteNode)} · 服务器版本`,
          x: Number(remoteNode.x || 0) + 44,
          y: Number(remoteNode.y || 0) + 44,
        });
        mergedNodes.push(localNode);
      }
      localNodes.delete(id);
    }
    mergedNodes.push(...localNodes.values());
    const clearTime = latestCanvasClearTime(remoteSnapshot.canvasHistoryClearedAt, localSnapshot.canvasHistoryClearedAt);
    return portableWorkbenchValue({
      schemaVersion: Math.max(1, Number(remoteSnapshot.schemaVersion || 0), Number(localSnapshot.schemaVersion || 0)),
      nodes: mergedNodes,
      groups: removeReplacedGroupKeys(mergeCanvasGroups(remoteSnapshot.groups, localSnapshot.groups),
        new Set([...Object.keys(retiredStoryboardPrompts), ...hiddenCanvasJobs])),
      ...(hiddenCanvasJobs.length ? {hiddenCanvasJobs} : {}),
      ...(Object.keys(retiredStoryboardPrompts).length ? {retiredStoryboardPrompts} : {}),
      outputPositions: { ...(remoteSnapshot.outputPositions || {}), ...(localSnapshot.outputPositions || {}) },
      outputSizes: { ...(remoteSnapshot.outputSizes || {}), ...(localSnapshot.outputSizes || {}) },
      outputNames: { ...(remoteSnapshot.outputNames || {}), ...(localSnapshot.outputNames || {}) },
      ...(clearTime ? {canvasHistoryClearedAt: clearTime} : {}),
      shotNumberCursor: Math.max(normalizeShotNumber(remoteSnapshot.shotNumberCursor), normalizeShotNumber(localSnapshot.shotNumberCursor)),
      largeCardLayoutVersion: Math.max(Number(remoteSnapshot.largeCardLayoutVersion || 0), Number(localSnapshot.largeCardLayoutVersion || 0)),
    });
  }

  function renderWorkbenchConflict() {
    const conflict = remoteWorkbenchConflict;
    if (!conflict) {
      workbenchConflictPanel.hidden = true;
      workbenchConflictPanel.innerHTML = '';
      return;
    }
    const remoteLoaded = Boolean(conflict.remoteLoaded && conflict.remoteSnapshot && typeof conflict.remoteSnapshot === 'object');
    const localSnapshot = remoteWorkbenchState();
    const summary = remoteLoaded ? workbenchConflictSummary(conflict.remoteSnapshot, localSnapshot) : { serverOnly: [], localOnly: [], changed: [] };
    const detailItems = [
      ...summary.serverOnly.slice(0, 5).map(label => `<li><strong>服务器新增</strong><span>${safe(label)}</span></li>`),
      ...summary.localOnly.slice(0, 5).map(label => `<li><strong>本机新增</strong><span>${safe(label)}</span></li>`),
      ...summary.changed.slice(0, 6).map(label => `<li><strong>两边都修改</strong><span>${safe(label)}（保留本机原卡，并复制一张服务器版本卡）</span></li>`),
    ].join('');
    workbenchConflictPanel.innerHTML = `
      <div class="canvas-workbench-conflict-card">
        <div class="canvas-workbench-conflict-copy">
          <span class="canvas-workbench-conflict-kicker">多设备保存冲突</span>
          <h2 id="canvasWorkbenchConflictTitle">服务器和本机都有新修改</h2>
          <p>${remoteLoaded ? '系统尚未覆盖任何一边。选择前会保留本机恢复副本；“保留两边”不会拆分卡片内的提示词与素材引用。' : `服务器版本读取失败，当前禁止覆盖。${safe(conflict.loadError || '请重新读取后再选择。')}`}</p>
        </div>
        ${remoteLoaded ? `<details class="canvas-workbench-conflict-preview" ${detailItems ? 'open' : ''}>
          <summary>保留两边预览：服务器独有 ${summary.serverOnly.length}，本机独有 ${summary.localOnly.length}，两边均修改 ${summary.changed.length}</summary>
          ${detailItems ? `<ul>${detailItems}</ul>` : '<p>两边卡片内容相同，但保存版本号已变化。</p>'}
          <p>由于旧版本没有删除墓碑，某一边独有的卡片会保留，避免误删。</p>
        </details>` : '<div class="canvas-workbench-conflict-preview"><strong>尚未取得服务器快照</strong><p>不会把空状态当作服务器版本，也不会允许盲目覆盖。</p></div>'}
        <div class="canvas-workbench-conflict-actions">
          ${remoteLoaded ? '<button type="button" data-conflict-action="server">使用服务器版</button><button type="button" data-conflict-action="local">保留本机并覆盖</button><button type="button" class="primary" data-conflict-action="merge">保留两边卡片</button>' : '<button type="button" class="primary" data-conflict-action="reload">重新读取服务器版本</button>'}
        </div>
      </div>`;
    workbenchConflictPanel.hidden = false;
  }

  async function captureRemoteWorkbenchConflict(localSnapshot, error) {
    remoteWorkbenchConflict = {
      localSnapshot,
      remoteSnapshot: null,
      remoteLoaded: false,
      serverRevision: Math.max(0, Number(error?.data?.revision || remoteWorkbenchRevision || 0)),
      updatedAt: '',
      loadError: '',
    };
    try {
      const latest = await getJSON(`/api/projects/${encodeURIComponent(projectKey)}/video-workbench-state`);
      if (!latest?.state || typeof latest.state !== 'object') throw new Error('服务器没有返回可核对的工作台快照');
      if (hasNewerCanvasClear(latest.state, localSnapshot)) {
        try {
          accountStorage.setJSON(`${storageName}--conflict-backup`, {
            capturedAt: new Date().toISOString(), serverRevision: Number(latest.revision || 0), state: localSnapshot,
          });
        } catch (_) {}
        remember();
        applyRemoteWorkbenchState(latest.state);
        remoteWorkbenchRevision = Math.max(0, Number(latest.revision || 0));
        lastRemoteWorkbenchFingerprint = remoteWorkbenchFingerprint(latest.state);
        remoteWorkbenchConflict = null;
        remoteWorkbenchReady = true;
        resetWorkbenchSyncRetry();
        persist(true);
        renderNodes();
        updateTransform();
        saveState.textContent = '已同步清空后的画布';
        showToast('画布已在其他位置清空，已同步；本机旧内容已留作恢复副本');
        return;
      }
      remoteWorkbenchConflict.remoteSnapshot = latest.state;
      remoteWorkbenchConflict.remoteLoaded = true;
      remoteWorkbenchConflict.serverRevision = Math.max(remoteWorkbenchConflict.serverRevision, Number(latest?.revision || 0));
      remoteWorkbenchConflict.updatedAt = String(latest?.updated_at || '');
    } catch (loadError) {
      remoteWorkbenchConflict.loadError = loadError?.message || '读取服务器版本失败，请检查连接后重试。';
    }
    remoteWorkbenchReady = false;
    saveState.textContent = '等待选择多设备版本';
    renderWorkbenchConflict();
    showToast(remoteWorkbenchConflict.remoteLoaded ? '检测到另一台电脑的更新；请在顶部选择版本，两边内容都还没有被覆盖' : '检测到版本冲突，但服务器快照暂时读取失败；系统已停止覆盖，请重新读取');
  }

  async function reloadRemoteWorkbenchConflict() {
    const conflict = remoteWorkbenchConflict;
    if (!conflict) return;
    conflict.loadError = '';
    renderWorkbenchConflict();
    const button = workbenchConflictPanel.querySelector('[data-conflict-action="reload"]');
    if (button) button.disabled = true;
    try {
      const latest = await getJSON(`/api/projects/${encodeURIComponent(projectKey)}/video-workbench-state`);
      if (!latest?.state || typeof latest.state !== 'object') throw new Error('服务器没有返回可核对的工作台快照');
      conflict.remoteSnapshot = latest.state;
      conflict.remoteLoaded = true;
      conflict.serverRevision = Math.max(0, Number(latest?.revision || 0));
      conflict.updatedAt = String(latest?.updated_at || '');
      saveState.textContent = '等待选择多设备版本';
    } catch (error) {
      conflict.remoteLoaded = false;
      conflict.loadError = error?.message || '读取服务器版本失败，请检查连接后重试。';
    }
    renderWorkbenchConflict();
  }

  async function resolveRemoteWorkbenchConflict(action) {
    const conflict = remoteWorkbenchConflict;
    if (!conflict) return;
    if (action === 'reload') return reloadRemoteWorkbenchConflict();
    if (!conflict.remoteLoaded || !['server', 'local', 'merge'].includes(action)) return;
    const buttons = workbenchConflictPanel.querySelectorAll('button');
    buttons.forEach(button => { button.disabled = true; });
    const finishingConflictSave = remoteWorkbenchSavePromise;
    if (finishingConflictSave) await finishingConflictSave;
    const currentLocalSnapshot = remoteWorkbenchState();
    try {
      accountStorage.setJSON(`${storageName}--conflict-backup`, {
        capturedAt: new Date().toISOString(),
        serverRevision: conflict.serverRevision,
        state: currentLocalSnapshot,
      });
    } catch (_) {}
    remember();
    remoteWorkbenchRevision = Math.max(0, Number(conflict.serverRevision || 0));
    try {
      if (action === 'server') {
        applyRemoteWorkbenchState(conflict.remoteSnapshot);
        lastRemoteWorkbenchFingerprint = remoteWorkbenchFingerprint(conflict.remoteSnapshot);
        remoteWorkbenchConflict = null;
        remoteWorkbenchReady = true;
        persist(true);
        renderNodes();
        updateTransform();
        saveState.textContent = '已恢复服务器版';
        showToast('已恢复服务器版本；本机冲突内容已留作恢复副本，也可立即撤销');
      } else {
        const resolvedSnapshot = action === 'merge'
          ? mergeWorkbenchSnapshots(conflict.remoteSnapshot, currentLocalSnapshot)
          : currentLocalSnapshot;
        const clearTime = latestCanvasClearTime(conflict.remoteSnapshot.canvasHistoryClearedAt, currentLocalSnapshot.canvasHistoryClearedAt);
        if (clearTime) resolvedSnapshot.canvasHistoryClearedAt = clearTime;
        applyRemoteWorkbenchState(resolvedSnapshot);
        lastRemoteWorkbenchFingerprint = remoteWorkbenchFingerprint(conflict.remoteSnapshot);
        remoteWorkbenchConflict = null;
        remoteWorkbenchReady = false;
        persist(true);
        remoteWorkbenchReady = true;
        renderNodes();
        updateTransform();
        const savedResolution = await saveRemoteWorkbenchState();
        if (savedResolution) showToast(action === 'merge' && hasNewerCanvasClear(conflict.remoteSnapshot, currentLocalSnapshot) ? '已保留清空后的服务器画布；旧内容已留作恢复副本' : action === 'merge' ? '两边卡片均已保留并保存到账号；同卡冲突已复制为服务器版本卡' : '本机版本已明确覆盖服务器版本；覆盖前内容已留作恢复副本');
      }
    } finally {
      renderWorkbenchConflict();
      if (remoteWorkbenchConflict) buttons.forEach(button => { button.disabled = false; });
    }
  }

  workbenchConflictPanel.addEventListener('click', event => {
    const button = event.target.closest('[data-conflict-action]');
    if (!button) return;
    void resolveRemoteWorkbenchConflict(button.dataset.conflictAction);
  });

  function acknowledgeWorkbenchSave(snapshot, fingerprint, data) {
    if (!data || !Number.isFinite(Number(data.revision))) throw new Error('账号保存响应不完整');
    const normalized = data.state_normalized === true;
    if (normalized && (!data.state || typeof data.state !== 'object' || !Array.isArray(data.state.nodes))) throw new Error('账号素材修复响应不完整');
    const canonical = normalized ? portableWorkbenchValue(data.state) : snapshot;
    state.canvasHistoryClearedAt = latestCanvasClearTime(state.canvasHistoryClearedAt, canonical.canvasHistoryClearedAt);
    const canonicalFingerprint = remoteWorkbenchFingerprint(canonical);
    // A repair response belongs to the exact submitted snapshot. Never replace
    // edits made while it was in flight; the next PUT uses the new revision.
    if (normalized && canonicalFingerprint !== fingerprint && remoteWorkbenchFingerprint() === fingerprint) {
      state.nodes = Array.isArray(canonical.nodes) ? dedupeCanvasNodeIds(canonical.nodes) : [];
      state.groups = normalizeCanvasGroups(canonical.groups);
      state.retiredStoryboardPrompts = canonical.retiredStoryboardPrompts || {};
      state.hiddenCanvasJobs = normalizeHiddenCanvasJobs(canonical.hiddenCanvasJobs);
      state.outputPositions = canonical.outputPositions || {};
      state.outputSizes = canonical.outputSizes || {};
      state.outputNames = canonical.outputNames || {};
      state.shotNumberCursor = canonical.shotNumberCursor;
      state.largeCardLayoutVersion = canonical.largeCardLayoutVersion;
      renderNodes();
    }
    remoteWorkbenchRevision = Math.max(0, Number(data.revision));
    lastRemoteWorkbenchFingerprint = canonicalFingerprint;
  }

  async function saveRemoteWorkbenchState({ keepalive = false } = {}) {
    if (isLocalWorkspaceProject || !remoteWorkbenchReady || remoteWorkbenchConflict || remoteWorkbenchLoginRequired || storyboardReplacementPreviewPending || storyboardReplacementSaving || !canvasAccountIsActive()) return false;
    if (remoteWorkbenchSavePromise) return remoteWorkbenchSavePromise;
    const snapshot = remoteWorkbenchState();
    const fingerprint = remoteWorkbenchFingerprint(snapshot);
    if (!hasPortableWorkbenchData(snapshot) || fingerprint === lastRemoteWorkbenchFingerprint) return false;
    if (fingerprint === rejectedWorkbenchFingerprint || Date.now() < remoteWorkbenchRetryAfter) return false;
    let writeSucceeded = false;
    const operation = (async () => {
      const data = await getJSON(`/api/projects/${encodeURIComponent(projectKey)}/video-workbench-state`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: snapshot, expected_revision: remoteWorkbenchRevision }),
        keepalive,
      });
      if (!canvasAccountIsActive()) return false;
      acknowledgeWorkbenchSave(snapshot, fingerprint, data);
      resetWorkbenchSyncRetry();
      writeSucceeded = true;
      persist(true);
      refreshWorkbenchSaveLabel();
      return true;
    })();
    remoteWorkbenchSavePromise = operation.catch(async (error) => {
      if (!canvasAccountIsActive()) return false;
      if (Number(error?.status) === 409 || error?.data?.conflict) {
        await captureRemoteWorkbenchConflict(snapshot, error);
      } else handleWorkbenchSyncError(error, fingerprint);
      return false;
    }).finally(() => {
      remoteWorkbenchSavePromise = null;
      if (canvasAccountIsActive()) refreshWorkbenchSaveLabel();
      if (remoteWorkbenchConflict || !remoteWorkbenchReady || remoteWorkbenchLoginRequired || !canvasAccountIsActive()) return;
      if (!writeSucceeded) {
        // A different edit may have arrived during the rejected PUT. That new
        // snapshot is eligible for one save; the rejected content stays blocked.
        if (rejectedWorkbenchFingerprint === fingerprint && remoteWorkbenchFingerprint() !== fingerprint) scheduleRemoteWorkbenchSave();
        return;
      }
      const latestSnapshot = remoteWorkbenchState();
      const latestFingerprint = remoteWorkbenchFingerprint(latestSnapshot);
      if (!hasPortableWorkbenchData(latestSnapshot) || latestFingerprint === lastRemoteWorkbenchFingerprint) return;
      // Changes made while the previous PUT was in flight must receive their own
      // revisioned write; otherwise rapid multi-file uploads can appear locally
      // but be absent when the same project is opened on another device.
      setTimeout(() => { void saveRemoteWorkbenchState(); }, 0);
    });
    return remoteWorkbenchSavePromise;
  }

  function scheduleRemoteWorkbenchSave({ immediate = false, keepalive = false } = {}) {
    if (isLocalWorkspaceProject || !remoteWorkbenchReady || remoteWorkbenchConflict || storyboardReplacementPreviewPending || storyboardReplacementSaving) return;
    clearTimeout(remoteWorkbenchSaveTimer);
    if (immediate) void saveRemoteWorkbenchState({ keepalive });
    else remoteWorkbenchSaveTimer = setTimeout(() => { void saveRemoteWorkbenchState(); }, state.nodes.length > 150 ? 2500 : 900);
  }

  async function restoreRemoteWorkbenchState() {
    if (isLocalWorkspaceProject || !canvasAccountIsActive() || remoteWorkbenchRestoring || remoteWorkbenchConflict || remoteWorkbenchLoginRequired || remoteWorkbenchReadBlocked) return false;
    remoteWorkbenchRestoring = true;
    try {
      if (remoteWorkbenchRestoreBaseline === null) remoteWorkbenchRestoreBaseline = JSON.stringify(state.nodes);
      if (remoteWorkbenchGroupBaseline === null) remoteWorkbenchGroupBaseline = JSON.stringify(state.groups);
      const data = await getJSON(`/api/projects/${encodeURIComponent(projectKey)}/video-workbench-state`);
      if (!canvasAccountIsActive()) return false;
      if (!data || !Object.prototype.hasOwnProperty.call(data,'state') || !Number.isFinite(Number(data.revision))) throw new Error('账号画布响应不完整');
      if (data.state !== null && (typeof data.state !== 'object' || !Array.isArray(data.state.nodes))) throw new Error('账号画布格式不完整');
      const remoteSnapshot = data.state;
      const serverRevision = Math.max(0, Number(data.revision));
      const localSnapshot = remoteWorkbenchState();
      const localFingerprint = remoteWorkbenchFingerprint(localSnapshot);
      const localDirty = hasPortableWorkbenchData(localSnapshot) && Boolean(
        (lastRemoteWorkbenchFingerprint && localFingerprint !== lastRemoteWorkbenchFingerprint)
        || JSON.stringify(state.groups) !== remoteWorkbenchGroupBaseline
        || (JSON.stringify(state.nodes) !== remoteWorkbenchRestoreBaseline && state.nodes.some(n => n.type !== 'prompt' || String(n.prompt || '').trim() || n.mediaRefs?.length || (n.title && !/^视频[0-9]+$/.test(n.title))))
        || (!lastRemoteWorkbenchFingerprint && Boolean(saved?.nodes?.length))
      );
      if (remoteSnapshot && localDirty && remoteWorkbenchFingerprint(remoteSnapshot) !== localFingerprint && serverRevision !== remoteWorkbenchRevision) {
        await captureRemoteWorkbenchConflict(localSnapshot, {data:{revision:serverRevision}});
        return false;
      }
      if (storyboardEpisodeImport && storyboardReplacementPreviewPending) {
        previousEpisodeWorkbench = structuredClone(remoteSnapshot);
        episodeWorkbenchDirty = Boolean(remoteSnapshot && localDirty &&
          remoteWorkbenchFingerprint(remoteSnapshot) !== localFingerprint);
      }
      remoteWorkbenchRevision = serverRevision;
      remoteWorkbenchReady = true;
      resetWorkbenchSyncRetry();
      if (remoteSnapshot && !localDirty) {
        applyRemoteWorkbenchState(remoteSnapshot);
        if (storyboardEpisodeImport && storyboardReplacementPreviewPending) {
          episodeWorkbenchNodes = JSON.stringify([state.nodes, state.groups]);
        }
        lastRemoteWorkbenchFingerprint = remoteWorkbenchFingerprint(remoteSnapshot);
        persist(true);
        saveState.textContent = '已从账号恢复';
        return true;
      }
      if (!remoteSnapshot) lastRemoteWorkbenchFingerprint = '';
      scheduleRemoteWorkbenchSave({ immediate: true });
      refreshWorkbenchSaveLabel();
      return false;
    } catch (error) {
      remoteWorkbenchReady = false;
      handleWorkbenchSyncError(error, '__read__', { reading: true });
      return false;
    } finally {
      remoteWorkbenchRestoring = false;
      if (canvasAccountIsActive()) refreshWorkbenchSaveLabel();
    }
  }

  function persist(immediate = false) {
    if (!canvasAccountIsActive()) return false;
    saveState.textContent = '保存中';
    clearTimeout(saveTimer);
    const commit = () => {
      if (!canvasAccountIsActive()) return false;
      const fingerprint = remoteWorkbenchFingerprint();
      try {
        accountStorage.setJSON(storageName, { nodes: state.nodes, groups: state.groups, retiredStoryboardPrompts: state.retiredStoryboardPrompts, hiddenCanvasJobs: state.hiddenCanvasJobs, view: state.view, outputPositions: state.outputPositions, outputSizes: state.outputSizes, outputNames: state.outputNames, canvasHistoryClearedAt: state.canvasHistoryClearedAt, projectName: committedProjectName || '未命名视频项目', edgesVisible: state.edgesVisible, edgeModeVersion: 3, minimapCollapsed: state.minimapCollapsed, composerMode: state.composerMode, composerExpanded: state.composerExpanded, largeCardLayoutVersion: state.largeCardLayoutVersion, readableViewVersion: READABLE_VIEW_VERSION, shotNumberCursor: state.shotNumberCursor, remoteWorkbenchRevision, remoteWorkbenchSynced: fingerprint === lastRemoteWorkbenchFingerprint, completedImportViewKey });
        localWorkbenchSaved = true;
      } catch (error) {
        localWorkbenchSaved = false;
        // Local quota must never prevent the durable server write. Drop a stale
        // local cache only after this exact in-memory state is acknowledged.
        if (!isLocalWorkspaceProject && fingerprint === lastRemoteWorkbenchFingerprint) {
          try { accountStorage.remove(storageName); } catch {}
        }
        if (!localWorkbenchWarningShown) {
          localWorkbenchWarningShown = true;
          showToast(isLocalWorkspaceProject ? '本机缓存空间不足，画布尚未保存，请先导出备份' : '本机缓存不可用，正在保存到账号；同步完成前请勿关闭页面');
        }
      }
      refreshWorkbenchSaveLabel(fingerprint);
      scheduleRemoteWorkbenchSave({ immediate });
      return true;
    };
    if (immediate) return commit();
    else saveTimer = setTimeout(commit, 220);
    return true;
  }

  async function loadProjectName() {
    if (isLocalWorkspaceProject) {
      projectName.value = committedProjectName;
      saveState.textContent = '已保存到本机';
      return;
    }
    try {
      const project = await getJSON(`/api/projects/${encodeURIComponent(projectKey)}`);
      const backendName = normalizeProjectName(project?.name);
      if (!backendName) throw new Error('项目名称为空');
      committedProjectName = backendName;
      projectName.value = committedProjectName;
      persist(true);
    } catch (error) {
      projectName.value = committedProjectName;
      saveState.textContent = '名称读取失败';
      showToast(`项目名称读取失败：${error.message}。已保留本机名称`);
    }
  }

  function beginProjectNameEdit() {
    if (projectNameEditing || projectNameSavePromise) return;
    setProjectNameEditing(true);
    saveState.textContent = '编辑后按回车保存';
    projectName.focus();
    projectName.select();
  }

  function cancelProjectNameEdit() {
    if (!projectNameEditing) return;
    setProjectNameEditing(false);
    projectName.value = committedProjectName;
    saveState.textContent = isLocalWorkspaceProject ? '已保存到本机' : '已保存';
    projectName.blur();
  }

  async function commitProjectNameEdit() {
    if (!projectNameEditing) return projectNameSavePromise;
    if (projectNameSavePromise) return projectNameSavePromise;
    const previousName = committedProjectName;
    const nextName = normalizeProjectName(projectName.value);
    setProjectNameEditing(false);
    projectName.value = nextName || previousName;
    if (!nextName) {
      saveState.textContent = '名称保存失败';
      showToast('项目名称不能为空，已恢复原名称');
      projectName.blur();
      return null;
    }
    if (nextName === previousName) {
      saveState.textContent = isLocalWorkspaceProject ? '已保存到本机' : '已保存';
      projectName.blur();
      return null;
    }

    projectName.setAttribute('aria-busy', 'true');
    saveState.textContent = isLocalWorkspaceProject ? '正在保存到本机' : '正在保存项目名称';
    const operation = (async () => {
      try {
        let savedName = nextName;
        if (!isLocalWorkspaceProject) {
          const project = await getJSON(`/api/projects/${encodeURIComponent(projectKey)}/settings/name`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: nextName }),
          });
          savedName = normalizeProjectName(project?.name) || nextName;
        }
        committedProjectName = savedName;
        projectName.value = committedProjectName;
        persist(true);
        saveState.textContent = isLocalWorkspaceProject ? '已保存到本机' : '已保存';
        document.dispatchEvent(new CustomEvent('dreammanprojectrenamed', { detail: { projectId: projectKey, name: committedProjectName, localOnly: isLocalWorkspaceProject } }));
      } catch (error) {
        committedProjectName = previousName;
        projectName.value = previousName;
        persist(true);
        saveState.textContent = '名称保存失败';
        showToast(`项目名称保存失败：${error.message}。已恢复原名称`);
      } finally {
        projectName.removeAttribute('aria-busy');
        projectName.blur();
      }
    })();
    projectNameSavePromise = operation.finally(() => { projectNameSavePromise = null; });
    return projectNameSavePromise;
  }

  function snapshotState() {
    return JSON.stringify({ nodes: state.nodes, groups: state.groups, retiredStoryboardPrompts: state.retiredStoryboardPrompts, hiddenCanvasJobs: state.hiddenCanvasJobs, view: state.view, outputPositions: state.outputPositions, outputSizes: state.outputSizes, outputNames: state.outputNames, canvasHistoryClearedAt: state.canvasHistoryClearedAt });
  }

  function updateHistoryButtons() {
    if (undoButton) undoButton.disabled = undoStack.length === 0;
    if (redoButton) redoButton.disabled = redoStack.length === 0;
  }

  function remember() {
    undoStack.push(snapshotState());
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
    updateHistoryButtons();
  }

  function restoreSnapshot(serialized) {
    const next = JSON.parse(serialized);
    state.nodes = Array.isArray(next.nodes) ? dedupeCanvasNodeIds(next.nodes) : [];
    restoreCanvasGroups(next.groups);
    state.retiredStoryboardPrompts = next.retiredStoryboardPrompts || {};
    state.hiddenCanvasJobs = normalizeHiddenCanvasJobs(next.hiddenCanvasJobs);
    state.view = next.view || state.view;
    state.outputPositions = next.outputPositions || {};
    state.outputSizes = next.outputSizes || {};
    state.outputNames = next.outputNames || {};
    state.canvasHistoryClearedAt = latestCanvasClearTime(state.canvasHistoryClearedAt, next.canvasHistoryClearedAt);
    state.selectedId = '';
    state.selectedIds = [];
    syncLegacyPrompts();
    renderNodes();
    updateTransform();
    persist();
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(snapshotState());
    restoreSnapshot(undoStack.pop());
    updateHistoryButtons();
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshotState());
    restoreSnapshot(redoStack.pop());
    updateHistoryButtons();
  }

  function promptNodes() {
    return state.nodes.filter((node) => node.type === 'prompt');
  }

  function imageNode(role) {
    return state.nodes.find((node) => node.type === 'image' && node.role === role);
  }

  function currentJobs() {
    try {
      return Array.isArray(jobs) ? jobs : [];
    } catch (_) {
      return [];
    }
  }

  function latestCanvasClearTime(...values) {
    const timestamps = values.map(value => Date.parse(String(value || ''))).filter(Number.isFinite);
    return timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : '';
  }

  function hasNewerCanvasClear(remoteSnapshot = {}, localSnapshot = {}) {
    const remote = Date.parse(latestCanvasClearTime(remoteSnapshot.canvasHistoryClearedAt));
    const local = Date.parse(latestCanvasClearTime(localSnapshot.canvasHistoryClearedAt));
    return Number.isFinite(remote) && (!Number.isFinite(local) || remote > local);
  }

  function retiredStoryboardJob(job, records = state.retiredStoryboardPrompts) {
    const nodeId = String(job.canvasNodeId || job.request?.canvas_client_node_id || '');
    const explicitId = String(job.request?.canvas_client_node_id || job.request?.node_id || '');
    const hidesOutput = id => id && Object.hasOwn(records, id) && records[id]?.keepOutputs !== true;
    if (hidesOutput(nodeId) || hidesOutput(explicitId)) return true;
    if (job.request?.canvas_client_node_id || job.request?.node_id && !String(job.request.node_id).startsWith('submit:')) return false;
    const storyboardId = String(job.storyboardId || job.request?.storyboard_id || '');
    const shotId = String(job.storyShotId || job.request?.shot_id || '');
    const createdAt = Date.parse(String(job.createdAt || job.created_at || ''));
    return Boolean(storyboardId && shotId && Number.isFinite(createdAt) && Object.values(records).some(record =>
      record.keepOutputs !== true && record.storyboardId === storyboardId && record.shotId === shotId && createdAt <= record.replacedAt));
  }

  function normalizeHiddenCanvasJobs(keys) {
    return [...new Set((Array.isArray(keys) ? keys : []).filter(key => typeof key === 'string' &&
      /^job-(?:local|client|submit|provider):[^\r\n]+$/.test(key) && key.length <= 256))];
  }

  function canvasHideJobKeys(job) {
    const localId = String(job.localJobId || '');
    const taskId = String(job.id || '');
    const submitId = [job.request?.node_id, job.clientRequestId].find(id => typeof id === 'string' && id.startsWith('submit:'));
    const keys = [
      localId && 'job-local:' + localId,
      // 刷新前后两个 id 的角色会互换（本地视频 id ↔ na_jobs 任务 id），
      // 两个都记一份隐藏键，删掉的卡片才不会在下次打开时复活。
      taskId && taskId !== localId && 'job-local:' + taskId,
      job.clientId && 'job-client:' + job.clientId,
      submitId && 'job-submit:' + submitId,
      !localId && !submitId && job.id && 'job-provider:' + String(job.provider || '') + ':' + job.id,
    ];
    return normalizeHiddenCanvasJobs(keys);
  }

  // 删除画布上的任务时同步删掉服务端历史任务：客户端快照可能因多设备冲突或离线没保存成功，
  // 只靠隐藏键的话刷新后仍会从 /api/jobs 把这些视频重新铺回画布。
  function deleteCanvasJobsOnServer(jobList) {
    const ids = [...new Set((Array.isArray(jobList) ? jobList : [])
      .map(job => String(job?.localJobId || job?.id || '')).filter(Boolean))];
    for (const id of ids) {
      try {
        getJSON('/api/jobs/' + encodeURIComponent(id) + '?keep_video=1', { method: 'DELETE' }).catch(() => null);
      } catch (_) {}
    }
    return ids.length;
  }

  function hiddenCanvasJob(job) {
    return state.hiddenCanvasJobs.length > 0 && canvasHideJobKeys(job).some(key => state.hiddenCanvasJobs.includes(key));
  }

  function jobVisibleOnCanvas(job) {
    if (retiredStoryboardJob(job) || hiddenCanvasJob(job)) return false;
    const cutoff = Date.parse(state.canvasHistoryClearedAt);
    if (!Number.isFinite(cutoff)) return true;
    if (state.nodes.some(node => node.type === 'prompt' && String(node.id) === String(job.canvasNodeId || ''))) return true;
    const createdAt = Date.parse(String(job.createdAt || job.created_at || ''));
    return Number.isFinite(createdAt) ? createdAt > cutoff : !job.persisted;
  }

  function dreaminaPlaybackPatch(job, data) {
    if (!isSeedanceFlatVideoModel(job?.modelId || job?.settings?.modelId || job?.settings?.model_id || job?.request?.model_id)) return null;
    const response = data?.response;
    const fields = [data, data?.task, response, response?.task].filter(value => value && typeof value === 'object');
    const read = key => fields.find(value => value[key] != null && value[key] !== '')?.[key];
    const phase = String(read('dreamina_upscale_status') || '').toLowerCase();
    const previous = job.dreaminaUpscaleStatus;
    const knownPhase = ['pending', 'succeeded', 'failed'].includes(phase);
    if (!knownPhase || (phase === 'pending' && ['succeeded', 'failed'].includes(previous)) || (phase === 'failed' && previous === 'succeeded')) {
      return previous && job.url ? {status: previous === 'pending' ? 'running' : 'succeeded'} : null;
    }
    const original = String(read('original_video_url') || job.dreaminaOriginalUrl || '');
    const returnedUrl = String(read('video_url') || data?.task?.content?.url || read('result_url') || '');
    const url = phase === 'pending' ? original || returnedUrl || job.url : returnedUrl || (phase === 'failed' ? original || job.url : '');
    if (!url) return previous && job.url ? {status: previous === 'pending' ? 'running' : 'succeeded'} : null;
    return {
      status: phase === 'pending' ? 'running' : 'succeeded',
      url: job.mixedUrl || url,
      dreaminaUpscaleStatus: phase,
      dreaminaOriginalUrl: original || (phase === 'pending' ? url : ''),
      dreaminaMediaVersion: String(read('media_version') || (phase === previous ? job.dreaminaMediaVersion : '') || ''),
      submissionUncertain: false,
      pollingUncertain: false,
      canCancelGeneration: false,
    };
  }

  function dreaminaOriginalPlayable(job) {
    return Boolean(job?.url && job.dreaminaUpscaleStatus === 'pending');
  }

  function versionedJobMediaUrl(url, job) {
    if (!url || !job?.dreaminaMediaVersion) return url;
    try {
      const parsed = new URL(url, window.location.href);
      if (parsed.origin !== window.location.origin || !parsed.pathname.startsWith('/api/video/play/')) return url;
      parsed.searchParams.set('v', job.dreaminaMediaVersion);
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch (_) { return url; }
  }

  function jobPlaybackUrl(job) {
    return versionedJobMediaUrl(playbackUrl(job), job);
  }

  window.applyDreaminaOriginalPlayback = (job, data) => {
    const patch = dreaminaPlaybackPatch(job, data);
    if (!patch) return false;
    Object.assign(job, patch);
    return true;
  };
  window.isDreaminaOriginalPlayable = dreaminaOriginalPlayable;

  function jobsForPrompt(nodeOrId) {
    const isObject = Boolean(nodeOrId && typeof nodeOrId === 'object');
    const promptId = String(isObject ? nodeOrId.id || '' : nodeOrId || '');
    const shotKey = isObject ? String(nodeOrId.canonicalStoryboardShotId || '') : '';
    const shotNo = isObject ? Number(nodeOrId.shotNumber) || 0 : 0;
    if (!promptId && !shotKey && !shotNo) return [];
    const all = currentJobs();
    // 优先按分镜身份（分镜 id / 镜号）匹配：历史脏数据里节点 id 可能重复，
    // 只按 id 匹配会让任务串到同一张卡片，或完全对不上导致没有状态。
    if (shotKey || shotNo) {
      const byShot = all.filter(job => (
        (shotKey && String(job.storyShotId || '') === shotKey)
        || (shotNo && Number(job.shotNumber) === shotNo)
      ));
      if (byShot.length) return byShot;
    }
    if (!promptId) return [];
    return all.filter((job) => String(job.canvasNodeId || '') === promptId);
  }

  // 找出某个任务对应的分镜提示词节点：优先按分镜身份（分镜 id / 镜号），
  // 再退回 canvasNodeId。历史数据里 canvasNodeId 可能指向同一个重复 id，
  // 只按 id 会把所有任务都算到第一张卡片上。
  function sourceNodeForJob(job, promptList) {
    if (!job) return null;
    const list = Array.isArray(promptList) ? promptList : [...(promptList?.values ? promptList.values() : [])];
    const shotKey = String(job.storyShotId || '');
    if (shotKey) {
      const hit = list.find(node => String(node.canonicalStoryboardShotId || '') === shotKey);
      if (hit) return hit;
    }
    const shotNo = Number(job.shotNumber) || 0;
    if (shotNo) {
      const hit = list.find(node => Number(node.shotNumber) === shotNo);
      if (hit) return hit;
    }
    return list.find(node => String(node.id) === String(job.canvasNodeId || '')) || null;
  }

  function latestJobForPrompt(nodeOrId) {
    const related = jobsForPrompt(nodeOrId);
    if (!related.length) return null;
    const active = related.find((job) => String(job.clientId || '') === String(activeCreatorJobId || ''));
    if (active) return active;
    const primary = related.some((job) => job.mediaKind !== 'audio') ? related.filter((job) => job.mediaKind !== 'audio') : related;
    const dated = primary
      .map((job, index) => ({ job, index, time: Date.parse(String(job.createdAt || job.created_at || '')) }))
      .filter((entry) => Number.isFinite(entry.time));
    if (dated.length) return dated.sort((first, second) => first.time - second.time || first.index - second.index).at(-1).job;
    return primary.at(-1);
  }

  function replacementJobForPrompt(nodeOrId) {
    const related = jobsForPrompt(nodeOrId).filter((job) => {
      if (job.mediaKind === 'audio' || retiredStoryboardJob(job) || hiddenCanvasJob(job)) return false;
      const terminalFailure = ['failed', 'fail', 'cancelled', 'canceled', 'expired'].includes(String(job.status || '').toLowerCase());
      const completed = terminalFailure || String(job.status || '').toLowerCase() === 'succeeded';
      const created = Date.parse(String(job.createdAt || job.created_at || ''));
      if (completed && nodeOrId?.quotaHistoryHiddenThrough && !(created > nodeOrId.quotaHistoryHiddenThrough)) return false;
      return !terminalFailure || Boolean(job.quotaFailure) || job.submissionUncertain || job.pollingUncertain;
    });
    if (!related.length) return null;
    return related
      .map((job, index) => ({ job, index, time: Date.parse(String(job.createdAt || job.created_at || '')) }))
      .sort((first, second) => {
        const firstTime = Number.isFinite(first.time) ? first.time : -1;
        const secondTime = Number.isFinite(second.time) ? second.time : -1;
        return firstTime - secondTime || first.index - second.index;
      })
      .at(-1)?.job || null;
  }

  const VIDEO_STATUS_LABELS = {
    draft: '等待创作',
    waiting: '排队等待',
    submitting: '正在提交',
    queued: '等待生成',
    queueing: '等待生成',
    preparing: '准备素材中',
    running: '正在生成',
    processing: '正在生成',
    generating: '正在生成',
    succeeded: '生成完成',
    completed: '生成完成',
    success: '生成完成',
    failed: '生成失败',
    fail: '生成失败',
    error: '生成失败',
    cancelled: '任务已取消',
    canceled: '任务已取消',
    expired: '已过期',
  };
  function videoStatusLabel(status) {
    return VIDEO_STATUS_LABELS[String(status || '').toLowerCase()] || String(status || '等待创作');
  }

  function creatorStatusText(job) {
    const status = String(job?.status || 'draft');
    if (!job) return '等待创作';
    if (dreaminaOriginalPlayable(job)) return '原片已就绪 · 超分中';
    if (job.dreaminaUpscaleStatus === 'failed' && job.url) return '原片已就绪 · 超分未完成';
    if (videoGenerationStatusOnly(job)) return videoStatusLabel(status || 'running');
    if (job.quotaFailure) return '额度耗尽';
    if (job.submissionUncertain) return '提交待确认';
    if (job.pollingUncertain) return '状态待确认';
    return videoStatusLabel(status);
  }

  function creatorEmptyMarkup() {
    return `<div class="canvas-creator-empty"><span class="canvas-creator-empty-icon" aria-hidden="true">▶</span><strong>生成的视频会显示在这里</strong><p>添加参考图并填写提示词，点击下方“生成视频”即可开始。</p></div>`;
  }

  // 视频编辑工具栏：图标 + 文字，默认全部可见（不再依赖 hover 才显示）。
  const MEDIA_ACTION_DEFS = [
    ['advanced', '高级编辑', '<path d="M4 7h10M4 12h6M4 17h13"/><circle cx="17" cy="7" r="2"/><circle cx="13" cy="12" r="2"/><circle cx="19" cy="17" r="2"/>'],
    ['upscale', '超分', '<path d="M4 14V6a2 2 0 0 1 2-2h8"/><path d="M20 10v8a2 2 0 0 1-2 2h-8"/><path d="m13 13 4-4m0 0h-3.2M17 9v3.2"/>'],
    ['remove-subtitles', '去字幕', '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7.5 15h4M14.5 15h2"/><path d="M4.5 19.5 19.5 4.5"/>'],
    ['clip', '剪辑', '<circle cx="6.5" cy="6.5" r="2.4"/><circle cx="6.5" cy="17.5" r="2.4"/><path d="M8.6 8.2 19 18M19 6 8.6 15.8"/>'],
    ['preview', '预览', '<path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12S18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.6"/>'],
    ['download', '下载', '<path d="M12 3.5v11m0 0 4-4m-4 4-4-4M4.5 19.5h15"/>'],
    ['audio', '音频', '<path d="M4 10.5v3M8 7.5v9M12 4.5v15M16 8v8M20 10.5v3"/>', '分离音频'],
  ];

  function videoHoverActionsMarkup(job, variant = 'overlay') {
    const clientId = safe(job?.clientId || '');
    const buttons = MEDIA_ACTION_DEFS.map(([action, label, icon, hint]) => `<button type="button" data-media-action="${action}" title="${hint || label}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icon}</svg><span>${label}</span></button>`).join('');
    const className = variant === 'bar' ? 'canvas-node-toolbar' : 'canvas-video-hover-actions';
    return `<div class="${className}" role="toolbar" aria-label="视频编辑工具栏" data-job-client-id="${clientId}">${buttons}</div>`;
  }

  // 参数行拆成独立标签，统一成「模型 · 模式 · 分辨率 · 时长 · 比例」的阅读顺序。
  function canvasVideoSpecTokens(job) {
    const raw = String(canvasVideoJobSpec(job) || '');
    const noise = new Set([outputDisplayName(job), episodeShotLabel(job)].filter(Boolean).map((item) => String(item).trim()));
    return raw.split(/[\/·|]/).map((item) => item.trim()).filter((item) => item && !noise.has(item) && !/^分镜\s*\d+$/.test(item));
  }

  function canvasVideoSpecMarkup(job) {
    const tokens = canvasVideoSpecTokens(job);
    if (!tokens.length) return '';
    const [model, ...rest] = tokens;
    return `<span class="canvas-node-spec-token is-model">${safe(model)}</span>${rest.length ? `<span class="canvas-node-spec-rest">· ${safe(rest.join(' · '))}</span>` : ''}`;
  }

  function creatorResultMarkup(job) {
    if (!job) return creatorEmptyMarkup();
    const status = String(job.status || 'waiting');
    const statusText = creatorStatusText(job);
    const progress = jobProgress(job);
    const progressLabel = job.progressSource === 'provider' || status === 'succeeded' ? `${progress}%` : `预计 ${progress}%`;
    const submissionUncertain = Boolean(job.submissionUncertain);
    const pollingUncertain = Boolean(job.pollingUncertain);
    const uncertain = submissionUncertain || pollingUncertain;
    const message = publicVideoErrorMessage(job.error || job.queueMessage || (status === 'failed' ? '生成失败，请保留当前素材并重试。' : '任务已提交，结果会自动显示在这里。'), job);
    const clientId = safe(job.clientId || '');
    const hasCharged = job.chargedCredits !== undefined && job.chargedCredits !== null;
    const hasEstimated = job.estimatedCredits !== undefined && job.estimatedCredits !== null;
    const credits = hasCharged ? Number(job.chargedCredits || 0) : Number(job.estimatedCredits || 0);
    const creditLabel = hasCharged ? `本次消耗 ${formatCredits(credits)} 积分` : hasEstimated ? `预计 ${formatCredits(credits)} 积分` : '';
    if (videoGenerationStatusOnly(job)) {
      return `<div class="canvas-creator-pending" data-job-client-id="${clientId}" role="status"><span class="canvas-creator-state-icon" aria-hidden="true">◌</span><strong>${safe(statusText)}</strong>${creditLabel ? `<small>${safe(creditLabel)}</small>` : ''}</div>`;
    }
    if (job.url) {
      if (job.mediaKind === 'audio') {
        return `<div class="canvas-creator-media audio" data-job-client-id="${clientId}"><audio controls preload="metadata" src="${safe(job.url)}"></audio><div class="canvas-creator-result-meta"><strong>${safe(statusText)}</strong><span>${safe(creditLabel)}</span></div></div>`;
      }
      const videoName = outputDisplayName(job);
      return `<div class="canvas-creator-media" data-job-client-id="${clientId}"><div class="canvas-creator-video-stage"><video controls controlslist="nodownload" playsinline preload="none" src="${safe(jobPlaybackUrl(job))}" data-creator-video-preview title="双击放大预览"></video>${videoHoverActionsMarkup(job)}</div><div class="canvas-creator-result-meta"><div><strong>${safe(videoName)}</strong><span>${safe(statusText)} · ${safe(canvasVideoJobSpec(job, publicVideoJobModelName(job)))}</span></div><span>${safe(creditLabel)}</span></div><div class="canvas-creator-result-actions"><button type="button" data-output-use-reference="${clientId}">作为参考</button><button type="button" data-reuse-job="${clientId}">重新生成</button><button type="button" data-download-job="${clientId}">下载视频</button><button type="button" class="danger" data-delete-job="${clientId}" ${dreaminaOriginalPlayable(job) ? 'disabled title="后台处理中"' : ''}>删除结果</button></div></div>`;
    }
    const failed = ['failed', 'cancelled', 'expired'].includes(status);
    const canCancel = job.provider === 'comfyui-local' && job.id && !['succeeded', 'failed', 'cancelled'].includes(status);
    const retryLabel = pollingUncertain ? '继续查询' : submissionUncertain ? '安全继续' : job.upscaleRetryable ? '重试超分' : '重试生成';
    const retryBlocked = !uncertain && job.upscaleStage === 'upscale' && !job.upscaleRetryable;
    // 审核/其它失败：请求编号一键复制 + 逐项排查入口（都由用户点击触发，不自动重试）。
    const failureText = String(job.error || '');
    const requestId = String(job.requestId || (/请求编号[:：]\s*([A-Za-z0-9_.-]+)/.exec(failureText) || [])[1] || '');
    const auditFailed = /input_policy_rejected|未通过审核|内容审核|policy_rejected/i.test(failureText);
    const diagnosisActions = (failed && (auditFailed || requestId))
      ? `${requestId ? `<button type="button" data-copy-request-id="${safe(requestId)}">复制请求编号</button>` : ''}<button type="button" data-diagnose-job="${clientId}">逐项排查</button>`
      : '';
    const failedActions = failed
      ? `<button type="button" data-retry-job="${clientId}" ${retryBlocked ? 'disabled title="超分任务状态仍待确认，暂不可重试"' : ''}>${retryLabel}</button>${diagnosisActions}${uncertain ? '<button type="button" disabled title="先安全核对后台后才能删除">状态待确认</button>' : `<button type="button" data-delete-job="${clientId}">删除结果</button>`}`
      : '';
    return `<div class="canvas-creator-pending ${failed ? 'failed' : ''}" data-job-client-id="${clientId}" ${failed || uncertain ? '' : `role="progressbar" aria-label="视频生成进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"`}><span class="canvas-creator-state-icon" aria-hidden="true">${failed ? '!' : '◌'}</span>${failed || uncertain ? '' : `<span class="canvas-creator-progress-value">${safe(progressLabel)}</span>`}<strong>${safe(statusText)}</strong><p>${safe(message)}</p>${failedActions}${canCancel ? `<button type="button" data-cancel-job="${safe(job.id)}">取消任务</button>` : ''}${videoGenerationCancelMarkup(job,safe,'') }<div class="canvas-creator-progress" ${failed || uncertain ? 'hidden' : ''}><span style="width:${progress}%"></span></div><small>${safe(creditLabel)}</small></div>`;
  }

  function generationFailureMessage(job) {
    if (!job || !['failed', 'fail', 'expired'].includes(String(job.status || '').toLowerCase())) return '';
    return publicVideoErrorMessage(job.error || job.queueMessage || '视频生成失败，请检查当前设置后重试。', job);
  }

  const announcedGenerationFailures = new Set();
  // 平台返回实时透传：画布上任何一个任务失败都立刻用平台原文提示一次，
  // 不再只提示当前打开的那个镜头；首次载入的历史失败不重复弹窗。
  let canvasFailureAnnounceReady = false;
  function announceCanvasJobFailures(list) {
    for (const job of (Array.isArray(list) ? list : currentJobs())) {
      if (!job || !['failed', 'fail', 'expired'].includes(String(job.status || '').toLowerCase())) continue;
      if (!jobVisibleOnCanvas(job)) continue;
      const failure = generationFailureMessage(job);
      if (!failure) continue;
      const key = `${job.clientId || job.localJobId || job.id}:${failure}`;
      if (announcedGenerationFailures.has(key)) continue;
      announcedGenerationFailures.add(key);
      if (!canvasFailureAnnounceReady) continue;
      showToast(`${job.displayName || job.title || '视频任务'}：${failure}`);
    }
    canvasFailureAnnounceReady = true;
  }
  function syncComposerGenerationFeedback() {
    if (!composer) return;
    let feedback = composer.querySelector('#canvasGenerationFeedback');
    if (!feedback) {
      feedback = document.createElement('p');
      feedback.id = 'canvasGenerationFeedback';
      feedback.setAttribute('role', 'status');
      feedback.setAttribute('aria-live', 'polite');
      feedback.style.cssText = 'flex:0 0 auto;margin:0 12px 8px;padding:9px 11px;max-height:96px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid rgba(255,135,147,.3);border-radius:8px;background:#28171b;color:#ffc0c8;font-size:12px;line-height:1.5';
      composer.querySelector('.canvas-composer-foot')?.before(feedback);
    }
    const node = state.composerOpen ? selectedPromptNode() : null;
    const job = node ? latestJobForPrompt(node) : null;
    const failure = generationFailureMessage(job);
    const blocked = node ? String(composerGenerate?.dataset.disabledReason || '') : '';
    const message = [failure, blocked].filter(Boolean).join('\n');
    feedback.hidden = !message;
    if (feedback.textContent !== message) feedback.textContent = message;
    if (composerGenerate) {
      if (message) composerGenerate.setAttribute('aria-describedby', feedback.id);
      else composerGenerate.removeAttribute('aria-describedby');
    }
    if (failure) {
      const key = `${job.clientId || job.localJobId || node.id}:${failure}`;
      if (!announcedGenerationFailures.has(key)) {
        announcedGenerationFailures.add(key);
        showToast(`${node.title || '当前镜头'}：${failure}`);
      }
    }
  }

  function syncCreatorPreview() {
    syncComposerGenerationFeedback();
    if (!creatorPreview || !creatorVersions) return;
    const node = selectedPromptNode();
    const job = state.composerOpen && node ? latestJobForPrompt(node) : null;
    const renderKey = job
      ? [node?.id, job.clientId, job.status, jobPlaybackUrl(job), job.dreaminaUpscaleStatus,
        ...(dreaminaOriginalPlayable(job) ? [] : [job.error, job.queueMessage, job.eta, job.progress, job.progressSource, jobProgress(job)]),
        job.chargedCredits, job.estimatedCredits, job.submissionUncertain, job.pollingUncertain, job.upscaleStage, job.upscaleRetryable, job.canCancelGeneration, job.cancelGenerationBusy, job.quotaFailure].map((value) => String(value || '')).join('|')
      : `empty:${node?.id || ''}`;
    if (creatorPreview.dataset.renderKey !== renderKey) {
      creatorPreview.innerHTML = creatorResultMarkup(job);
      creatorPreview.dataset.renderKey = renderKey;
    }
    const related = node ? jobsForPrompt(node) : [];
    creatorVersions.hidden = related.length < 2;
    creatorVersions.innerHTML = related.length < 2 ? '' : `<span>生成版本</span>${related.map((item, index) => `<button type="button" data-creator-version="${safe(item.clientId)}" aria-pressed="${String(item.clientId) === String(job?.clientId)}">版本 ${String(index + 1).padStart(2, '0')} · ${safe(creatorStatusText(item))}</button>`).join('')}`;
  }

  function rectanglesOverlap(first, second, gap = 28) {
    return first.x < second.x + second.width + gap
      && first.x + first.width + gap > second.x
      && first.y < second.y + second.height + gap
      && first.y + first.height + gap > second.y;
  }

  function findNonOverlappingPosition(width, height, occupied, preferred = { x: 560, y: 180 }) {
    const blocked = Array.isArray(occupied) ? occupied : [];
    const fits = (x, y) => !blocked.some((rect) => rectanglesOverlap({ x, y, width, height }, rect));
    const originX = Number(preferred?.x ?? 560);
    const originY = Number(preferred?.y ?? 180);
    if (fits(originX, originY)) return { x: originX, y: originY };
    const stepX = Math.max(430, width + 50);
    const stepY = Math.max(320, height + 50);
    for (let row = 0; row < 160; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        const x = originX + column * stepX;
        const y = originY + row * stepY;
        if (fits(x, y)) return { x, y };
      }
    }
    return { x: originX, y: originY + 160 * stepY };
  }

  function occupiedCanvasRectangles() {
    return state.nodes.filter((node) => SHOW_FRAME_REFERENCE_NODES || !(node.type === 'image' && node.role)).map((node) => {
      const dimensions = canvasNodeDimensions(node);
      return {
        id: node.id,
        x: Number(node.x || 0),
        y: Number(node.y || 0),
        width: dimensions.width,
        height: dimensions.height,
      };
    });
  }

  function outputNameKeys(job) {
    return [
      job?.localJobId ? `local:${job.localJobId}` : '',
      job?.id ? `task:${job.id}` : '',
      job?.clientId ? `client:${job.clientId}` : '',
    ].filter(Boolean);
  }

  function defaultOutputName(job) {
    const source = promptNodes().find((node) => node.id === job?.canvasNodeId);
    const numberedFallback = episodeShotLabel(job);
    const base = normalizeTaskName(source?.title || job?.shotTitle || job?.request?.shot_title, numberedFallback);
    const siblings = job?.canvasNodeId ? currentJobs().filter((item) => item.canvasNodeId === job.canvasNodeId) : [job];
    const versionIndex = Math.max(0, siblings.indexOf(job));
    return siblings.length > 1 ? `${base} · 版本${versionIndex + 1}` : base;
  }

  function outputDisplayName(job) {
    const savedName = cachedOutputName(job);
    const original = promptStoryboardNumbers(promptNodes().find(node => node.id === job?.canvasNodeId));
    if (original.episode && original.shot && /^第\d+集\s*·\s*分镜\d+$/u.test(savedName)) {
      return `第${original.episode}集·分镜${String(original.shot).padStart(2, '0')}`;
    }
    return normalizeTaskName(savedName, defaultOutputName(job));
  }

  function unifiedVideoName(job, fallback = '视频') {
    return normalizeTaskName(outputDisplayName(job).replace(/\s*·\s*成片$/u, ''), fallback);
  }

  function syncUnifiedVideoName(job, prompt) {
    if (!job || !prompt) return '';
    const name = unifiedVideoName(job, prompt.title || '视频');
    job.customName = name;
    job.displayName = name;
    for (const key of outputNameKeys(job)) state.outputNames[key] = name;
    if (/^视频\s*\d+$/u.test(String(prompt.title || '').trim()) && !/^视频\s*\d+$/u.test(name)) prompt.title = name;
    return name;
  }

  function syncOutputNameAliases(job) {
    const keys = outputNameKeys(job);
    const existing = cachedOutputName(job);
    if (!existing) return false;
    const name = normalizeTaskName(existing, defaultOutputName(job));
    let changed = false;
    for (const key of keys) {
      if (state.outputNames[key] !== name) {
        state.outputNames[key] = name;
        changed = true;
      }
    }
    job.customName = name;
    return changed;
  }

  function setOutputDisplayName(job, value) {
    if (!job) return '';
    const name = normalizeTaskName(value, defaultOutputName(job));
    job.customName = name;
    for (const key of outputNameKeys(job)) state.outputNames[key] = name;
    job.displayName = name;
    refreshJobSequenceLabels(job);
    persist();
    scheduleJobCanvasMetadataSync(job);
    return name;
  }

  function syncReplacementPromptTitle(input, value) {
    const promptId = String(input?.closest?.('[data-replaces-prompt]')?.dataset.replacesPrompt || '');
    if (!promptId) return null;
    const prompt = state.nodes.find((node) => node.type === 'prompt' && String(node.id) === promptId);
    if (!prompt) return null;
    prompt.title = normalizeTaskName(value, prompt.title || nextDefaultPromptName());
    refreshInheritedOutputNames(prompt.id);
    persist();
    return prompt;
  }

  function refreshJobSequenceLabels(job) {
    if (!job) return;
    const sequenceLabel = episodeShotLabel(job);
    const status = job.status || 'waiting';
    const statusText = creatorStatusText(job);
    const outputInput = nodesLayer.querySelector(`[data-output-title="${CSS.escape(String(job.clientId || ''))}"]`);
    const outputLabel = outputInput?.closest('.canvas-node[data-type="output"]')?.querySelector('.canvas-node-kind');
    if (outputLabel) outputLabel.textContent = `${sequenceLabel} · ${statusText}`;
    const sourceCard = job.canvasNodeId
      ? nodesLayer.querySelector(`.canvas-node[data-type="prompt"][data-node-id="${CSS.escape(String(job.canvasNodeId))}"]`)
      : null;
    const sourceLabel = sourceCard?.querySelector('.canvas-node-kind');
    if (sourceLabel) sourceLabel.textContent = sequenceLabel;
  }

  function portableJobCanvasMetadata(job) {
    if (!job?.localJobId) return null;
    const source = promptNodes().find((node) => String(node.id) === String(job.canvasNodeId || ''));
    const namedNumbers = episodeShotNumbersFromName(job);
    const explicitShot = normalizeShotNumber(
      promptStoryboardNumbers(source).shot || namedNumbers.shot || job?.request?.shot_number || job?.shotNumber || source?.shotNumber,
    );
    const explicitEpisode = normalizeShotNumber(
      namedNumbers.episode
      || job?.request?.episode_number
      || job?.episodeNumber
      || source?.episodeNumber
      || source?.settings?.episodeNumber
      || explicitEpisodeNumberFromProjectName()
      || (explicitShot ? episodeNumberFromProjectName() : 0),
    );
    const explicitName = cachedOutputName(job)
      || String(source?.title || job?.shotTitle || job?.request?.shot_title || '').trim();
    const payload = {};
    if (explicitName) payload.output_name = normalizeTaskName(explicitName, episodeShotLabel(job));
    if (explicitEpisode) payload.episode_number = explicitEpisode;
    if (explicitShot) payload.shot_number = explicitShot;
    if (source?.id) payload.canvas_client_node_id = String(source.id);
    const shotTitle = String(job?.request?.shot_title || job?.shotTitle || source?.title || '').trim();
    if (shotTitle) payload.shot_title = shotTitle.slice(0, 120);
    return Object.keys(payload).length ? payload : null;
  }

  const pendingJobMetadataWrites = new Map();
  let jobMetadataWriterRunning = false;
  function enqueueJobCanvasMetadata(job) {
    pendingJobMetadataWrites.set(String(job.localJobId), job);
    void drainJobCanvasMetadata();
  }
  async function drainJobCanvasMetadata() {
    if (jobMetadataWriterRunning) return;
    jobMetadataWriterRunning = true;
    try {
      while (pendingJobMetadataWrites.size) {
        const [id, job] = pendingJobMetadataWrites.entries().next().value;
        pendingJobMetadataWrites.delete(id);
        await saveJobCanvasMetadata(job);
      }
    } finally { jobMetadataWriterRunning = false; }
  }

  async function saveJobCanvasMetadata(job) {
    const payload = portableJobCanvasMetadata(job);
    if (!payload || !canvasAccountIsActive()) return false;
    const jobId = String(job.localJobId || '');
    if (!jobId || jobId === 'undefined' || jobId === 'null') return false;
    const fingerprint = JSON.stringify(payload);
    if (lastJobMetadataPayloads.get(jobId) === fingerprint) return false;
    if (job.request && Object.entries(payload).every(([key, value]) => job.request[key] === value)) {
      lastJobMetadataPayloads.set(jobId, fingerprint);
      return false;
    }
    try {
      const data = await getJSON(`/api/jobs/${encodeURIComponent(jobId)}/canvas-metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: fingerprint,
      });
      const savedRequest = data?.job?.request;
      if (savedRequest && typeof savedRequest === 'object') {
        job.request = { ...(job.request || {}), ...savedRequest };
        job.shotNumber = normalizeShotNumber(savedRequest.shot_number) || job.shotNumber;
        job.episodeNumber = normalizeShotNumber(savedRequest.episode_number) || job.episodeNumber;
        job.customName = normalizeTaskName(savedRequest.output_name, job.customName || '') || job.customName;
      }
      lastJobMetadataPayloads.set(jobId, fingerprint);
      return true;
    } catch (error) {
      if (Number(error?.status) !== 404) saveState.textContent = '本机已保存，任务名称待同步';
      return false;
    }
  }

  function scheduleJobCanvasMetadataSync(job, { immediate = false } = {}) {
    if (storyboardEpisodeImport && storyboardReplacementPreviewPending) return;
    const jobId = String(job?.localJobId || '');
    if (!jobId) return;
    clearTimeout(jobMetadataSyncTimers.get(jobId));
    if (immediate) {
      jobMetadataSyncTimers.delete(jobId);
      enqueueJobCanvasMetadata(job);
      return;
    }
    jobMetadataSyncTimers.set(jobId, setTimeout(() => {
      jobMetadataSyncTimers.delete(jobId);
      enqueueJobCanvasMetadata(job);
    }, 900));
  }

  function hasCustomOutputName(job) {
    return Boolean(cachedOutputName(job));
  }

  function refreshInheritedOutputNames(sourceNodeId) {
    for (const job of currentJobs().filter((item) => item.canvasNodeId === sourceNodeId && !hasCustomOutputName(item))) {
      const name = defaultOutputName(job);
      job.displayName = name;
      const input = nodesLayer.querySelector(`[data-output-title="${CSS.escape(String(job.clientId || ''))}"]`);
      if (input && input !== document.activeElement) input.value = name;
    }
  }

  function jobDuration(job) {
    const requestDuration = Number(job?.request?.duration || job?.duration || 0);
    if (Number.isFinite(requestDuration) && requestDuration > 0) return requestDuration;
    const match = String(job?.spec || '').match(/(\d+(?:\.\d+)?)s\b/i);
    return Number(match?.[1] || 0);
  }

  function jobResolution(job) {
    const declared = String(job?.request?.resolution || job?.resolution || '').toUpperCase();
    if (declared) return declared;
    return String(job?.spec || '').match(/(?:^|[\s/·])(480P|720P|768P|1080P|2K|4K)(?:$|[\s/·])/i)?.[1]?.toUpperCase() || '';
  }

  function canRegenerate2K(job) {
    if (!hasH3CloudEditModel()) return false;
    if (!job || String(job.status || '').toLowerCase() !== 'succeeded') return false;
    if (String(job.provider || '').toLowerCase() !== 'metaso') return false;
    if (!/\bMiniMax-H3\b/i.test(String(job.model || ''))) return false;
    const sourceJobId = String(job.localJobId || '').trim();
    if (jobResolution(job) !== '768P' || !sourceJobId || !String(job.id || '').trim() || (job.persisted && !String(job.upstreamTaskId || '').trim()) || regenerating2KSources.has(sourceJobId)) return false;
    if (currentJobs().some((item) => item !== job && item.operation === 'video_regeneration' && item.sourceJobId === sourceJobId && !['succeeded', 'failed', 'cancelled'].includes(String(item.status || '').toLowerCase()))) return false;
    const createdAt = Date.parse(String(job.createdAt || job.created_at || ''));
    return !Number.isFinite(createdAt) || (createdAt <= Date.now() + 300000 && Date.now() - createdAt <= 7 * 24 * 60 * 60 * 1000);
  }

  function hasH3CloudEditModel() {
    let catalog = [];
    try { catalog = Array.isArray(videoModels) ? videoModels : []; } catch (_) { catalog = []; }
    return catalog.some((model) => {
      const signature = [model?.id, model?.name, model?.model].map((value) => String(value || '')).join(' ');
      return String(model?.provider || '').toLowerCase() === 'metaso' && /MiniMax[- ]?H3/i.test(signature);
    });
  }

  function h3CloudEditAvailability(job) {
    if (!hasH3CloudEditModel()) return { available: false, reason: 'MiniMax H3 云端视频编辑接口尚未连接。' };
    if (!job || String(job.status || '').toLowerCase() !== 'succeeded' || !job.url) return { available: false, reason: 'H3 只能编辑已经成功完成的视频任务。' };
    if (!String(job.localJobId || '').trim()) return { available: false, reason: '当前结果缺少服务端 source_job_id，无法安全交给 H3。' };
    const sourceDuration = Math.round(jobDuration(job));
    if (!Number.isInteger(sourceDuration) || sourceDuration < 4 || sourceDuration > 15) return { available: false, reason: 'H3 只能编辑服务端已记录为 4–15 秒的源视频任务。' };
    if (!isPublicHttpsMediaUrl(job.url)) return { available: false, reason: 'H3 云端无法读取本地或局域网媒体；请先生成可由云端访问的公网 HTTPS 成片。' };
    const sourceJobId = String(job.localJobId || '');
    if (regenerating2KSources.has(sourceJobId) || currentJobs().some((item) => item !== job && item.operation === 'video_regeneration' && item.sourceJobId === sourceJobId && !['succeeded', 'failed', 'cancelled'].includes(String(item.status || '').toLowerCase()))) {
      return { available: false, reason: '这个源视频已有 H3 编辑或再生成任务正在提交或生成，请勿重复提交。' };
    }
    return { available: true, reason: '' };
  }

  function hasComfyVideoEditModel() {
    let catalog = [];
    try { catalog = Array.isArray(videoModels) ? videoModels : []; } catch (_) { catalog = []; }
    return catalog.some((model) => {
      if (String(model?.provider || '') !== 'comfyui-local') return false;
      const capabilities = Array.isArray(model.capabilities) ? model.capabilities : [];
      const inputTypes = Array.isArray(model.constraints?.input_types) ? model.constraints.input_types : [];
      return capabilities.includes('video_to_video') || inputTypes.includes('source_video');
    });
  }

  function isWanVideoEditModel(model) {
    const capabilities = Array.isArray(model?.capabilities) ? model.capabilities : [];
    const signature = [model?.id, model?.name, model?.model, model?.provider].map((value) => String(value || '').toLowerCase()).join(' ');
    return capabilities.includes('video_to_video') && (signature.includes('wan2.7') || signature.includes('wan-2.7') || signature.includes('wan2-7') || (signature.includes('aliyun-bailian') && capabilities.includes('video_edit')));
  }

  function wanVideoEditModels() {
    let catalog = [];
    try { catalog = Array.isArray(videoModels) ? videoModels : []; } catch (_) { catalog = []; }
    return catalog.filter(isWanVideoEditModel);
  }

  function isPublicHttpsMediaUrl(value) {
    try {
      const parsed = new URL(String(value || ''));
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (parsed.protocol !== 'https:' || !host || host === 'localhost' || host === '::1' || host.endsWith('.local')) return false;
      if (/^(?:0|10|127|169\.254|192\.168)\./.test(host)) return false;
      const private172 = host.match(/^172\.(\d{1,3})\./);
      if (private172 && Number(private172[1]) >= 16 && Number(private172[1]) <= 31) return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  function wanEditAvailability(job) {
    if (!wanVideoEditModels().length) return { available: false, reason: '尚未连接 Wan 2.7 云端视频编辑模型。' };
    if (!job || String(job.status || '').toLowerCase() !== 'succeeded' || !job.url) return { available: false, reason: 'Wan 2.7 只能编辑已经成功完成的云端视频任务。' };
    if (!String(job.localJobId || '').trim()) return { available: false, reason: '当前结果缺少服务端 source_job_id，无法安全交给 Wan 2.7。' };
    const sourceDuration = Math.round(jobDuration(job));
    if (!Number.isInteger(sourceDuration) || sourceDuration < 2 || sourceDuration > 10) return { available: false, reason: 'Wan 2.7 只能编辑服务端已记录为 2–10 秒的源视频任务。' };
    if (['comfyui-local', 'local-ffmpeg'].includes(String(job.provider || '').toLowerCase())) return { available: false, reason: '本地结果不能直接交给 Wan 2.7；请先上传到公网 HTTPS 服务，或继续使用 ComfyUI。' };
    if (!isPublicHttpsMediaUrl(job.url)) return { available: false, reason: 'Wan 2.7 云端无法访问 127.0.0.1、本地路径或局域网媒体；请先生成或上传到公网 HTTPS 服务。' };
    const sourceJobId = String(job.localJobId || '');
    if (editingWanSources.has(sourceJobId) || currentJobs().some((item) => item !== job && ['video_to_video', 'video_edit'].includes(String(item.operation || '')) && item.sourceJobId === sourceJobId && !['succeeded', 'failed', 'cancelled'].includes(String(item.status || '').toLowerCase()))) {
      return { available: false, reason: '这个源视频已有 Wan 2.7 编辑任务正在提交或生成，请勿重复提交。' };
    }
    return { available: true, reason: '' };
  }

  function wanDurationForJob(job) {
    const duration = Math.round(jobDuration(job) || 5);
    return clamp(duration, 2, 10);
  }

  function parseWanReferenceJobIds(value) {
    const jobIds = [...new Set(String(value || '').split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean))];
    if (jobIds.length > 4) throw new Error('Wan 2.7 视频编辑最多支持 4 张参考图');
    if (jobIds.some((jobId) => !/^job_[a-z0-9_-]+$/i.test(jobId))) throw new Error('参考图必须填写当前账号已完成的图片任务 ID（job_xxx），不能填写 URL 或本地路径');
    return jobIds;
  }

  function wanVideoCreditValue(duration) {
    return Math.ceil(WAN_VIDEO_EDIT_CREDITS_PER_SECOND * clamp(Number(duration || 2), 2, 10) - 1e-6);
  }

  function normalizeJobProgress(value) {
    if (value === null || value === undefined || value === '') return null;
    const text = String(value).trim();
    const numeric = Number(text.replace(/%$/, ''));
    if (!Number.isFinite(numeric)) return null;
    const percent = !text.endsWith('%') && numeric > 0 && numeric < 1 ? numeric * 100 : numeric;
    return Math.max(0, Math.min(100, Math.round(percent)));
  }

  function jobProgress(job) {
    const status = String(job?.status || 'waiting').toLowerCase();
    const explicit = normalizeJobProgress(job?.progress);
    if (status === 'succeeded') return 100;
    if (['failed', 'cancelled', 'expired'].includes(status)) return explicit === null ? 0 : explicit;
    if (explicit !== null) return Math.min(99, Math.max(0, explicit));
    const eta = Number(job?.eta || 0);
    if (status === 'waiting') return 3;
    if (status === 'submitting') return 8;
    if (status === 'queued') return 18;
    if (status === 'running') {
      if (eta > 0) return Math.round(Math.max(28, Math.min(92, 92 - eta / 2)));
      const startedAt = Number(job?.progressStartedAt || Date.parse(String(job?.createdAt || '')) || Date.now());
      const elapsed = Math.max(0, (Date.now() - startedAt) / 1000);
      return Math.round(Math.max(28, Math.min(85, 28 + elapsed / 8)));
    }
    return 0;
  }

  function outputPosition(job, index, positionedJobs = currentJobs()) {
    if (state.outputPositions[job.clientId]) return state.outputPositions[job.clientId];
    const prompts = promptNodes();
    const source = sourceNodeForJob(job, prompts);
    const size = state.outputSizes[job.clientId] || {};
    const width = clamp(Number(size.width || 348), 280, 960);
    const height = clamp(Number(size.height || 276), 210, 720);
    const occupied = state.nodes.map((node) => {
      const dimensions = canvasNodeDimensions(node);
      return { x: Number(node.x || 0), y: Number(node.y || 0), width: dimensions.width, height: dimensions.height };
    });
    positionedJobs.slice(0, Math.max(0, index)).forEach((previous, previousIndex) => {
      const position = outputPosition(previous, previousIndex, positionedJobs);
      const previousSize = state.outputSizes[previous.clientId] || {};
      occupied.push({ x: position.x, y: position.y, width: clamp(Number(previousSize.width || 348), 280, 960), height: clamp(Number(previousSize.height || 276), 210, 720) });
    });
    const sourceSize = source ? canvasNodeDimensions(source) : null;
    const preferred = source ? { x: source.x, y: source.y + sourceSize.height + 28 } : { x: 150, y: 820 + Math.max(0, index) * 312 };
    const position = findNonOverlappingPosition(width, height, occupied, preferred);
    state.outputPositions[job.clientId] = position;
    return position;
  }

  function ensureIndependentOutputPosition(job) {
    if (!job) return null;
    const prompts = promptNodes();
    if (sourceNodeForJob(job, prompts)) return null;
    const independentJobs = currentJobs().filter((item) => jobVisibleOnCanvas(item) && !sourceNodeForJob(item, prompts));
    const index = independentJobs.indexOf(job);
    return index >= 0 ? outputPosition(job, index, independentJobs) : null;
  }

  function visualNodes() {
    const promptList = promptNodes();
    const sources = new Map(promptList.map((node) => [String(node.id), node]));
    const replacements = new Map([...sources].map(([id, node]) => [id, replacementJobForPrompt(node)]).filter(([, job]) => job));
    const visibleJobs = currentJobs().filter(jobVisibleOnCanvas);
    const independentJobs = visibleJobs.filter((job) => !sourceNodeForJob(job, promptList));
    const base = state.nodes
      .filter((node) => (SHOW_FRAME_REFERENCE_NODES || !(node.type === 'image' && node.role)) && !(node.type === 'prompt' && replacements.has(String(node.id))))
      .map((node) => ({ ...node, ...canvasNodeDimensions(node) }));
    const outputs = visibleJobs.map((job, index) => {
      const source = sourceNodeForJob(job, promptList);
      const replacesPrompt = source && replacements.get(String(source.id)) === job ? source : null;
      if (source && !replacesPrompt) return null;
      const independentIndex = independentJobs.indexOf(job);
      const position = replacesPrompt
        ? { x: Number(source.x || 0), y: Number(source.y || 0) }
        : outputPosition(job, Math.max(0, independentIndex), independentJobs);
      const size = state.outputSizes[job.clientId] || {};
      const sourceSize = replacesPrompt ? canvasNodeDimensions(replacesPrompt) : null;
      return {
        id: `job:${job.clientId}`,
        type: 'output',
        x: position.x,
        y: position.y,
        width: sourceSize?.width || clamp(Number(size.width || 348), 280, 960),
        height: sourceSize?.height || clamp(Number(size.height || 276), 210, 720),
        replacesPromptId: replacesPrompt ? String(replacesPrompt.id) : '',
        job,
      };
    }).filter(Boolean);
    return [...base, ...outputs];
  }

  function framePreview(role) {
    const body = document.querySelector(role === 'start' ? '#startFrameBody' : '#endFrameBody');
    return body?.querySelector('img')?.getAttribute('src') || '';
  }

  function staticCreatorAssetsMarkup(node) {
    const refs = normalizeMediaRefs(node?.mediaRefs);
    if (!refs.length) {
      return `<button class="canvas-asset-slot labeled" type="button" data-open-creator="${safe(node.id)}">${composerSlotIcon('image')}<span>参考图片</span></button><button class="canvas-asset-slot labeled" type="button" data-open-creator="${safe(node.id)}">${composerSlotIcon('video')}<span>参考视频</span></button><button class="canvas-asset-slot labeled" type="button" data-open-creator="${safe(node.id)}">${composerSlotIcon('audio')}<span>参考音频</span></button>`;
    }
    return refs.map((item, index) => {
      const alias = normalizeMediaAlias(item.fileAlias) || `文件${index + 1}`;
      const media = composerItemPreviewMarkup(item, node, alias) || composerSlotIcon(item.kind);
      return `<button class="canvas-asset-chip ${item.kind === 'audio' ? 'audio' : ''}" type="button" data-open-creator="${safe(node.id)}" title="编辑${safe(alias)}">${media}<b>${safe(String(index + 1))}</b><span class="canvas-asset-alias">${safe(alias)}</span></button>`;
    }).join('');
  }

  function staticCreatorMarkup(node, job, settings) {
    const mode = String(settings.mode || 'reference');
    const modes = [['reference', '全能参考'], ['continue', '视频续写'], ['edit', '视频编辑'], ['text', '文生视频'], ['image', '图生视频'], ['frames', '首尾帧'], ['multiframe', '智能多帧']];
    const modeTabs = modes.map(([value, label]) => `<button type="button" data-open-creator="${safe(node.id)}" aria-selected="${String(value === mode)}">${label}</button>`).join('');
    const modelLabel = canvasConfiguredModel(settings.modelId)?.name || (settings.modelId === H3_VIDEO_MODEL_ID
      ? 'MiniMax H3'
      : normalizeTaskName(settings.modelId === 'auto' ? job?.model : settings.modelId, 'MiniMax H3'));
    const skillLabel = normalizeTaskName(settings.skillId, '不使用 Skill');
    const savedCredits = job?.chargedCredits ?? job?.estimatedCredits;
    const credits = savedCredits == null && job && (canvasConfiguredModel(settings.modelId) || job.provider === 'configured-channel' || job.request?.channel_id || canvasSeedanceModelId(settings.modelId) || canvasSeedanceModelId(job.modelId))
      ? '待核对'
      : formatCredits(Number(savedCredits ?? 0));
    return `<div class="canvas-composer canvas-composer-static inline" data-static-creator="${safe(node.id)}"><div class="canvas-composer-topline"><div class="canvas-composer-tabs" role="tablist" aria-label="生成方式">${modeTabs}</div><div class="canvas-composer-tools"><button type="button" data-open-creator="${safe(node.id)}">编辑创作参数</button></div></div><div class="canvas-composer-assets ${mode === 'text' ? 'text-mode' : ''}"><div class="canvas-composer-guidance"><span>当前镜头参考素材</span><button type="button" data-open-creator="${safe(node.id)}">上传素材</button></div><div class="canvas-asset-strip">${staticCreatorAssetsMarkup(node)}</div></div><section class="canvas-creator-result"><div class="canvas-creator-preview">${creatorResultMarkup(job)}</div></section><div class="canvas-composer-prompt-shell"><textarea class="canvas-composer-prompt" readonly data-open-creator="${safe(node.id)}" data-open-creator-prompt aria-label="点击编辑视频提示词">${safe(node.prompt || '')}</textarea></div><div class="canvas-composer-foot"><button class="canvas-composer-select fixed canvas-static-control" type="button" data-open-creator="${safe(node.id)}">视频生成</button><button class="canvas-composer-select skill canvas-static-control" type="button" data-open-creator="${safe(node.id)}">${safe(skillLabel)}</button><button class="canvas-composer-select canvas-static-control" type="button" data-open-creator="${safe(node.id)}">${safe(modelLabel)}</button><button class="canvas-composer-select compact canvas-static-control" type="button" data-open-creator="${safe(node.id)}">${safe(settings.ratio)}</button><button class="canvas-composer-select compact canvas-static-control" type="button" data-open-creator="${safe(node.id)}">${safe(String(settings.duration))}S</button><button class="canvas-composer-select compact canvas-static-control" type="button" data-open-creator="${safe(node.id)}">${safe(canvasResolutionLabel(settings.resolution, settings.modelId))}</button><span class="canvas-composer-cost" title="当前任务积分"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13 2-9 12h7l-1 8 9-12h-7Z"></path></svg>${safe(credits)}</span><button class="canvas-composer-generate" type="button" data-quick-generate="${safe(node.id)}" aria-label="生成视频"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"></path></svg><span>生成视频</span></button></div></div>`;
  }

  function promptMarkup(node) {
    const cleanPrompt = cleanAutoStyleText(node.prompt || '');
    const length = cleanPrompt.length;
    const settings = normalizePromptSettings(node.settings, node.prompt, node.mediaRefs);
    node.settings = settings;
    const shotNumber = normalizeShotNumber(node.shotNumber) || 1;
    const latestJob = latestJobForPrompt(node);
    const statusText = reviewedReferenceLimitMessage(node) ? '参考素材待选择' : creatorStatusText(latestJob);
    const sequenceLabel = latestJob ? episodeShotLabel(latestJob) : promptSequenceLabel(node);
    const selectedClass = state.selectedIds.includes(node.id) || state.selectedId === node.id ? ' selected' : '';
    const dimensions = canvasNodeDimensions(node);
    const preview = String(cleanPrompt || '').trim();
    const failure = generationFailureMessage(latestJob);
    const failureMarkup = failure ? `<small data-generation-error title="${safe(failure)}" style="flex:0 0 auto;max-height:4.5em;overflow:hidden;color:#ffc0c8;font-size:12px;overflow-wrap:anywhere">${safe(failure)}</small>` : '';
    const refs = normalizeMediaRefs(node.mediaRefs);
    const refsMarkup = refs.length
      ? `<div class="canvas-prompt-refs"><span class="canvas-prompt-refs-label">参考素材</span>${refs.map((item, index) => {
        const alias = normalizeMediaAlias(item.fileAlias) || `文件${index + 1}`;
        return `<button class="canvas-prompt-ref" type="button" data-open-creator="${safe(node.id)}" title="编辑${safe(alias)}"><b>${safe(String(index + 1))}</b><span>${safe(alias)}</span></button>`;
      }).join('')}</div>`
      : '';
    const expandable = preview.length > 96 || preview.split('\n').length > 3;
    const specTokens = [canvasResolutionLabel(settings.resolution, settings.modelId), `${settings.duration}s`, settings.ratio].filter(Boolean);
    return `<article class="canvas-node canvas-prompt-node${selectedClass}" data-node-id="${safe(node.id)}" data-type="prompt" data-shot-number="${shotNumber}" style="left:${node.x}px;top:${node.y}px;width:${dimensions.width}px;height:${dimensions.height}px"><span class="canvas-port input"></span><span class="canvas-port output"></span><span class="canvas-prompt-resize left" data-resize-prompt="${safe(node.id)}" data-resize-edge="left" aria-hidden="true"></span><header class="canvas-node-head"><span class="canvas-node-drag-grip" role="img" aria-label="拖动卡片" title="按住这里拖动卡片">⠿</span><div class="canvas-node-title"><input class="canvas-node-name-input" data-node-title="${safe(node.id)}" type="text" maxlength="48" value="${safe(node.title)}" aria-label="视频任务名称" title="点击修改任务名称"></div><span class="canvas-prompt-badge">提示词</span><button class="canvas-prompt-delete" type="button" data-node-delete="${safe(node.id)}" aria-label="删除${safe(node.title)}" title="删除视频节点">×</button></header><div class="canvas-node-body"><div class="canvas-prompt-preview${preview ? '' : ' is-empty'}" data-open-creator="${safe(node.id)}" role="button" tabindex="0" aria-label="打开创作：${safe(node.title)}"><p class="canvas-prompt-text" data-prompt-preview-text>${safe(preview || '空白视频节点')}</p>${failureMarkup}</div>${refsMarkup}${expandable ? `<button class="canvas-prompt-expand" type="button" data-prompt-expand="${safe(node.id)}" aria-expanded="false">展开全文</button>` : ''}<div class="canvas-node-meta canvas-prompt-foot"><span class="canvas-prompt-spec">${safe(specTokens.join(' · '))}</span><span class="canvas-prompt-status">${safe(sequenceLabel)} · ${safe(statusText)}</span><span class="canvas-prompt-count">${length} 字</span></div></div><span class="canvas-prompt-resize right" data-resize-prompt="${safe(node.id)}" data-resize-edge="right" aria-hidden="true"></span></article>`;
  }

  function imageMarkup(node) {
    const preview = framePreview(node.role);
    const label = node.role === 'start' ? '点击或拖入起始图片' : '点击或拖入结束图片';
    const active = Boolean(preview);
    return `<article class="canvas-node${state.selectedIds.includes(node.id) || state.selectedId === node.id ? ' selected' : ''}" data-node-id="${safe(node.id)}" data-type="image" style="left:${node.x}px;top:${node.y}px"><span class="canvas-port output"></span><header class="canvas-node-head"><span class="canvas-node-drag-grip" role="img" aria-label="拖动卡片" title="按住这里拖动卡片">⠿</span><div class="canvas-node-title"><span>${safe(node.title)}</span></div><span class="canvas-node-kind">${node.role === 'start' ? 'START FRAME' : 'END FRAME'}</span></header><div class="canvas-node-body"><div class="canvas-image-drop" data-image-role="${node.role}">${preview ? `<img src="${safe(preview)}" alt="${safe(node.title)}">` : `<span><strong>${label}</strong>JPG、PNG、WEBP，最大 30MB</span>`}</div><div class="canvas-node-actions"><button class="canvas-node-button" type="button" data-image-role="${node.role}">${active ? '更换图片' : '选择图片'}</button><button class="canvas-node-button danger" type="button" data-image-clear="${node.role}" ${active ? '' : 'disabled'}>移除</button></div></div></article>`;
  }

  function nodeMediaKind(node) {
    const declared = String(node?.mediaKind || node?.media_type || node?.mediaType || node?.mimeType || '').toLowerCase();
    if (declared.startsWith('image')) return 'image';
    if (declared.startsWith('video')) return 'video';
    if (declared.startsWith('audio')) return 'audio';
    if (['image', 'video', 'audio'].includes(String(node?.type || ''))) return String(node.type);
    const url = String(node?.url || '').toLowerCase();
    if (/\.(?:jpe?g|png|webp|gif|heic|heif)(?:$|[?#])/.test(url)) return 'image';
    if (/\.(?:mp4|mov|webm|mkv)(?:$|[?#])/.test(url)) return 'video';
    if (/\.(?:mp3|wav|m4a|aac|flac|ogg)(?:$|[?#])/.test(url)) return 'audio';
    return '';
  }

  function genericNodeMarkup(node) {
    const selected = state.selectedIds.includes(node.id) || state.selectedId === node.id ? ' selected' : '';
    const kind = nodeMediaKind(node);
    const label = ({ text: 'TEXT', image: 'IMAGE', video: 'VIDEO', audio: 'AUDIO', document: 'DOCUMENT', output: 'OUTPUT' }[node.type] || String(node.type).toUpperCase());
    const summary = String(node.summary || node.text || node.content || '').trim();
    const probeState = kind === 'video' ? mediaProbePresentation(node) : null;
    const probeMarkup = probeState ? `<span class="canvas-media-probe ${probeState.className}" title="${safe(probeState.title)}">${safe(probeState.label)}</span>` : '';
    let preview = '';
    if (kind === 'image' && node.url) preview = `<div class="canvas-multimodal-preview image"><img src="${safe(node.url)}" alt="${safe(node.title)}" loading="lazy"></div>`;
    else if (kind === 'video' && node.url) preview = `<div class="canvas-multimodal-preview video"><video controls controlslist="nodownload" playsinline preload="none" src="${safe(jobPlaybackUrl(node))}"></video></div>`;
    else if (kind === 'audio' && node.url) preview = `<div class="canvas-multimodal-preview audio"><audio controls preload="metadata" src="${safe(node.url)}"></audio></div>`;
    else preview = `<div class="canvas-multimodal-summary"><strong>${safe(node.type === 'document' ? '文档摘要' : node.type === 'output' ? '生成结果' : '文本内容')}</strong><p>${safe(summary || node.mimeType || '暂无摘要')}</p></div>`;
    const canReference = Boolean(node.url && ['image', 'video', 'audio'].includes(kind));
    const sourceMeta = [node.mimeType || node.mediaType, node.assetId ? `ASSET ${node.assetId}` : '', node.referenceId ? `REF ${node.referenceId}` : ''].filter(Boolean).join(' · ');
    return `<article class="canvas-node canvas-multimodal-node${selected}" data-node-id="${safe(node.id)}" data-type="${safe(node.type)}" style="left:${node.x}px;top:${node.y}px"><header class="canvas-node-head"><span class="canvas-node-drag-grip" role="img" aria-label="拖动卡片" title="按住这里拖动卡片">⠿</span><div class="canvas-node-title"><input class="canvas-node-name-input" data-generic-node-title="${safe(node.id)}" type="text" maxlength="48" value="${safe(node.title)}" aria-label="素材名称"></div><span class="canvas-node-kind">${safe(label)}</span></header><div class="canvas-node-body">${preview}<div class="canvas-node-meta"><span>${safe(sourceMeta || '账号私有素材')}</span><span>${safe(summary.slice(0, 48))}</span></div>${probeMarkup}<div class="canvas-node-actions">${canReference ? `<button class="canvas-node-button primary" type="button" data-node-use-reference="${safe(node.id)}">用于当前任务</button>` : '<span></span>'}<button class="canvas-node-button" type="button" data-generic-node-focus="${safe(node.id)}">定位</button><button class="canvas-node-button danger" type="button" data-generic-node-delete="${safe(node.id)}">删除</button></div></div></article>`;
  }

  function outputMarkup(node) {
    const job = node.job;
    const displayName = outputDisplayName(job);
    const shotNumber = jobShotNumber(job);
    const status = job.status || 'waiting';
    const uncertain = Boolean(job.submissionUncertain || job.pollingUncertain);
    const statusText = creatorStatusText(job);
    const statusOnly = videoGenerationStatusOnly(job);
    const hasResult = !statusOnly && Boolean(job.url);
    const selected = state.selectedIds.includes(node.id) || state.selectedId === node.id || (node.replacesPromptId && (state.selectedIds.includes(node.replacesPromptId) || state.selectedId === node.replacesPromptId)) ? ' selected' : '';
    const versionCount = node.replacesPromptId ? jobsForPrompt(node.replacesPromptId).length : 0;
    const sourcePromptButton = node.replacesPromptId
      ? `<button class="canvas-source-prompt-button" type="button" data-edit-source-prompt="${safe(node.replacesPromptId)}" title="查看并编辑原提示词、切换全部生成版本">历史 ${safe(String(versionCount))}</button>`
      : '';
    const replacementAttribute = node.replacesPromptId ? ` data-replaces-prompt="${safe(node.replacesPromptId)}"` : '';
    const progress = jobProgress(job);
    const terminalFailure = ['failed', 'cancelled', 'expired'].includes(String(status).toLowerCase());
    const progressSourceLabel = job.progressSource === 'provider' ? '生成阶段' : '预计进度';
    const media = statusOnly ? `<div class="canvas-output-empty" role="status"><span><strong>${safe(statusText)}</strong></span></div>` : hasResult ? (job.mediaKind === 'audio'
      ? `<audio class="canvas-output-audio" preload="metadata" src="${safe(job.url)}"></audio><div class="canvas-output-empty"><span><strong>音频处理完成</strong>点击卡片试听或下载</span></div>`
      : `<div class="canvas-output-media" data-job-client-id="${safe(job.clientId)}"><video class="canvas-output-video" muted playsinline preload="none" src="${safe(jobPlaybackUrl(job))}"></video><button class="canvas-output-play" type="button" data-card-play aria-label="播放或暂停"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7Z"></path></svg></button><div class="canvas-output-controls"><button type="button" data-card-play aria-label="播放或暂停"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7Z"></path></svg></button><span data-card-time>0:00</span><input type="range" min="0" max="1" step="0.02" value="0" data-card-volume aria-label="视频音量"><button type="button" data-card-download aria-label="下载这个分镜" title="下载视频"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 5-5m-5 5-5-5M5 20h14"></path></svg></button><button type="button" data-card-screenshot aria-label="截取视频画面" title="截取画面"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4 16 7h3a2 2 0 0 1 2 2v9H3V9a2 2 0 0 1 2-2h3l1.5-3Z"></path><circle cx="12" cy="12.5" r="3"></circle></svg></button></div><div class="canvas-shot-menu" hidden><button type="button" data-capture-frame="first" data-capture-role="start">截取首帧</button><button type="button" data-capture-frame="current" data-capture-role="start">当前画面设为首帧</button><button type="button" data-capture-frame="current" data-capture-role="end">当前画面设为尾帧</button><button type="button" data-capture-frame="last" data-capture-role="end">截取尾帧</button></div></div>`)
      : uncertain
        ? `<div class="canvas-output-empty"><span><strong>${safe(statusText)}</strong>${safe(publicVideoErrorMessage(job.error || '', job))}</span></div>`
      : terminalFailure
        ? `<div class="canvas-output-empty"><span><strong>${safe(statusText)}</strong>${safe(publicVideoErrorMessage(job.error || job.queueMessage || '视频生成未完成', job))}</span></div>`
        : `<div class="canvas-generation-stage" style="--canvas-generation-progress:${progress}%" role="progressbar" aria-label="视频生成进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><span class="canvas-generation-fill" aria-hidden="true"></span><div class="canvas-generation-content"><strong>${progress}%</strong><span>${safe(progressSourceLabel)} · ${safe(statusText)}</span><small>${safe(publicVideoErrorMessage(job.queueMessage || '生成结果会自动显示在这里', job))}</small></div><div class="canvas-generation-track" aria-hidden="true"><span style="width:${progress}%"></span></div></div>`;
    const canCancel = job.provider === 'comfyui-local' && job.id && !['succeeded', 'failed', 'cancelled'].includes(status);
    const canContinueQuery = status === 'failed' && job.pollingUncertain && Boolean(String(job.provider === 'comfyui-local' ? job.id || '' : job.localJobId || job.id || '').trim());
    const canDelete = ['succeeded', 'failed', 'cancelled'].includes(status) && !job.submissionUncertain && !job.pollingUncertain;
    const deleteTitle = job.submissionUncertain || job.pollingUncertain ? '任务状态待确认，请先继续核对后台' : '任务完成或取消后才能删除';
    const hasChargedCost = job.chargedCredits !== undefined && job.chargedCredits !== null;
    const hasEstimatedCost = job.estimatedCredits !== undefined && job.estimatedCredits !== null;
    const chargedCredits = Number(job.chargedCredits || 0);
    const estimatedCredits = Number(job.estimatedCredits || 0);
    const costLabel = hasChargedCost
      ? `${chargedCredits > 0 ? '已耗' : job.provider === 'local-ffmpeg' ? '本地' : '未扣'} ${formatCredits(chargedCredits)}`
      : hasEstimatedCost ? `预计 ${formatCredits(estimatedCredits)}` : '';
    const costTitle = costLabel
      ? (/^(已耗|未扣|本地)/.test(costLabel) ? `本次积分已结算：${costLabel}` : `本次积分预估：${costLabel}（失败自动退回）`)
      : '';
    const costMarkup = costLabel ? `<div class="canvas-node-cost${hasChargedCost ? ' charged' : ''}" title="${safe(costTitle)}"><span aria-hidden="true">⚡</span>${safe(costLabel)}</div>` : '';
    const regenerateEstimate = videoCreditValue(jobDuration(job) || 5, '2K');
    const regenerateButton = canRegenerate2K(job) ? `<button class="canvas-node-button" type="button" data-regenerate-2k="${safe(job.clientId)}" title="使用这个 H3 768P 任务生成 2K 版本，预计 ${safe(formatCredits(regenerateEstimate))} 积分">2K 再生成</button>` : '';
    return `<article class="canvas-node ${safe(status)}${selected}" data-node-id="${safe(node.id)}" data-type="output"${replacementAttribute} data-shot-number="${shotNumber}" role="button" tabindex="0" aria-label="打开分镜${shotNumber}的${safe(displayName)}操作窗口" style="left:${node.x}px;top:${node.y}px;width:${node.width}px;height:${node.height}px"><span class="canvas-port input"></span><header class="canvas-node-head"><span class="canvas-node-drag-grip" role="img" aria-label="拖动卡片" title="按住这里拖动卡片">⠿</span><div class="canvas-node-title"><input class="canvas-node-name-input" data-output-title="${safe(job.clientId)}" type="text" maxlength="48" value="${safe(displayName)}" aria-label="成片任务名称" title="点击修改成片名称"></div><div class="canvas-node-head-actions">${sourcePromptButton}${hasResult ? `<button type="button" data-reuse-job="${safe(job.clientId)}" title="使用相同提示词重新生成">替换</button>` : ''}<span class="canvas-node-kind" title="${safe(`${episodeShotLabel(job)} · ${statusText}`)}">${safe(statusText)}</span></div></header><div class="canvas-node-body">${media}${hasResult ? videoHoverActionsMarkup(job, 'bar') : ''}${statusOnly || dreaminaOriginalPlayable(job) ? '' : `<div class="canvas-progress" ${terminalFailure || uncertain ? 'hidden' : ''} ${uncertain ? '' : 'role="progressbar"'} aria-label="视频生成进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><span style="width:${progress}%"></span></div>`}<div class="canvas-node-spec-row"><div class="canvas-node-spec" title="${safe(canvasVideoJobSpec(job))}">${canvasVideoSpecMarkup(job)}</div>${costMarkup}</div><div class="canvas-node-actions">${hasResult ? `<button class="canvas-node-button primary" type="button" data-open-video-dialog>更多操作</button><button class="canvas-node-button" type="button" data-output-use-reference="${safe(job.clientId)}">作为参考</button><button class="canvas-node-button" type="button" data-download-job="${safe(job.clientId)}">下载</button>` : canContinueQuery ? `<button class="canvas-node-button primary" type="button" data-retry-job="${safe(job.clientId)}">继续查询</button>` : cancelledVideoGeneration(job) ? `<button class="canvas-node-button primary" type="button" data-retry-job="${safe(job.clientId)}">重新生成</button>` : '<span></span>'}${regenerateButton}${canCancel ? `<button class="canvas-node-button" type="button" data-cancel-job="${safe(job.id)}">取消</button>` : ''}${videoGenerationCancelMarkup(job,safe,'canvas-node-button')}<button class="canvas-node-button danger" type="button" data-delete-job="${safe(job.clientId)}" aria-label="删除这个视频任务" ${canDelete ? '' : `disabled title="${deleteTitle}"`}>删除</button></div></div><span class="canvas-resize-handle" data-resize-output="${safe(job.clientId)}" aria-hidden="true"></span></article>`;
  }

  function captureCanvasEditorState() {
    const active = document.activeElement;
    if (!active || !nodesLayer.contains(active)) return null;
    const binding = [
      ['data-node-title', active.dataset.nodeTitle],
      ['data-output-title', active.dataset.outputTitle],
      ['data-generic-node-title', active.dataset.genericNodeTitle],
      ['data-node-prompt', active.dataset.nodePrompt],
    ].find(([, value]) => value !== undefined);
    if (!binding) return null;
    return {
      selector: `[${binding[0]}="${CSS.escape(String(binding[1]))}"]`,
      start: Number(active.selectionStart ?? 0),
      end: Number(active.selectionEnd ?? active.selectionStart ?? 0),
    };
  }

  function captureStableOutputMedia(changedIds = null) {
    const preserved = new Map();
    for (const card of nodesLayer.querySelectorAll('.canvas-node[data-type="output"]')) {
      if (changedIds && !changedIds.has(String(card.dataset.nodeId))) continue;
      const player = card.querySelector('.canvas-output-video,.canvas-output-audio');
      if (!player) continue;
      const source = String(player.getAttribute('src') || '');
      if (!source) continue;
      const media = player.classList.contains('canvas-output-video') ? player.closest('.canvas-output-media') : player;
      if (!media) continue;
      const nodeId = String(card.dataset.nodeId || '');
      preserved.set(nodeId, { media, source, kind: player.tagName.toLowerCase() });
      media.remove();
    }
    for (const result of nodesLayer.querySelectorAll('.canvas-creator-card-static [data-job-client-id]')) {
      if (changedIds && !changedIds.has(String(result.closest('[data-node-id]')?.dataset.nodeId))) continue;
      const player = result.querySelector('video,audio');
      if (!player) continue;
      const source = String(player.getAttribute('src') || '');
      const clientId = String(result.dataset.jobClientId || '');
      if (!source || !clientId) continue;
      const media = player.tagName === 'VIDEO' ? player.closest('.canvas-creator-video-stage') : player;
      if (!media) continue;
      preserved.set(`embedded:${clientId}`, { media, source, kind: player.tagName.toLowerCase() });
      media.remove();
    }
    return preserved;
  }

  function restoreStableOutputMedia(preserved, visual) {
    for (const node of visual) {
      if (node.type !== 'output' || !node.job?.url) continue;
      const entry = preserved.get(node.id);
      if (!entry || entry.source !== jobPlaybackUrl(node.job)) continue;
      const card = nodesLayer.querySelector(`[data-node-id="${CSS.escape(node.id)}"]`);
      const placeholder = entry.kind === 'video'
        ? card?.querySelector('.canvas-output-media')
        : card?.querySelector('.canvas-output-audio');
      if (!placeholder) continue;
      placeholder.replaceWith(entry.media);
      const video = entry.media.matches?.('.canvas-output-video') ? entry.media : entry.media.querySelector?.('.canvas-output-video');
      if (video) updateCardPlayer(card, video);
    }
    for (const [key, entry] of preserved.entries()) {
      if (!key.startsWith('embedded:')) continue;
      const clientId = key.slice('embedded:'.length);
      const result = nodesLayer.querySelector(`.canvas-creator-card-static [data-job-client-id="${CSS.escape(clientId)}"]`);
      const placeholder = entry.kind === 'video'
        ? result?.querySelector('.canvas-creator-video-stage')
        : result?.querySelector('audio');
      if (!placeholder || entry.source !== String(placeholder.querySelector?.('video')?.getAttribute('src') || placeholder.getAttribute?.('src') || '')) continue;
      placeholder.replaceWith(entry.media);
    }
  }

  function restoreCanvasEditorState(editorState) {
    if (!editorState) return;
    const editor = nodesLayer.querySelector(editorState.selector);
    if (!editor) return;
    editor.focus({ preventScroll: true });
    if (typeof editor.setSelectionRange === 'function') editor.setSelectionRange(editorState.start, editorState.end);
  }

  let composerPositionFrame = 0;

  function parkComposer() {
    if (!composer) return;
    if (composer.parentElement !== viewport) viewport.appendChild(composer);
    composer.classList.remove('inline');
    composer.classList.add('overlay');
  }

  function positionComposerNearSelectedNode() {
    if (!composer || composer.hidden || !state.composerOpen || !state.selectedId) return;
    cancelAnimationFrame(composerPositionFrame);
    composerPositionFrame = requestAnimationFrame(() => {
      const selectedPromptId = String(state.selectedId || '');
      const card = nodesLayer.querySelector(`[data-node-id="${CSS.escape(selectedPromptId)}"][data-type="prompt"]`)
        || nodesLayer.querySelector(`[data-replaces-prompt="${CSS.escape(selectedPromptId)}"]`);
      if (!card || composer.hidden) return;
      const viewportRect = viewport.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const viewportWidth = Math.max(1, viewport.clientWidth);
      const viewportHeight = Math.max(1, viewport.clientHeight);
      const edge = viewportWidth <= 600 ? 6 : viewportWidth <= 820 ? 10 : 14;

      composer.style.top = '12px';
      composer.style.bottom = 'auto';
      composer.style.transform = 'none';
      if (viewportWidth <= 820) {
        composer.style.left = `${edge}px`;
        composer.style.right = `${edge}px`;
        composer.style.width = 'auto';
      } else {
        composer.style.right = 'auto';
        composer.style.width = '';
        const panelWidth = composer.offsetWidth;
        const nodeCenter = cardRect.left - viewportRect.left + cardRect.width / 2;
        composer.style.left = `${clamp(nodeCenter - panelWidth / 2, 74, Math.max(74, viewportWidth - panelWidth - edge))}px`;
      }

      const panelHeight = Math.min(composer.offsetHeight, viewportHeight - edge * 2);
      const below = cardRect.bottom - viewportRect.top + 12;
      const above = cardRect.top - viewportRect.top - panelHeight - 12;
      if (below + panelHeight <= viewportHeight - edge) {
        composer.style.top = `${Math.round(below)}px`;
        return;
      }
      if (above >= edge) {
        composer.style.top = `${Math.round(above)}px`;
        return;
      }

      // A laptop viewport can be too short for the editor above or below a
      // middle-of-canvas node. Prefer the free horizontal side so the compact
      // node and its resize handles remain visible and clickable.
      if (viewportWidth > 820) {
        const cardLeft = cardRect.left - viewportRect.left;
        const cardRight = cardRect.right - viewportRect.left;
        const rightSpace = viewportWidth - cardRight - 12 - edge;
        const leftSpace = cardLeft - 12 - edge;
        const minimumSideWidth = 480;
        if (Math.max(rightSpace, leftSpace) >= minimumSideWidth) {
          const useRight = rightSpace >= leftSpace;
          const sideSpace = useRight ? rightSpace : leftSpace;
          const sideWidth = Math.min(composer.offsetWidth, sideSpace);
          composer.style.width = `${Math.round(sideWidth)}px`;
          composer.style.left = useRight
            ? `${Math.round(cardRight + 12)}px`
            : `${Math.round(cardLeft - 12 - sideWidth)}px`;
          composer.style.top = `${Math.round(clamp(cardRect.top - viewportRect.top, edge, Math.max(edge, viewportHeight - panelHeight - edge)))}px`;
          return;
        }
      }

      composer.style.top = `${Math.round(clamp(below, edge, Math.max(edge, viewportHeight - panelHeight - edge)))}px`;
    });
  }

  function mountComposerInSelectedCard() {
    if (!composer) return;
    parkComposer();
    const selected = state.composerOpen
      ? state.nodes.find((node) => String(node.id) === String(state.selectedId || '') && node.type === 'prompt')
      : null;
    composer.hidden = !selected;
    if (!selected) return;
    positionComposerNearSelectedNode();
  }

  function patchPromptNodeElement(node, { syncPrompt = false } = {}) {
    if (!node || node.type !== 'prompt') return;
    const card = nodesLayer.querySelector(`[data-node-id="${CSS.escape(String(node.id))}"]`);
    if (!card) return;
    canvasNodeMarkupCache.delete(card);
    node.settings = normalizePromptSettings(node.settings, node.prompt, node.mediaRefs);
    const shotNumber = normalizeShotNumber(node.shotNumber) || 1;
    const smartLabel = [node.settings.durationSource, node.settings.resolutionSource, node.settings.ratioSource]
      .some((source) => source === 'prompt' || source === 'content') ? '智能识别' : '独立参数';
    card.dataset.shotNumber = String(shotNumber);
    const title = card.querySelector('[data-node-title]');
    if (title && title !== document.activeElement) title.value = node.title;
    const preview = card.querySelector('[data-prompt-preview-text]');
    const cleanPrompt = cleanAutoStyleText(node.prompt || '');
    if (preview) preview.textContent = String(cleanPrompt || '').trim() || '空白视频节点';
    card.querySelector('.canvas-prompt-preview')?.classList.toggle('is-empty', !String(cleanPrompt || '').trim());
    const kind = card.querySelector('.canvas-prompt-status');
    const latestJob = latestJobForPrompt(node);
    if (kind) kind.textContent = `${latestJob ? episodeShotLabel(latestJob) : promptSequenceLabel(node)} · ${creatorStatusText(latestJob)}`;
    const count = card.querySelector('.canvas-prompt-count');
    if (count) count.textContent = `${cleanPrompt.length} 字`;
  }

  const canvasNodeMarkupCache = new WeakMap();

  function normalizeCanvasGroups(value) {
    const groups = new Map();
    for (const entry of Array.isArray(value) ? value : []) {
      if (typeof entry?.id !== 'string' || !/^group-[a-z0-9-]+$/.test(entry.id) || !Array.isArray(entry.nodeIds)) continue;
      const updatedAt = Number(entry.updatedAt);
      if (!Number.isSafeInteger(updatedAt) || updatedAt < 0) continue;
      const nodeIds = [...new Set(entry.nodeIds.filter(id => typeof id === 'string' && id && id.length <= 256))];
      const title = typeof entry.title === 'string' ? entry.title.trim().slice(0, 64) : '';
      groups.set(entry.id, { id: entry.id, title: title || '编组', nodeIds: nodeIds.length >= 2 ? nodeIds : [], updatedAt });
    }
    return [...groups.values()];
  }

  function mergeCanvasGroups(remote, local) {
    const groups = new Map(normalizeCanvasGroups(remote).map(group => [group.id, group]));
    for (const group of normalizeCanvasGroups(local)) {
      const previous = groups.get(group.id);
      if (!previous || group.updatedAt >= previous.updatedAt) groups.set(group.id, group);
    }
    const seen = new Set();
    return [...groups.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)).map(group => {
      const members = group.nodeIds.filter(id => !seen.has(id));
      if (members.length < 2) return { ...group, nodeIds: [] };
      for (const id of members) seen.add(id);
      return { ...group, nodeIds: members };
    });
  }

  function updateCanvasGroup(group, changes) {
    return { ...group, ...changes, updatedAt: Math.max(Date.now(), group.updatedAt + 1) };
  }

  function restoreCanvasGroups(snapshot) {
    const desired = new Map(normalizeCanvasGroups(snapshot).map(group => [group.id, group]));
    // Undo and redo are newer edits so a remote merge cannot resurrect an older group.
    for (const group of state.groups) {
      const next = desired.get(group.id) || { ...group, nodeIds: [] };
      const changed = group.title !== next.title || JSON.stringify(group.nodeIds) !== JSON.stringify(next.nodeIds);
      desired.set(group.id, changed ? updateCanvasGroup(group, { title: next.title, nodeIds: next.nodeIds }) : group);
    }
    state.groups = [...desired.values()];
  }

  function canvasGroupKeys(node) {
    if (!node.job) return [node.id];
    const jobKeys = [
      node.job.localJobId ? 'job-local:' + node.job.localJobId : '',
      'job-client:' + node.job.clientId,
    ].filter(Boolean);
    return node.replacesPromptId ? [node.replacesPromptId, ...jobKeys] : jobKeys;
  }

  function canvasGroupMembers(group, nodes) {
    const ids = new Set(group.nodeIds);
    return nodes.filter(node => canvasGroupKeys(node).some(id => ids.has(id)));
  }

  function removeReplacedGroupKeys(groups, removed) {
    return groups.map(group => {
      const nodeIds = group.nodeIds.filter(id => !removed.has(id));
      if (nodeIds.length === group.nodeIds.length) return group;
      return updateCanvasGroup(group, { nodeIds: nodeIds.length >= 2 ? nodeIds : [] });
    });
  }

  function removeCanvasGroupMembers(ids) {
    state.groups = removeReplacedGroupKeys(state.groups, new Set(ids));
  }

  function groupCanvasSelection() {
    const selected = new Set(state.selectedIds);
    const chosen = visualNodes().filter(node => selected.has(node.id));
    const nodeIds = [...new Set(chosen.map(node => canvasGroupKeys(node)[0]))];
    if (nodeIds.length < 2) return;
    const previous = state.groups.find(group => canvasGroupMembers(group, chosen).length === chosen.length &&
      group.nodeIds.length === nodeIds.length);
    if (previous) {
      showToast('这些卡片已在同一组');
      return;
    }
    remember();
    removeCanvasGroupMembers(chosen.flatMap(canvasGroupKeys));
    state.groups.push({ id: 'group-' + crypto.randomUUID(), title: '编组', nodeIds, updatedAt: Date.now() });
    renderCanvasGroups();
    persist();
    showToast('已将 ' + nodeIds.length + ' 张卡片编组');
  }

  function changeCanvasGroup(id, changes) {
    const index = state.groups.findIndex(group => group.id === id && group.nodeIds.length);
    if (index < 0) return;
    const group = state.groups[index];
    if (changes.title === group.title) return;
    remember();
    state.groups[index] = updateCanvasGroup(group, changes);
    renderCanvasGroups();
    persist();
  }

  function renameCanvasGroup(box) {
    const titleButton = box.querySelector('.canvas-group-title');
    const existingInput = box.querySelector('.canvas-group-name-input');
    if (existingInput) {
      existingInput.focus();
      return;
    }
    const id = box.dataset.canvasGroup;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'canvas-group-name-input';
    input.setAttribute('aria-label', '组名');
    input.maxLength = 64;
    input.value = titleButton.textContent;
    let cancelled = false;
    input.addEventListener('blur', () => {
      const title = input.value.trim();
      input.remove();
      titleButton.hidden = false;
      if (title && !cancelled) changeCanvasGroup(id, { title });
    }, { once: true });
    input.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      cancelled = event.key === 'Escape';
      input.blur();
      titleButton.focus({ preventScroll: true });
    });
    titleButton.hidden = true;
    titleButton.after(input);
    input.focus({ preventScroll: true });
    input.select();
  }

  let groupMarkup = '';
  function renderCanvasGroups(nodes) {
    if (!groupsLayer) return;
    if (groupSelectionButton) groupSelectionButton.disabled = state.selectedIds.length < 2;
    if (deleteSelectionButton) deleteSelectionButton.disabled = !state.selectedIds.length;
    if (batchDownloadButton) {
      if (state.selectedIds.length && !nodes) nodes = visualNodes();
      batchDownloadButton.disabled = !state.selectedIds.length || !selectedVideoDownloads(nodes).entries.length;
    }
    const visible = state.groups.filter(group => group.nodeIds.length >= 2);
    if (visible.length && !nodes) nodes = visualNodes();
    const entries = visible.map(group => ({ group, members: canvasGroupMembers(group, nodes) }))
      .filter(entry => entry.members.length >= 2);
    const html = entries.map(({ group }) => '<section class="canvas-group" data-canvas-group="' + safe(group.id) +
      '"><button type="button" class="canvas-group-title" title="拖动整组，双击修改组名"></button>' +
      '<div class="canvas-group-actions"><button type="button" data-group-action="rename">重命名</button>' +
      '<button type="button" data-group-action="ungroup">解组</button>' +
      '<button type="button" data-group-action="remove-cards">移除整组卡片</button></div></section>').join('');
    if (html !== groupMarkup) {
      groupsLayer.innerHTML = html;
      groupMarkup = html;
    }
    const selected = new Set(state.selectedIds);
    entries.forEach(({ group, members }, index) => {
      const box = groupsLayer.children[index];
      const title = box.querySelector('.canvas-group-title');
      if (title.textContent !== group.title) title.textContent = group.title;
      const left = Math.min(...members.map(node => node.x)) - 14;
      const top = Math.min(...members.map(node => node.y)) - 44;
      const right = Math.max(...members.map(node => node.x + node.width)) + 14;
      const bottom = Math.max(...members.map(node => node.y + node.height)) + 14;
      box.style.left = left + 'px';
      box.style.top = top + 'px';
      box.style.width = (right - left) + 'px';
      box.style.height = (bottom - top) + 'px';
      box.classList.toggle('is-selected', members.length === selected.size && members.every(node => selected.has(node.id)));
    });
  }

  function renderNodes() {
    const allVisual = visualNodes();
    renderCanvasGroups(allVisual);
    const {panX,panY,zoom}=state.view,margin=600;
    const left=(-panX-margin)/zoom,top=(-panY-margin)/zoom,right=(-panX+viewport.clientWidth+margin)/zoom,bottom=(-panY+viewport.clientHeight+margin)/zoom;
    const visual=allVisual.filter(node=>String(node.id)===String(state.selectedId)||String(node.id)===String(activePromptId)||(state.selectedIds||[]).includes(node.id)||(activePromptId&&String(node.replacesPromptId||'')===String(activePromptId))||(node.x+node.width>=left&&node.x<=right&&node.y+node.height>=top&&node.y<=bottom));
    const existing = new Map(Array.from(nodesLayer.children).map(el => [String(el.dataset.nodeId), el]));
    const entries = visual.map(node => {
      const markup = node.type === 'prompt' ? promptMarkup(node)
        : node.type === 'image' && node.role ? imageMarkup(node)
        : node.type === 'output' && node.job ? outputMarkup(node) : genericNodeMarkup(node);
      return {node, markup, element: existing.get(String(node.id))};
    });
    const changedIds = new Set(entries.filter(e => !e.element || canvasNodeMarkupCache.get(e.element) !== e.markup).map(e => String(e.node.id)));
    // Polling without visual changes must not disturb the active editor or media.
    if (!changedIds.size && entries.length === existing.size &&
        entries.every((entry, index) => entry.element === nodesLayer.children[index])) {
      mountComposerInSelectedCard();
      syncCreatorPreview();
      renderFilmstrip();
      return;
    }
    const editorState = captureCanvasEditorState();
    const preservedOutputMedia = captureStableOutputMedia(changedIds);
    parkComposer();
    const wanted = new Set(entries.map(e => String(e.node.id)));
    for (const [id, el] of existing) if (!wanted.has(id)) el.remove();
    let cursor = nodesLayer.firstElementChild;
    for (const entry of entries) {
      let element = entry.element;
      if (changedIds.has(String(entry.node.id))) {
        const template = document.createElement('template');
        template.innerHTML = entry.markup;
        const replacement = template.content.firstElementChild;
        if (element) {
          if (cursor === element) cursor = replacement;
          element.replaceWith(replacement);
        }
        element = replacement;
        canvasNodeMarkupCache.set(element, entry.markup);
      }
      if (element !== cursor) nodesLayer.insertBefore(element, cursor);
      cursor = element.nextElementSibling;
    }
    restoreStableOutputMedia(preservedOutputMedia, visual);
    restoreCanvasEditorState(editorState);
    mountComposerInSelectedCard();
    syncCreatorPreview();
    emptyHint.hidden = allVisual.length > 0;
    nodeCount.textContent = String(allVisual.length);
    renderEdges();
    renderMinimap();
    renderFilmstrip();
  }

  function edgePath(source, target) {
    const sx = source.x + source.width;
    const sy = source.y + source.height / 2;
    const tx = target.x;
    const ty = target.y + target.height / 2;
    const bend = Math.max(60, Math.abs(tx - sx) * .42);
    return `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`;
  }

  function renderEdges() {
    edgesLayer.innerHTML = '';
  }

  let minimapFrame = 0;
  let minimapNodeMarkup = null;
  function renderMinimap() {
    if (state.minimapCollapsed || minimapFrame) return;
    minimapFrame = requestAnimationFrame(() => {
      minimapFrame = 0;
      if (!state.minimapCollapsed) paintMinimap();
    });
  }
  function paintMinimap() {
    const all = visualNodes();
    if (!all.length) {
      minimap.innerHTML = '';
      minimapMetrics = null;
      minimapNodeMarkup = null;
      return;
    }
    const minX = Math.min(...all.map((node) => node.x)) - 120;
    const minY = Math.min(...all.map((node) => node.y)) - 120;
    const maxX = Math.max(...all.map((node) => node.x + node.width)) + 120;
    const maxY = Math.max(...all.map((node) => node.y + node.height)) + 120;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const scale = Math.min(168 / spanX, 84 / spanY);
    const offsetX = (176 - spanX * scale) / 2;
    const offsetY = (92 - spanY * scale) / 2;
    minimapMetrics = { minX, minY, scale, offsetX, offsetY };
    const nodeHtml = all.map((node) => `<span class="canvas-minimap-node ${node.type}" data-minimap-node-id="${safe(node.id)}" title="定位到${safe(node.type === 'output' ? node.job?.model || '视频结果' : node.title || '节点')}" style="left:${offsetX + (node.x - minX) * scale}px;top:${offsetY + (node.y - minY) * scale}px;width:${Math.max(3, node.width * scale)}px;height:${Math.max(3, node.height * scale)}px"></span>`).join('');
    const viewX = (-state.view.panX / state.view.zoom - minX) * scale + offsetX;
    const viewY = (-state.view.panY / state.view.zoom - minY) * scale + offsetY;
    const viewW = viewport.clientWidth / state.view.zoom * scale;
    const viewH = viewport.clientHeight / state.view.zoom * scale;
    if (minimapNodeMarkup !== nodeHtml) {
      minimap.innerHTML = nodeHtml + '<span class="canvas-minimap-view"></span>';
      minimapNodeMarkup = nodeHtml;
    }
    const view = minimap.querySelector('.canvas-minimap-view');
    if (view) Object.assign(view.style, {left: viewX + 'px', top: viewY + 'px', width: viewW + 'px', height: viewH + 'px'});
  }

  function renderFilmstrip() {
    const complete = currentJobs().filter((job) => job.url).slice(-8);
    const markup = complete.length ? `<span class="canvas-filmstrip-label">项目历史</span>${complete.map((job) => `<button type="button" class="filmstrip-item" data-filmstrip-job="${safe(job.clientId)}" title="从项目历史打开${safe(publicVideoJobModelName(job) || '已生成视频')}" aria-label="打开${safe(episodeShotLabel(job))}视频" style="color:inherit;cursor:pointer;font-size:10px">▶ ${safe(episodeShotLabel(job))}</button>`).join('')}` : '';
    if (filmstrip.dataset.markup !== markup) {
      filmstrip.innerHTML = markup;
      filmstrip.dataset.markup = markup;
    }
  }

  function selectedPromptNode() {
    const selected = state.nodes.find((node) => node.id === state.selectedId && node.type === 'prompt');
    if (selected) return selected;
    return state.nodes.find((node) => node.id === activePromptId && node.type === 'prompt') || promptNodes()[0] || null;
  }

  function promptMediaRefs(node) {
    if (!node || node.type !== 'prompt') return [];
    node.mediaRefs = normalizeMediaRefs(node.mediaRefs);
    return node.mediaRefs;
  }

  function composerItemName(item = {}) {
    return String(item.name || item.file?.name || '参考素材');
  }

  function sessionMediaPreviewUrl(file) {
    if (!(file instanceof File)) return '';
    let url = sessionMediaObjectUrls.get(file) || '';
    if (!url) {
      url = URL.createObjectURL(file);
      sessionMediaObjectUrls.set(file, url);
    }
    return url;
  }

  function composerItemPreviewUrl(item = {}, node = null) {
    const descriptor = mediaRefDescriptor(item);
    const sessionFile = item.file instanceof File
      ? item.file
      : (node && descriptor ? promptSessionFileMap(node)?.get(mediaRefKey(descriptor)) : null);
    return String(
      item.objectUrl
      || sessionMediaPreviewUrl(sessionFile)
      || item.thumbnailUrl
      || item.thumbnail_url
      || item.thumbUrl
      || item.thumb_url
      || item.previewUrl
      || item.preview_url
      || item.url
      || '',
    );
  }

  function composerItemLocalPreviewUrl(item = {}, node = null) {
    const descriptor = mediaRefDescriptor(item);
    const sessionFile = item.file instanceof File
      ? item.file
      : (node && descriptor ? promptSessionFileMap(node)?.get(mediaRefKey(descriptor)) : null);
    return String(item.objectUrl || sessionMediaPreviewUrl(sessionFile) || '');
  }

  function composerItemThumbnailUrl(item = {}) {
    return String(
      item.thumbnailUrl
      || item.thumbnail_url
      || item.thumbUrl
      || item.thumb_url
      || item.previewUrl
      || item.preview_url
      || '',
    );
  }

  function composerRemoteImagePreviewUrl(source) {
    if (!source) return '';
    try {
      const url = new URL(source, location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith('/data/')) return source;
      url.searchParams.set('preview', '512');
      return url.pathname + url.search + url.hash;
    } catch (_) { return source; }
  }

  function composerItemPreviewMarkup(item = {}, node = null, alt = '') {
    const localUrl = composerItemLocalPreviewUrl(item, node);
    const thumbnailUrl = composerItemThumbnailUrl(item);
    const remoteUrl = String(item.url || '');
    if (item.kind === 'image') {
      const source = localUrl || thumbnailUrl || composerRemoteImagePreviewUrl(remoteUrl);
      const fallback = remoteUrl && remoteUrl !== source ? remoteUrl : '';
      return source ? `<img src="${safe(source)}" alt="${safe(alt)}" data-composer-image-preview${fallback ? ` data-preview-fallback="${safe(fallback)}"` : ''} loading="lazy" decoding="async">` : '';
    }
    if (item.kind === 'video') {
      if (localUrl) return `<video src="${safe(localUrl)}" muted playsinline preload="metadata"></video>`;
      if (thumbnailUrl) return `<img class="canvas-video-poster" src="${safe(thumbnailUrl)}" alt="${safe(alt)}" loading="lazy" decoding="async">`;
      if (remoteUrl) return `<video src="${safe(remoteUrl)}" muted playsinline preload="metadata"></video>`;
    }
    return '';
  }

  function mediaRefDescriptor(item = {}) {
    return normalizeMediaRef({
      ...item,
      name: composerItemName(item),
      url: item.url || '',
    });
  }

  function serializePromptMediaRefs(node) {
    return promptMediaRefs(node).map((item) => ({ ...item }));
  }

  function promptSessionFileMap(node, create = false) {
    const id = String(node?.id || '');
    if (!id) return null;
    if (!promptSessionFiles.has(id) && create) promptSessionFiles.set(id, new Map());
    return promptSessionFiles.get(id) || null;
  }

  function rememberPromptSessionFile(node, descriptor, file) {
    if (!node || !(file instanceof File)) return;
    const key = mediaRefKey(descriptor);
    if (key) promptSessionFileMap(node, true).set(key, file);
  }

  function forgetPromptSessionFile(node, descriptor) {
    const files = promptSessionFileMap(node);
    if (!files) return;
    files.delete(mediaRefKey(descriptor));
    if (!files.size) promptSessionFiles.delete(String(node.id));
  }

  function pendingComposerFileMap(node, create = false) {
    const id = String(node?.id || '');
    if (!id) return null;
    if (!pendingComposerFiles.has(id) && create) pendingComposerFiles.set(id, new Map());
    return pendingComposerFiles.get(id) || null;
  }

  function rememberPendingComposerFile(node, item) {
    if (!node || !(item?.file instanceof File)) return;
    const alias = normalizeMediaAlias(item.fileAlias);
    if (!alias) return;
    pendingComposerFileMap(node, true).set(alias, item);
  }

  function forgetPendingComposerFile(node, item) {
    const files = pendingComposerFileMap(node);
    if (!files) return;
    const alias = normalizeMediaAlias(item?.fileAlias);
    if (alias) files.delete(alias);
    if (!files.size) pendingComposerFiles.delete(String(node.id));
  }

  function pendingPromptMediaRefs(node) {
    const files = pendingComposerFileMap(node);
    if (!files) return [];
    return [...files.values()].map(mediaRefDescriptor).filter(Boolean);
  }

  function promptMediaRefsForMode(node, mode = node?.settings?.mode || 'reference') {
    const refs = normalizeMediaRefs([
      ...serializePromptMediaRefs(node),
      ...pendingPromptMediaRefs(node),
    ]);
    if (mode === 'text') return [];
    if (mode === 'image') {
      const start = refs.find((item) => item.kind === 'image' && item.role === 'start') || refs.find((item) => item.kind === 'image');
      return start ? [start] : [];
    }
    if (mode === 'frames') {
      const images = refs.filter((item) => item.kind === 'image');
      const start = images.find((item) => item.role === 'start') || images[0];
      const end = images.find((item) => item.role === 'end') || images.find((item) => item !== start);
      return [start, end].filter(Boolean);
    }
    if (mode === 'multiframe') return canvasConfiguredModel(node?.settings?.modelId) ? refs.filter((item) => item.kind === 'image') : refs.filter((item) => item.kind === 'image').slice(0, 10);
    if (mode === 'continue' || mode === 'edit') {
      const source = refs.find((item) => item.kind === 'video');
      return source ? [source] : [];
    }
    return refs;
  }

  function generationPromptMediaRefs(node, mode = node?.settings?.mode || 'reference') {
    const files = promptSessionFileMap(node);
    const pending = pendingComposerFileMap(node);
    return promptMediaRefsForMode(node, mode).map((descriptor) => ({
      ...descriptor,
      file: files?.get(mediaRefKey(descriptor))
        || pending?.get(normalizeMediaAlias(descriptor.fileAlias))?.file
        || undefined,
    }));
  }

  function upsertPromptMediaRef(node, value) {
    if (!node || node.type !== 'prompt') return null;
    const descriptor = mediaRefDescriptor(value);
    if (!descriptor) return null;
    const refs = promptMediaRefs(node);
    const roleMatches = (item) => !descriptor.role || !item.role || item.role === descriptor.role;
    const candidates = new Set([
      mediaRefKey(descriptor),
      descriptor.providerFileId ? `${descriptor.kind}:provider:${descriptor.providerFileId}` : '',
      descriptor.referenceId ? `${descriptor.kind}:reference:${descriptor.referenceId}` : '',
      descriptor.assetId ? `${descriptor.kind}:asset:${descriptor.assetId}` : '',
      descriptor.sourceNodeId ? `${descriptor.kind}:node:${descriptor.sourceNodeId}` : '',
    ].filter(Boolean));
    const index = refs.findIndex((item) => candidates.has(mediaRefKey(item))
      || (descriptor.providerFileId && item.providerFileId === descriptor.providerFileId && item.kind === descriptor.kind && roleMatches(item))
      || (descriptor.referenceId && item.referenceId === descriptor.referenceId && item.kind === descriptor.kind && roleMatches(item))
      || (descriptor.assetId && item.assetId === descriptor.assetId && item.kind === descriptor.kind && roleMatches(item))
      || (descriptor.sourceNodeId && item.sourceNodeId === descriptor.sourceNodeId && item.kind === descriptor.kind && roleMatches(item))
      || (descriptor.fileAlias && item.fileAlias === descriptor.fileAlias && item.kind === descriptor.kind));
    if (index >= 0) {
      const previous = refs[index];
      if (mediaRefKey(previous) !== mediaRefKey(descriptor)) forgetPromptSessionFile(node, previous);
      refs[index] = normalizeMediaRef({
        ...refs[index],
        ...descriptor,
        fileAlias: descriptor.fileAlias || refs[index].fileAlias,
        mediaProbe: descriptor.mediaProbe || refs[index].mediaProbe || null,
      });
    } else {
      descriptor.fileAlias = descriptor.fileAlias || nextMediaAlias(refs, node.prompt);
      refs.push(descriptor);
    }
    node.mediaRefs = normalizeMediaRefs(refs);
    return node.mediaRefs.find((item) => mediaRefKey(item) === mediaRefKey(descriptor)) || descriptor;
  }

  function bindComposerItemToPrompt(item, node = selectedPromptNode()) {
    const descriptor = upsertPromptMediaRef(node, item);
    if (!descriptor) return null;
    if (item && typeof item === 'object') item.fileAlias = descriptor.fileAlias;
    rememberPromptSessionFile(node, descriptor, item?.file);
    persist(true);
    return descriptor;
  }

  function attachAccountReference(value, { role = '', insertMention = false } = {}) {
    const node = selectedPromptNode();
    if (!node) return null;
    const descriptor = mediaRefDescriptor({
      ...value,
      kind: value?.kind || value?.media_type || value?.mediaType,
      referenceId: value?.referenceId || value?.reference_id || value?.id,
      assetId: value?.assetId || value?.asset_id,
      providerFileId: value?.providerFileId || value?.provider_file_id,
      role,
    });
    const wanIssue = canvasWan30IncomingIssue(node, descriptor?.kind);
    if (wanIssue || (canvasWan30ModelId(node.settings?.modelId) && role)) { showToast(wanIssue || 'Wan 3.0 不支持首尾帧，请作为参考图添加'); return null; }
    const bound = upsertPromptMediaRef(node, descriptor);
    if (!bound) return null;
    restoreComposerFilesFromNode(node);
    if (role && bound.kind === 'image') applyMediaRefToFrame(role, bound);
    if (insertMention) insertComposerMention(bound);
    renderComposerAssets();
    renderNodes();
    persist(true);
    return { ...bound };
  }

  function detachAccountReference(value = {}) {
    const targetIds = new Set([
      value.id, value.referenceId, value.reference_id, value.assetId, value.asset_id,
      value.providerFileId, value.provider_file_id, value.sourceNodeId, value.source_node_id, value.url,
    ].map((item) => String(item || '')).filter(Boolean));
    if (!targetIds.size) return false;
    let changed = false;
    for (const prompt of promptNodes()) {
      const refs = promptMediaRefs(prompt);
      const removed = refs.filter((item) => [
        item.referenceId, item.assetId, item.providerFileId, item.sourceNodeId, item.url,
      ].some((id) => targetIds.has(String(id || ''))));
      if (!removed.length) continue;
      changed = true;
      for (const item of removed) {
        forgetPromptSessionFile(prompt, item);
        const alias = normalizeMediaAlias(item.fileAlias);
        if (alias && prompt.referenceSelectionReview?.required !== true
            && !String(prompt.importedPromptBaseline || '').startsWith('参考素材：')) {
          const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          prompt.prompt = String(prompt.prompt || '')
            .replace(new RegExp(`@\\[${escaped}\\]\\([^)]+\\)|@${escaped}(?!\\d)`, 'gu'), '')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();
        }
      }
      prompt.mediaRefs = refs.filter((item) => !removed.includes(item));
      syncReviewedReferencePrompt(prompt);
    }
    if (!changed) return false;
    syncLegacyPrompts();
    const active = selectedPromptNode();
    if (active) {
      restoreComposerFilesFromNode(active);
      setComposerPromptText(active.prompt);
    }
    renderNodes();
    renderComposerAssets();
    persist(true);
    return true;
  }

  function revokeComposerPreview(item) {
    const objectUrl = String(item?.objectUrl || '');
    if (objectUrl.startsWith('blob:') && sessionMediaObjectUrls.get(item?.file) !== objectUrl) URL.revokeObjectURL(objectUrl);
  }

  function stopComposerAudioPreview() {
    if (composerAudioPreview) {
      composerAudioPreview.pause();
      composerAudioPreview.removeAttribute('src');
    }
    composerAudioPreview = null;
    composerAudioPreviewIndex = -1;
    for (const button of assetStrip?.querySelectorAll('[data-preview-composer-audio]') || []) {
      button.textContent = '▶';
      button.setAttribute('aria-pressed', 'false');
    }
  }

  function toggleComposerAudioPreview(index, button) {
    const item = composerFiles[index];
    const source = composerItemPreviewUrl(item, selectedPromptNode());
    if (!item || item.kind !== 'audio' || !source) return showToast('这个音频暂时没有可试听的地址');
    if (composerAudioPreview && composerAudioPreviewIndex === index && !composerAudioPreview.paused) {
      stopComposerAudioPreview();
      return;
    }
    stopComposerAudioPreview();
    const player = document.createElement('audio');
    player.preload = 'metadata';
    player.src = source;
    player.addEventListener('ended', stopComposerAudioPreview, { once: true });
    player.addEventListener('error', () => {
      stopComposerAudioPreview();
      showToast('音频试听失败，请重新上传或检查素材地址');
    }, { once: true });
    composerAudioPreview = player;
    composerAudioPreviewIndex = index;
    button.textContent = 'Ⅱ';
    button.setAttribute('aria-pressed', 'true');
    player.play().catch((error) => {
      stopComposerAudioPreview();
      showToast(error.message || '音频试听失败');
    });
  }

  function clearComposerFileState() {
    stopComposerAudioPreview();
    composerFiles.forEach(revokeComposerPreview);
    composerFiles.splice(0, composerFiles.length);
  }

  function addComposerDescriptor(value, { file = null } = {}) {
    const descriptor = mediaRefDescriptor(value);
    if (!descriptor) return null;
    const key = mediaRefKey(descriptor);
    const hasStableIdentity = Boolean(descriptor.providerFileId || descriptor.referenceId || descriptor.assetId || descriptor.sourceNodeId || descriptor.url);
    const existing = composerFiles.find((item) => (mediaRefKey(item) === key && (hasStableIdentity || !file || item.file === file))
      || (descriptor.providerFileId && item.providerFileId === descriptor.providerFileId && item.kind === descriptor.kind && (!descriptor.role || !item.role || item.role === descriptor.role))
      || (descriptor.referenceId && item.referenceId === descriptor.referenceId && item.kind === descriptor.kind && (!descriptor.role || !item.role || item.role === descriptor.role)));
    if (existing) {
      Object.assign(existing, descriptor, {
        fileAlias: descriptor.fileAlias || existing.fileAlias,
        mediaProbe: descriptor.mediaProbe || existing.mediaProbe || null,
      });
      if (file) existing.file = file;
      return existing;
    }
    const item = { ...descriptor, file: file || null, objectUrl: '' };
    if (file) {
      item.objectUrl = sessionMediaPreviewUrl(file);
    }
    composerFiles.push(item);
    return item;
  }

  function resetCanvasFrameInput(role) {
    const input = document.querySelector(role === 'start' ? '#startFrame' : '#endFrame');
    const body = document.querySelector(role === 'start' ? '#startFrameBody' : '#endFrameBody');
    if (!input) return;
    if (String(input.dataset.previewUrl || '').startsWith('blob:')) URL.revokeObjectURL(input.dataset.previewUrl);
    input.value = '';
    for (const key of ['metasoFileId', 'comfyFileId', 'referenceId', 'previewUrl']) delete input.dataset[key];
    input.closest('.frame')?.classList.remove('selected-reference');
    if (body) body.innerHTML = role === 'start'
      ? '<span><strong>上传起始图</strong>点击选择或拖入图片，最大 30MB</span>'
      : '<span><strong>上传结束图（可选）</strong>用于控制视频最终画面</span>';
  }

  function applyMediaRefToFrame(role, item) {
    const input = document.querySelector(role === 'start' ? '#startFrame' : '#endFrame');
    const body = document.querySelector(role === 'start' ? '#startFrameBody' : '#endFrameBody');
    if (!input || !item) return;
    if (item.file instanceof File) {
      input.dataset.canvasMediaSync = '1';
      try { assignFile(input, item.file); } finally { delete input.dataset.canvasMediaSync; }
    }
    else resetCanvasFrameInput(role);
    if (item.providerFileId) {
      if (item.provider === 'comfyui-local') input.dataset.comfyFileId = item.providerFileId;
      else input.dataset.metasoFileId = item.providerFileId;
    }
    if (item.referenceId || item.providerFileId) input.dataset.referenceId = item.referenceId || `provider:${item.providerFileId}`;
    input.closest('.frame')?.classList.add('selected-reference');
    if (!(item.file instanceof File) && body) {
      const preview = composerItemPreviewUrl(item, selectedPromptNode());
      body.innerHTML = preview
        ? `<img src="${safe(preview)}" alt="${safe(composerItemName(item))}" loading="lazy" decoding="async">`
        : `<span><strong>${safe(composerItemName(item))}</strong>已绑定账号参考素材</span>`;
    }
  }

  function syncComposerFramesForMode(mode = state.composerMode) {
    resetCanvasFrameInput('start');
    resetCanvasFrameInput('end');
    const images = composerFiles.filter((item) => item.kind === 'image');
    if (mode === 'image' && images[0]) applyMediaRefToFrame('start', images[0]);
    if (mode === 'frames') {
      const start = images.find((item) => item.role === 'start') || images[0];
      const end = images.find((item) => item.role === 'end') || images.find((item) => item !== start) || images[1];
      if (start) applyMediaRefToFrame('start', start);
      if (end) applyMediaRefToFrame('end', end);
    }
    if (typeof updateFrameUploadState === 'function') updateFrameUploadState();
    if (typeof updateRouteHint === 'function') updateRouteHint();
  }

  function restoreComposerFilesFromNode(node) {
    clearComposerFileState();
    const sessionFiles = promptSessionFileMap(node);
    for (const descriptor of serializePromptMediaRefs(node)) {
      addComposerDescriptor(descriptor, { file: sessionFiles?.get(mediaRefKey(descriptor)) || null });
    }
    const stableAliases = new Set(composerFiles.map((item) => normalizeMediaAlias(item.fileAlias)).filter(Boolean));
    for (const pending of pendingComposerFileMap(node)?.values() || []) {
      const alias = normalizeMediaAlias(pending.fileAlias);
      if (!alias || stableAliases.has(alias) || !(pending.file instanceof File)) continue;
      const restored = addComposerDescriptor(pending, { file: pending.file });
      if (!restored) continue;
      restored.uploadPending = Boolean(pending.uploadPending);
      restored.uploadError = String(pending.uploadError || '');
      rememberPendingComposerFile(node, restored);
    }
    syncComposerFramesForMode(node?.settings?.mode || state.composerMode);
  }

  let composerUploadRenderFrame = 0;

  function updateComposerUploadProgress(item, value) {
    if (!item) return;
    item.uploadProgress = clamp(Math.round(Number(value || 0)), 0, 100);
    if (composerUploadRenderFrame) return;
    composerUploadRenderFrame = requestAnimationFrame(() => {
      composerUploadRenderFrame = 0;
      if (composerFiles.includes(item)) renderComposerAssets();
      syncGenerateState();
    });
  }

  function uploadRequestWithProgress(url, body, {
    method = 'PUT',
    headers = {},
    timeout = LOCAL_MEDIA_UPLOAD_TIMEOUT_MS,
    onProgress = null,
  } = {}) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = timeout;
      for (const [name, value] of Object.entries(headers || {})) {
        if (value !== undefined && value !== null && String(value)) xhr.setRequestHeader(name, String(value));
      }
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && typeof onProgress === 'function') onProgress(event.loaded / Math.max(1, event.total));
      };
      xhr.onload = () => {
        let data = {};
        try { data = xhr.responseText ? JSON.parse(xhr.responseText) : {}; } catch (_) { data = {}; }
        if (xhr.status >= 200 && xhr.status < 300) resolve({ status: xhr.status, data });
        else reject(new Error(String(data.detail || data.error || `上传失败（${xhr.status}）`)));
      };
      xhr.onerror = () => reject(new TypeError('素材上传时网络中断'));
      xhr.ontimeout = () => reject(new DOMException('素材上传超时', 'TimeoutError'));
      xhr.onabort = () => reject(new DOMException('素材上传已取消', 'AbortError'));
      xhr.send(body);
    });
  }

  async function saveMediaAssetViaPresignedUpload(item) {
    const filename = item.file.name || composerItemName(item);
    const query = new URLSearchParams({
      filename,
      content_type: item.file.type || 'application/octet-stream',
      size: String(item.file.size || 0),
    });
    let stage = 'presign';
    try {
      updateComposerUploadProgress(item, 1);
      const presign = await getJSON(`/api/upload/file-presign?${query}`);
      const uploadUrl = String(presign.upload_url || '');
      if (!uploadUrl) throw new Error('素材上传凭证未返回上传地址');
      stage = 'upload';
      const uploaded = await uploadRequestWithProgress(uploadUrl, item.file, {
        headers: presign.headers && typeof presign.headers === 'object'
          ? presign.headers
          : { 'Content-Type': item.file.type || 'application/octet-stream' },
        onProgress: (progress) => updateComposerUploadProgress(item, 2 + progress * 92),
      });
      // 预签名上传端点会直接返回已注册的素材（含真实 /static 地址与正确名称），
      // 有就直接复用，避免再用占位地址注册出打不开的素材。
      const uploadedAsset = uploaded.data?.asset && typeof uploaded.data.asset === 'object' ? uploaded.data.asset : null;
      if (uploadedAsset && uploadedAsset.id && uploadedAsset.url) {
        updateComposerUploadProgress(item, 100);
        return uploadedAsset;
      }
      const sourceUrl = String(uploaded.data?.file_url || uploaded.data?.url || presign.file_url || presign.url || '');
      if (!sourceUrl) throw new Error('素材上传完成但未返回文件地址');
      stage = 'register';
      updateComposerUploadProgress(item, 96);
      const registered = await getJSON('/api/assets/from-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bfs_url: sourceUrl,
          url: sourceUrl,
          name: filename,
          mime_type: item.file.type || 'application/octet-stream',
          size_bytes: item.file.size || 0,
          project_id: projectKey,
        }),
      });
      updateComposerUploadProgress(item, 100);
      const asset = registered.asset && typeof registered.asset === 'object'
        ? registered.asset
        : (registered && typeof registered === 'object' ? registered : {});
      if (registered.media_probe && !asset.media_probe) asset.media_probe = registered.media_probe;
      return asset;
    } catch (error) {
      error.presignedUploadStage = stage;
      throw error;
    }
  }

  async function saveMediaAssetViaLegacyMultipart(item) {
    const form = new FormData();
    form.append('file', item.file, item.file.name || composerItemName(item));
    form.append('project_id', projectKey);
    updateComposerUploadProgress(item, 1);
    const uploaded = await uploadRequestWithProgress(`/api/assets/upload?project_id=${encodeURIComponent(projectKey)}`, form, {
      method: 'POST',
      onProgress: (progress) => updateComposerUploadProgress(item, 1 + progress * 98),
    });
    updateComposerUploadProgress(item, 100);
    const data = uploaded.data || {};
    const asset = data.asset && typeof data.asset === 'object'
      ? data.asset
      : (data && typeof data === 'object' ? data : {});
    if (data.media_probe && !asset.media_probe) asset.media_probe = data.media_probe;
    return asset;
  }

  async function ensureLocalMediaAsset(item) {
    if (!item || !['image', 'video', 'audio'].includes(item.kind) || !(item.file instanceof File)) return item;
    if (item.assetId && item.url) return item;
    let asset;
    try {
      asset = await saveMediaAssetViaPresignedUpload(item);
    } catch (error) {
      // Only use the legacy route when this server does not expose the new
      // presign contract.  Retrying after the byte transfer began can upload
      // the same large file twice and recreates the original bottleneck.
      if (error?.presignedUploadStage !== 'presign') {
        item.uploadProgress = 0;
        if (error?.name === 'TimeoutError') throw new Error(`素材“${composerItemName(item)}”保存超时，请检查网络后重试`);
        if (error?.name === 'TypeError') throw new Error(`素材“${composerItemName(item)}”保存时网络中断，请检查网络后重试`);
        throw error;
      }
      try {
        asset = await saveMediaAssetViaLegacyMultipart(item);
      } catch (fallbackError) {
        item.uploadProgress = 0;
        if (fallbackError?.name === 'TimeoutError') throw new Error(`素材“${composerItemName(item)}”保存超时，请检查网络后重试`);
        if (fallbackError?.name === 'TypeError') throw new Error(`素材“${composerItemName(item)}”保存时网络中断，请检查网络后重试`);
        throw fallbackError;
      }
    }
    item.assetId = String(asset.id || asset.asset_id || item.assetId || '');
    item.url = String(asset.url || item.url || '');
    item.thumbnailUrl = String(asset.thumbnail_url || asset.thumb_url || asset.preview_url || item.thumbnailUrl || '');
    item.name = normalizeTaskName(asset.name || item.name, composerItemName(item));
    item.mediaProbe = normalizeMediaProbe(asset.media_probe) || item.mediaProbe || null;
    if (!item.assetId || !item.url) throw new Error('本地素材保存后没有返回可恢复的资源');
    return item;
  }

  // 上传图片/视频到画布：保存为项目素材后，生成一个可直接预览的素材节点。
  async function uploadCanvasMediaFiles(files, point) {
    const list = Array.from(files || []);
    if (!list.length) return 0;
    showToast(`正在上传 ${list.length} 个素材到画布…`);
    const base = point && Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y))
      ? { x: Number(point.x), y: Number(point.y) }
      : visibleCanvasTaskPosition();
    let added = 0;
    for (const file of list) {
      const isVideo = /^video\//i.test(file.type);
      const isImage = /^image\//i.test(file.type);
      if (!isVideo && !isImage) {
        showToast(`不支持的素材类型：${file.name}`);
        continue;
      }
      const kind = isVideo ? 'video' : 'image';
      const item = { id: uid('upload'), kind, name: file.name, file, uploadProgress: 0 };
      try {
        await ensureLocalMediaAsset(item);
        state.nodes.push({
          id: uid(kind),
          type: kind,
          x: base.x + added * 28,
          y: base.y + added * 28,
          title: item.name || file.name,
          url: item.url,
          assetId: item.assetId,
          mimeType: file.type,
          mediaType: file.type,
          summary: '',
        });
        added += 1;
      } catch (error) {
        showToast(`素材「${file.name}」上传失败：${error?.message || error}`);
      }
    }
    if (added) {
      renderNodes();
      scheduleRemoteWorkbenchSave();
      showToast(`已添加 ${added} 个素材到画布`);
    }
    return added;
  }

  function pickCanvasMediaUpload(point) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,video/*';
    input.multiple = true;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      input.remove();
      if (files.length) void uploadCanvasMediaFiles(files, point);
    });
    input.click();
  }

  function selectedOutputJob() {
    if (!state.selectedId.startsWith('job:')) return null;
    const clientId = state.selectedId.slice(4);
    return currentJobs().find((job) => String(job.clientId) === clientId) || null;
  }

  function openUnifiedVideoJob(job) {
    if (!job) return '';
    const prompt = state.nodes.find((node) => node.type === 'prompt' && String(node.id) === String(job.canvasNodeId || ''));
    if (prompt) {
      syncUnifiedVideoName(job, prompt);
      selectNode(prompt.id);
      activeCreatorJobId = String(job.clientId || '');
      syncCreatorPreview();
      return `job:${job.clientId}`;
    }
    activeCreatorJobId = String(job.clientId || '');
    const outputId = job.clientId ? `job:${job.clientId}` : '';
    if (!outputId || !visualNodes().some((node) => node.id === outputId)) return '';
    selectNode(outputId);
    return outputId;
  }

  function openLatestUnifiedVideoResult() {
    if (state.selectedId || state.composerOpen) return '';
    const candidates = currentJobs()
      .map((job, index) => ({ job, index, created: Date.parse(String(job.createdAt || job.created_at || '')) }))
      .filter(({ job }) => job?.url && job.mediaKind !== 'audio' && state.nodes.some((node) => node.type === 'prompt' && String(node.id) === String(job.canvasNodeId || '')))
      .sort((first, second) => {
        const firstTime = Number.isFinite(first.created) ? first.created : -1;
        const secondTime = Number.isFinite(second.created) ? second.created : -1;
        return firstTime - secondTime || first.index - second.index;
      });
    return openUnifiedVideoJob(candidates.at(-1)?.job);
  }

  const composerModes = {
    reference: { label: '全能参考', generateType: 'ref2v', operation: 'auto', input: '', requirements: [] },
    image: { label: '图生视频', generateType: 'i2v', operation: 'image_to_video', input: 'image', requirements: ['image_to_video', 'first_frame'] },
    frames: { label: '首尾帧', generateType: 'firstlast', operation: 'image_to_video', input: 'image', requirements: ['image_to_video', 'first_frame', 'last_frame'] },
    multiframe: { label: '智能多帧', generateType: 'ref2v', operation: 'image_to_video', input: 'image', requirements: ['image_to_video', 'multi_reference'] },
    edit: { label: '视频编辑', generateType: 'video_edit', operation: 'video_to_video', input: 'video', requirements: ['video_to_video'] },
    continue: { label: '视频续写', generateType: 'clip2v', operation: 'video_to_video', input: 'video', requirements: ['video_to_video'] },
    text: { label: '文生视频', generateType: 't2v', operation: 'text_to_video', input: 'text', requirements: ['text_to_video'] },
  };

  function videoModelCandidates() {
    let catalog = [];
    try { catalog = Array.isArray(videoModels) ? videoModels : []; } catch (_) { catalog = []; }
    const selectedId = document.querySelector('#videoModel')?.value || 'auto';
    if (selectedId !== 'auto') catalog = catalog.filter((model) => model.id === selectedId);
    return catalog;
  }

  function modelSupportsMode(model, mode) {
    if (canvasSeedanceModelId(model?.id) === SEEDANCE20_MINI_VIDEO_MODEL_ID && !['text', 'reference'].includes(mode)) return false;
    if ((canvasWan30ModelId(model?.id)||canvasSeedanceModelId(model?.id)===SEEDANCE20_VIDEO_MODEL_ID) && mode !== 'reference') return false;
    const requirements = composerModes[mode]?.requirements || [];
    const capabilities = new Set(model?.capabilities || []);
    return requirements.every((required) => {
      return capabilities.has(required);
    });
  }

  function modeAvailability(mode) {
    const models = videoModelCandidates();
    if (canvasSeedanceModelId(composerModel?.value) === SEEDANCE20_MINI_VIDEO_MODEL_ID && !['text', 'reference'].includes(mode)) return {available:false,reason:'Seedance2.0 Mini 仅支持文生视频和全能参考，不支持首尾帧或编辑'};
    if (canvasWan30ModelId(composerModel?.value) && mode !== 'reference') return {available:false,reason:'Wan 3.0 请使用全能参考模式，仅支持图片与音频参考'};
    if (canvasSeedanceModelId(composerModel?.value)===SEEDANCE20_VIDEO_MODEL_ID && mode !== 'reference') return {available:false,reason:'Seedance2.0 当前通道请使用全能参考模式，仅支持图片参考'};
    if (!models.length) return { available: true, reason: '' };
    if (models.some((model) => modelSupportsMode(model, mode))) return { available: true, reason: '' };
    const label = composerModes[mode]?.label || '当前模式';
    if (['edit', 'continue'].includes(mode) && wanVideoEditModels().length) {
      return {
        available: false,
        reason: `${label}上传本地视频时需要 ComfyUI；Wan 2.7 云端编辑请从已完成的云端视频卡片进入“高级视频编辑”。`,
      };
    }
    return { available: false, reason: `${label}需要相应的视频模型能力；请在管理台连接兼容的本地 ComfyUI 工作流，或切换模型。` };
  }

  function refreshModeAvailability() {
    for (const button of studio.querySelectorAll('[data-composer-mode]')) {
      const availability = modeAvailability(button.dataset.composerMode);
      button.dataset.unavailable = availability.available ? '' : 'true';
      button.removeAttribute('aria-disabled');
      button.title = availability.reason;
    }
  }

  function copyOptions(target, source, fallback = []) {
    if (!target) return;
    const options = source ? [...source.options].map((option) => ({ value: option.value, label: option.textContent, disabled: option.disabled })) : fallback;
    const value = canvasPublicModelId(source?.value || target.value || options[0]?.value || '');
    target.innerHTML = options.map((option) => `<option value="${safe(option.value)}"${option.disabled ? ' disabled' : ''}>${safe(option.label)}</option>`).join('');
    if ([...target.options].some((option) => option.value === value)) target.value = value;
  }

  function renderComposerOptions() {
    renderBatchModelOptions();
    copyOptions(composerModel, document.querySelector('#videoModel'), [{value:H3_VIDEO_MODEL_ID,label:'MiniMax H3 · 云端'}]);
    copyOptions(composerSkill, document.querySelector('#skillSelect'), [{ value: '', label: '不使用 Skill' }]);
    copyOptions(composerRatio, document.querySelector('#ratio'), [{ value: '16:9', label: '16:9' }]);
    copyOptions(composerResolution, document.querySelector('#resolution'), [{ value: '768P', label: '768P' }]);
    const durationSource = document.querySelector('#duration');
    const currentDuration = String(durationSource?.value || 5);
    composerDuration.innerHTML = Array.from({ length: canvasDurationLimit(composerModel?.value) - canvasDurationMinimum(composerModel?.value) + 1 }, (_, index) => index + canvasDurationMinimum(composerModel?.value)).map((value) => `<option value="${value}">${value}S</option>`).join('');
    composerDuration.value = [...composerDuration.options].some((option) => option.value === currentDuration) ? currentDuration : '5';
    applyComposerModelSchema();
    refreshModeAvailability();
    updateComposerCost();
  }

  function renderBatchModelOptions() {
    if (!batchModelSelect) return;
    const previous = canvasPublicModelId(batchModelSelect.value);
    const options = typeof compatibleVideoModels === 'function'
      ? compatibleVideoModels('text_to_video').map(model => ({ value: model.id, textContent: `${model.name} · 云端`, disabled: false }))
      : [...(document.querySelector('#videoModel')?.options || [])].filter(option => option.value && option.value !== 'auto');
    const missing = previous && !options.some(option => option.value === previous);
    const markup = '<option value="">按卡片模型</option>'
      + (missing ? `<option value="${safe(previous)}" disabled>原批量模型 · 暂不可用</option>` : '')
      + options.map(option => `<option value="${safe(option.value)}"${option.disabled ? ' disabled' : ''}>${safe(option.textContent)}</option>`).join('');
    if (batchModelSelect.innerHTML !== markup) batchModelSelect.innerHTML = markup;
    batchModelSelect.value = previous;
  }

  function selectedVideoModelConfig() {
    const candidates = videoModelCandidates();
    const supported = candidates.filter((model) => modelSupportsMode(model, state.composerMode));
    const priority = (model) => {
      const provider = String(model?.provider || '').toLowerCase();
      const capabilities = new Set(model?.capabilities || []);
      const signature = [model?.id, model?.name, model?.model].map((value) => String(value || '').toLowerCase()).join(' ');
      if (['edit', 'continue'].includes(state.composerMode)) {
        if (isWanVideoEditModel(model)) return 10;
        if (provider === 'comfyui-local' && capabilities.has('video_to_video')) return 8;
        return capabilities.has('video_to_video') ? 5 : 0;
      }
      if (provider === 'metaso' && /minimax[-\s]?h3/.test(signature)) return 10;
      if (provider === 'metaso') return 8;
      return provider === 'comfyui-local' ? 5 : 1;
    };
    supported.sort((first, second) => priority(second) - priority(first));
    return supported[0] || candidates[0] || null;
  }

  // 能力校正提示：同一条提示只弹一次，避免每次重渲染刷屏。
  let lastCapabilityNotice = '';
  function notifyCapabilityCorrection(text) {
    if (!text || text === lastCapabilityNotice) return;
    lastCapabilityNotice = text;
    if (composerCost) composerCost.title = text;
    showToast(text);
  }
  function nearestRatioValue(wanted, ratios) {
    const parse = (value) => { const [w, h] = String(value || '').split(':').map(Number); return w > 0 && h > 0 ? w / h : 0; };
    if (!Array.isArray(ratios) || !ratios.length) return '';
    if (ratios.includes(wanted)) return wanted;
    const target = parse(wanted);
    if (!target) return ratios[0];
    return ratios.reduce((best, cur) => (Math.abs(Math.log(parse(cur) / target)) < Math.abs(Math.log(parse(best) / target)) ? cur : best), ratios[0]);
  }

  function replaceSelectValues(select, values, formatter = (value) => String(value), fallback = '', disabledValue = '') {
    if (!select) return;
    if (!Array.isArray(values) || !values.length) {
      // 能力数据缺失时绝不留空白下拉框：给出禁用占位项并说明原因。
      const placeholder = '<option value="" selected disabled>能力未登记，暂不可选</option>';
      if (select.innerHTML !== placeholder) select.innerHTML = placeholder;
      select.value = '';
      return;
    }
    const previous = String(select.value || '');
    const markup = values.map((value) => `<option value="${safe(value)}"${disabledValue && value === disabledValue ? ' disabled=""' : ''}>${safe(formatter(value))}</option>`).join('');
    if (select.innerHTML !== markup) select.innerHTML = markup;
    select.value = values.map(String).includes(previous) ? previous : String(values.includes(fallback) ? fallback : values[0]);
  }

  function applyComposerModelSchema() {
    const model = selectedVideoModelConfig();
    const constraints = model?.constraints || {};
    const modelId = composerModel?.value || model?.id || H3_VIDEO_MODEL_ID;
    if (composerPrompt) composerPrompt.maxLength = videoPromptLimit(modelId);
    const flatResolution = isSeedanceFlatVideoModel(modelId);
    const resolutions = canvasConfiguredModel(modelId) || modelId === H3_VIDEO_MODEL_ID || canvasSeedanceModelId(modelId) || canvasWan30ModelId(modelId)
      ? canvasModelResolutions(modelId) : constraints.resolutions || [];
    const defaultResolution = canvasConfiguredModel(modelId) ? normalizeRoutedVideoResolution('', modelId) || resolutions[0] || '' : canvasSeedanceModelId(modelId) || canvasWan30ModelId(modelId) ? '720P' : '768P';
    const resolutionLabel = (value, displayModelId) => `${canvasResolutionLabel(value, displayModelId)}${canvasResolutionAvailable(model || { id: modelId }, value) ? '' : ' · 暂不可用'}`;
    const selected = selectedPromptNode();
    const savedResolution = selected?.settings?.modelId === modelId ? selected.settings.resolution : '';
    const chosenResolution = savedResolution ? normalizeRoutedVideoResolution(savedResolution, modelId) : '';
    // 换模型后旧值可能来自另一个模型：不再显示「不支持，请重新选择」，直接校正并给一行说明。
    const unsupported = '';
    if (chosenResolution && resolutions.length && !resolutions.includes(chosenResolution)) {
      notifyCapabilityCorrection(`已将分辨率由 ${chosenResolution} 调整为 ${resolutions[0]}（该模型支持：${resolutions.join('/')}）`);
    }
    for (const select of [composerResolution, document.querySelector('#resolution')]) {
      if (flatResolution && select === composerResolution) {
        replaceSelectValues(select, [chosenResolution || defaultResolution], () => '720P', '', unsupported);
        continue;
      }
      replaceSelectValues(select, unsupported ? [...resolutions, unsupported] : resolutions,
        value => value === unsupported ? `${value} · 不支持，请重新选择` : resolutionLabel(value, select === composerResolution ? modelId : undefined), unsupported || defaultResolution, unsupported);
      if (unsupported && select) select.value = unsupported;
      else if (flatResolution && select) select.value = chosenResolution || defaultResolution;
    }
    const ratios = (canvasConfiguredModel(modelId) ? videoModelRatios(modelId, composerResolution?.value) : canvasWan30ModelId(modelId) ? ['16:9','9:16','4:3','3:4','1:1'] : canvasRatiosForResolution(constraints, composerResolution?.value) || []).filter(Boolean);
    // 比例默认跟随项目画幅；模型不支持时提示并给最接近的可选项，不静默改变。
    const projectRatio = String(videoContext?.aspectRatio || '16:9');
    const preferredRatio = ratios.includes(projectRatio) ? projectRatio : nearestRatioValue(projectRatio, ratios);
    if (ratios.length && !ratios.includes(projectRatio)) {
      notifyCapabilityCorrection(`该模型不支持项目画幅 ${projectRatio}，已选择最接近的 ${preferredRatio}（可选：${ratios.join('、')}）`);
    }
    const savedRatio = selected?.settings?.modelId === modelId ? String(selected.settings.ratio || '') : '';
    let targetRatio = savedRatio && ratios.includes(savedRatio) ? savedRatio : (preferredRatio || ratios[0] || '');
    if (savedRatio && ratios.length && !ratios.includes(savedRatio)) {
      notifyCapabilityCorrection(`已将画幅由 ${savedRatio} 调整为 ${targetRatio}（该模型支持：${ratios.join('、')}）`);
    }
    for (const select of [composerRatio, document.querySelector('#ratio')]) {
      replaceSelectValues(select, ratios, value => String(value), targetRatio);
      if (select && ratios.includes(targetRatio)) select.value = targetRatio;
    }
    let durations = Array.isArray(constraints.durations) ? constraints.durations.map(Number).filter(Number.isFinite) : [];
    if (!durations.length && Number.isFinite(Number(constraints.duration_min)) && Number.isFinite(Number(constraints.duration_max))) {
      const minimum = Number(constraints.duration_min);
      const maximum = Number(constraints.duration_max);
      durations = Array.from({ length: Math.max(0, maximum - minimum + 1) }, (_, index) => minimum + index);
    }
    const limit = canvasDurationLimit(modelId), minimum = canvasDurationMinimum(modelId);
    durations = (durations.length ? durations : Array.from({ length: limit - minimum + 1 }, (_, index) => index + minimum)).filter(value => Number.isInteger(value) && value >= minimum && value <= limit);
    let targetDuration = 5;
    if (durations.length) {
      const savedDuration = selected?.settings?.modelId === modelId && selected.settings.duration != null
        ? Number(selected.settings.duration) : null;
      const preferredDuration = durations.includes(5) ? 5 : durations[0];
      targetDuration = savedDuration != null && Number.isFinite(savedDuration) && durations.includes(savedDuration)
        ? savedDuration : preferredDuration;
      if (savedDuration != null && Number.isFinite(savedDuration) && !durations.includes(savedDuration)) {
        notifyCapabilityCorrection(`已将时长由 ${savedDuration} 秒调整为 ${targetDuration} 秒（该模型支持：${durations[0]}–${durations[durations.length - 1]} 秒）`);
      }
    }
    replaceSelectValues(composerDuration, durations, value => `${value}S`, targetDuration);
    const durationSource = document.querySelector('#duration');
    if (durationSource) { durationSource.min = String(minimum); durationSource.max = String(limit); }
    for (const [target, selector] of [[composerResolution, '#resolution'], [composerRatio, '#ratio'], [composerDuration, '#duration']]) {
      const source = document.querySelector(selector);
      if (!target || !source) continue;
      if (!source.options || [...source.options].some((option) => option.value === target.value)) source.value = target.value;
    }

    const declared = constraints.advanced_parameters || constraints.parameters || constraints.input_types || [];
    const declaredNames = new Set(Array.isArray(declared) ? declared : Object.keys(declared || {}));
    const supported = model?.provider === 'metaso' || canvasSeedanceModelId(modelId) || canvasWan30ModelId(modelId)
      ? new Set(['negative_prompt', 'shot_type', 'quantity', 'sound', 'ambience_audio'])
      : new Set(['quantity', ...declaredNames]);
    for (const field of studio.querySelectorAll('[data-model-param]')) {
      field.hidden = Boolean(model) && !supported.has(field.dataset.modelParam);
    }
  }

  function updateComposerCost() {
    if (!composerCost) return;
    clearTimeout(costEstimateTimer);
    costEstimateController?.abort();
    const chosenModel = selectedVideoModelConfig() || { id: composerModel?.value };
    if (!canvasResolutionAvailable(chosenModel, composerResolution?.value || '768P')) {
      composerCost.textContent = '暂不可用';
      composerCost.title = '当前分辨率尚未开通，暂不可提交生成';
      return;
    }
    const duration = Number(composerDuration?.value || 5);
    const quantity = Math.max(1, Number(composerGenerateCount?.value || 1));
    const fallbackCredits = videoCreditValue(duration, composerResolution?.value || '768P', composerModel?.value) * quantity;
    if (canvasConfiguredModel(chosenModel)) { setComposerCostValue(fallbackCredits, quantity, duration); return; }
    const text = formatCredits(fallbackCredits);
    const svg = composerCost.querySelector('svg')?.outerHTML || '';
    composerCost.innerHTML = `${svg}<span>${text}</span><em>积分</em>`;
    composerCost.title = `${quantity} 个结果预计消耗 ${text} 积分，正在按后台规则实时核算`;
    costEstimateTimer = setTimeout(async () => {
      const params = new URLSearchParams({
        model_name: composerModel?.value || 'auto',
        service_type: 'VIDEO',
        quantity: String(quantity),
        duration: String(duration),
        ref_video_seconds: String(duration),
        quality: composerResolution?.value || '768P',
        num_ref_images: String(activeComposerFiles().filter((item) => item.kind === 'image').length),
        has_ref_video: String(activeComposerFiles().some((item) => item.kind === 'video')),
        mode: composerModes[state.composerMode]?.generateType || 'ref2v',
      });
      const key = params.toString();
      const cached = costEstimateCache.get(key);
      if (cached && Date.now() - cached.time < 300000) {
        setComposerCostValue(cached.value, quantity, duration);
        return;
      }
      const controller = new AbortController();
      costEstimateController = controller;
      try {
        const response = await fetch(`/api/credit/estimate?${key}`, { credentials: 'same-origin', signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted || costEstimateController !== controller) return;
        if (!response.ok) throw new Error(data.detail || '积分估算失败');
        const value = Number(data?.data?.estimated_credits ?? fallbackCredits);
        if (!Number.isFinite(value)) return;
        costEstimateCache.set(key, { value, time: Date.now() });
        setComposerCostValue(value, quantity, duration);
      } catch (error) {
        if (!controller.signal.aborted && error.name !== 'AbortError') composerCost.title = `${quantity} 个结果预计消耗 ${text} 积分（后台估算暂不可用，使用当前积分规则）`;
      }
    }, 400);
  }

  function setComposerCostValue(value, quantity, duration) {
    if (!composerCost) return;
    const text = formatCredits(value);
    const svg = composerCost.querySelector('svg')?.outerHTML || '';
    composerCost.innerHTML = `${svg}<span>${text}</span><em>积分</em>`;
    composerCost.title = `${quantity} 个结果、每个 ${duration} 秒，预计消耗 ${text} 积分`;
  }

  // MiniMax-H3（768P）积分单价：4-11 秒按表计费，30 秒单独定价，其余按每秒 10.2 递增。
  const H3_CREDIT_PRICES = { 4: 46.5, 5: 56.7, 6: 66.9, 7: 77.1, 8: 87.3, 9: 97.5, 10: 107.7, 11: 117.9, 30: 617.7 };
  function h3CreditValue(duration) {
    const sec = Math.max(4, Math.round(Number(duration) || 5));
    const fixed = H3_CREDIT_PRICES[sec];
    const value = fixed != null ? fixed : 46.5 + (sec - 4) * 10.2;
    return Math.round(value * 10) / 10;
  }

  function videoCreditValue(duration, resolution = '768P', modelId = '') {
    if (modelId === H3_VIDEO_MODEL_ID || /minimax[-_ ]?h3/i.test(String(modelId))) return h3CreditValue(duration);
    if (canvasConfiguredModel(modelId)) return videoCreditEstimate(duration, resolution, modelId);
    if (modelId === 'aliyun-bailian:wan2.7-videoedit' || modelId === 'wan2.7-videoedit') return wanVideoCreditValue(duration);
    if (canvasWan30ModelId(modelId)) return videoCreditEstimate(duration, resolution, modelId);
    const seedanceModelId = canvasSeedanceModelId(modelId);
    if (seedanceModelId) {
      const rates = seedanceModelId === SEEDANCE20_MINI_VIDEO_MODEL_ID
        ? { '480P': 3.2, '720P': 6.4 }
        : seedanceModelId === SEEDANCE20_VIDEO_MODEL_ID ? { '480P': 5.8, '720P': 11, '768P': 11 }
        : { '480P': 6.2, '720P': 10, '768P': 10, '1080P': 20 };
      const selected = String(resolution || '720P').trim().toUpperCase().replace(/^768P$/, '720P');
      const source = canvasSourceResolution(selected);
      const surcharge = /^1080P_FROM_(480P|720P)$/.test(selected) ? 1.5 : /^2K_FROM_(480P|720P)$/.test(selected) ? 2.5 : 0;
      const cost = canvasModelConfig(seedanceModelId)?.cost;
      const catalogRates = cost?.currency === 'CREDITS' && cost?.unit === 'second' ? cost.rates || {} : {};
      const validRate = value => (typeof value === 'number' || (typeof value === 'string' && value.trim())) && Number.isFinite(Number(value)) && Number(value) > 0;
      const rate = validRate(catalogRates[selected]) ? Number(catalogRates[selected])
        : (validRate(catalogRates[source]) ? Number(catalogRates[source]) : rates[source] ?? rates['720P']) + surcharge;
      return Math.ceil(rate * Math.max(4, Number(duration || 5)) - 1e-9);
    }
    const per15 = { '768P': 42, '2K': 58 };
    const rate = per15[String(resolution || '768P').toUpperCase()] || per15['768P'];
    return Math.ceil(rate * Math.max(4, Number(duration || 5)) / 15 - 1e-9);
  }

  function formatCredits(value) {
    if (!Number.isFinite(Number(value))) return '待核价';
    const number = Math.max(0, Number(value || 0));
    return Number.isInteger(number) ? String(number) : String(Math.round(number * 10) / 10);
  }

  function composerSlotIcon(kind) {
    if (kind === 'video') return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m10 9 5 3-5 3Z"></path></svg>';
    if (kind === 'audio') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l10-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="16" cy="16" r="3"></circle></svg>';
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><path d="m21 15-5-5L5 21"></path></svg>';
  }

  function activeComposerFileEntries(mode = state.composerMode) {
    const entries = composerFiles.map((item, index) => ({ item, index }));
    if (mode === 'text') return [];
    if (mode === 'image') return entries.filter(({ item }) => item.kind === 'image').slice(0, 1);
    if (mode === 'frames') return entries.filter(({ item }) => item.kind === 'image').slice(0, 2);
    if (mode === 'multiframe') return entries.filter(({ item }) => item.kind === 'image').slice(0, 10);
    if (mode === 'continue') return entries.filter(({ item }) => item.kind === 'video').slice(0, 1);
    if (mode === 'edit') return entries.filter(({ item }) => item.kind === 'video').slice(0, 1);
    return entries;
  }

  function activeComposerFiles(mode = state.composerMode) {
    return activeComposerFileEntries(mode).map(({ item }) => item);
  }

  function composerMentionContext() {
    if (!composerPrompt) return null;
    const cursor = Number(composerPrompt.selectionStart ?? composerPrompt.value.length);
    const before = composerPrompt.value.slice(0, cursor);
    const match = before.match(/@([^\s@]*)$/u);
    if (!match) return null;
    return {
      start: cursor - match[1].length - 1,
      end: cursor,
      query: String(match[1] || '').toLowerCase(),
    };
  }

  function composerMentionCandidates(query = '') {
    const normalizedQuery = String(query || '').toLowerCase();
    return activeComposerFiles().filter((item) => {
      const alias = normalizeMediaAlias(item.fileAlias);
      const name = composerItemName(item);
      return !normalizedQuery || alias.toLowerCase().includes(normalizedQuery) || name.toLowerCase().includes(normalizedQuery);
    });
  }

  function hideComposerMentionMenu() {
    if (!composerMentionMenu) return;
    composerMentionMenu.hidden = true;
    composerMentionMenu.innerHTML = '';
    composerMentionIndex = 0;
    composer?.classList.remove('mention-open');
    composerPrompt?.setAttribute('aria-expanded', 'false');
  }

  function sizeComposerMentionMenu() {
    if (!composerMentionMenu || !composerPrompt) return;
    const promptTop = composerPrompt.getBoundingClientRect().top;
    const availableAbove = Math.floor(promptTop - 12);
    composerMentionMenu.style.maxHeight = `${Math.max(72, Math.min(250, availableAbove))}px`;
  }

  function revealComposerMentionSelection() {
    if (!composerMentionMenu) return;
    if (composerMentionIndex === 0) {
      composerMentionMenu.scrollTop = 0;
      return;
    }
    const selected = composerMentionMenu.querySelector('[aria-selected="true"]');
    if (!selected) return;
    const selectedTop = selected.offsetTop;
    const selectedBottom = selectedTop + selected.offsetHeight;
    const visibleTop = composerMentionMenu.scrollTop;
    const visibleBottom = visibleTop + composerMentionMenu.clientHeight;
    if (selectedTop < visibleTop) composerMentionMenu.scrollTop = Math.max(0, selectedTop - 6);
    else if (selectedBottom > visibleBottom) composerMentionMenu.scrollTop = selectedBottom - composerMentionMenu.clientHeight + 6;
  }

  function renderComposerMentionMenu() {
    if (!composerMentionMenu || !composerPrompt) return;
    const context = composerMentionContext();
    if (!context) return hideComposerMentionMenu();
    const candidates = composerMentionCandidates(context.query);
    if (!candidates.length) return hideComposerMentionMenu();
    composerMentionIndex = clamp(composerMentionIndex, 0, candidates.length - 1);
    composerMentionMenu.innerHTML = candidates.map((item, index) => {
      const alias = normalizeMediaAlias(item.fileAlias);
      const previewMarkup = composerItemPreviewMarkup(item, selectedPromptNode()) || composerSlotIcon(item.kind);
      const kindLabel = { image: '图片', video: '视频', audio: '音频' }[item.kind] || '素材';
      return `<button type="button" role="option" aria-selected="${index === composerMentionIndex}" data-composer-mention="${safe(alias)}">${previewMarkup}<span><strong>@${safe(alias)}</strong><small>${safe(kindLabel)} · ${safe(composerItemName(item))}</small></span></button>`;
    }).join('');
    composerMentionMenu.hidden = false;
    composer?.classList.add('mention-open');
    sizeComposerMentionMenu();
    revealComposerMentionSelection();
    composerPrompt.setAttribute('aria-expanded', 'true');
    composerPrompt.setAttribute('aria-controls', 'canvasMentionMenu');
    composerPrompt.setAttribute('aria-autocomplete', 'list');
  }

  function insertComposerMention(aliasOrItem) {
    if (!composerPrompt) return;
    const alias = normalizeMediaAlias(typeof aliasOrItem === 'string' ? aliasOrItem : aliasOrItem?.fileAlias);
    if (!alias) return;
    const promptViewport = { top: composerPrompt.scrollTop, left: composerPrompt.scrollLeft };
    const cursor = Number(composerPrompt.selectionStart ?? composerPrompt.value.length);
    const selectionEnd = Number(composerPrompt.selectionEnd ?? cursor);
    const context = composerMentionContext();
    const start = context ? context.start : cursor;
    const end = context ? context.end : selectionEnd;
    const before = composerPrompt.value.slice(0, start);
    const after = composerPrompt.value.slice(end);
    const leadingSpace = before && !/\s$/u.test(before) ? ' ' : '';
    const trailingSpace = after && /^\s/u.test(after) ? '' : ' ';
    const inserted = `${leadingSpace}@${alias}${trailingSpace}`;
    composerPrompt.value = `${before}${inserted}${after}`;
    const nextCursor = before.length + inserted.length;
    composerPrompt.focus({ preventScroll: true });
    composerPrompt.setSelectionRange(nextCursor, nextCursor);
    composerPrompt.dispatchEvent(new Event('input', { bubbles: true }));
    hideComposerMentionMenu();
    restoreComposerPromptViewport(promptViewport);
  }

  function renderComposerAssets() {
    if (!assetStrip) return;
    const activeNode = selectedPromptNode();
    const nodeUploadPending = Boolean(activeNode && composerFileQueues.has(String(activeNode.id || 'active-prompt')));
    const chips = activeComposerFileEntries().map(({ item, index }, visibleIndex) => {
      const name = composerItemName(item);
      const preview = composerItemPreviewUrl(item, selectedPromptNode());
      const alias = normalizeMediaAlias(item.fileAlias) || `文件${visibleIndex + 1}`;
      const uploadPending = Boolean(item.uploadPending || (nodeUploadPending && !item.assetId));
      const uploadFailed = Boolean(!uploadPending && !item.assetId && item.file instanceof File);
      const fileUnavailable = Boolean(!uploadPending && !item.assetId && !(item.file instanceof File) && !item.providerFileId && !item.referenceId);
      const uploadProgress = clamp(Math.round(Number(item.uploadProgress || 0)), 0, 100);
      const saveLabel = uploadPending ? ` · ${uploadProgress ? `${uploadProgress}%` : '准备中'}` : uploadFailed ? ' · 保存失败' : fileUnavailable ? ' · 需重传' : '';
      const progressBar = uploadPending ? `<span class="canvas-asset-upload-progress" style="--upload-progress:${uploadProgress}%" aria-hidden="true"></span>` : '';
      const probeState = item.kind === 'video' ? mediaProbePresentation(item) : null;
      const probeBadge = probeState ? `<span class="canvas-asset-probe ${probeState.className}" title="${safe(probeState.title)}">${safe(probeState.label)}</span>` : '';
      const audioPreview = item.kind === 'audio' && preview && !uploadFailed
        ? `<button class="canvas-asset-audio-preview" type="button" data-preview-composer-audio="${index}" aria-label="试听${safe(name)}" aria-pressed="false">▶</button>`
        : '';
      const retryButton = uploadFailed || fileUnavailable
        ? `<button class="canvas-asset-retry" type="button" data-retry-composer-file="${index}" aria-label="${fileUnavailable ? `重新上传${safe(name)}` : `重试保存${safe(name)}`}">↻</button>`
        : '';
      const title = uploadPending
        ? `素材正在保存；仍可点击插入 @${safe(alias)}`
        : uploadFailed
          ? `保存失败，但本次会话仍可 @${safe(alias)}；点击 ↻ 重试`
          : fileUnavailable
            ? `原文件已不在浏览器内，请重新上传；当前引用名仍保留为 @${safe(alias)}`
            : `点击插入 @${safe(alias)} · ${safe(name)}`;
      const previewMarkup = composerItemPreviewMarkup(item, selectedPromptNode(), `${alias} ${name}`) || composerSlotIcon(item.kind);
      return `<div class="canvas-asset-chip ${item.kind === 'audio' ? 'audio' : ''}${uploadPending ? ' uploading' : ''}${uploadFailed || fileUnavailable ? ' upload-failed' : ''}" role="button" tabindex="0" aria-busy="${uploadPending}" data-insert-composer-mention="${safe(alias)}" title="${title}">${previewMarkup}<b>${safe(alias.replace('文件', ''))}</b>${probeBadge}${audioPreview}${retryButton}${progressBar}<span class="canvas-asset-alias">${safe(alias)}${saveLabel}</span><button class="canvas-asset-remove" type="button" data-remove-composer-file="${index}" aria-label="移除${safe(name)}" ${uploadPending ? 'disabled aria-disabled="true" title="保存完成后可移除"' : ''}>×</button></div>`;
    });
    const slots = [];
    const frameSlot = (role, label) => {
      const preview = framePreview(role);
      return `<button class="canvas-asset-slot labeled${preview ? ' has-preview' : ''}" type="button" data-composer-frame="${role}" aria-label="${label}">${preview ? `<img src="${safe(preview)}" alt="${label}">` : composerSlotIcon('image')}<span>${label}</span></button>`;
    };
    if (state.composerMode === 'image') slots.push(frameSlot('start', '上传首帧'));
    if (state.composerMode === 'frames') {
      slots.push(frameSlot('start', '上传首帧'));
      slots.push(frameSlot('end', '上传尾帧'));
    }
    if (state.composerMode === 'reference') {
      slots.push(`<button class="canvas-asset-slot labeled" type="button" data-composer-slot="image" aria-label="添加参考图片">${composerSlotIcon('image')}<span>参考图片</span></button>`);
      if (!canvasWan30ModelId(composerModel?.value)) slots.push(`<button class="canvas-asset-slot labeled" type="button" data-composer-slot="video" aria-label="添加参考视频">${composerSlotIcon('video')}<span>参考视频</span></button>`);
      slots.push(`<button class="canvas-asset-slot labeled" type="button" data-composer-slot="audio" aria-label="添加参考音频">${composerSlotIcon('audio')}<span>参考音频</span></button>`);
    }
    if (state.composerMode === 'multiframe') {
      slots.push(`<button class="canvas-asset-slot labeled" type="button" data-composer-slot="image" aria-label="添加智能多帧图片">${composerSlotIcon('image')}<span>添加帧（3–10）</span></button>`);
    }
    if (['continue', 'edit'].includes(state.composerMode)) {
      const label = state.composerMode === 'continue' ? '待续写视频' : '源视频';
      if (!canvasWan30ModelId(composerModel?.value)) slots.push(`<button class="canvas-asset-slot labeled" type="button" data-composer-slot="video" aria-label="上传${label}">${composerSlotIcon('video')}<span>${label}</span></button>`);
    }
    assetStrip.innerHTML = [...chips, ...slots].join('');
  }

  function recoverComposerImagePreview(event) {
    const image = event.target?.closest?.('img[data-composer-image-preview]');
    if (!image || !assetStrip?.contains(image)) return;
    const fallback = String(image.dataset.previewFallback || '');
    if (fallback && image.dataset.previewFallbackUsed !== 'true') {
      image.dataset.previewFallbackUsed = 'true';
      image.src = fallback;
      return;
    }
    // A transient image GET failure must not leave a cold-cache device blank.
    // Retry only the preview resource once; generation always keeps item.url.
    if (image.dataset.previewRetryUsed !== 'true') {
      image.dataset.previewRetryUsed = 'true';
      const retrySource = image.getAttribute('src') || '';
      setTimeout(() => {
        if (!image.isConnected || !assetStrip?.contains(image) || image.getAttribute('src') !== retrySource) return;
        try {
          const url = new URL(retrySource, location.href);
          if (url.origin === location.origin && url.pathname.startsWith('/data/')) {
            url.searchParams.set('_preview_retry', String(Date.now()));
            image.src = url.pathname + url.search + url.hash;
            return;
          }
        } catch (_) {}
        image.src = retrySource;
      }, 600);
      return;
    }
    // Never expose a broken-image icon plus a long filename. The reference
    // itself remains bound and retryable; only the unavailable visual preview
    // is replaced by a compact, stable placeholder.
    image.alt = '';
    image.hidden = true;
    image.closest('.canvas-asset-chip')?.classList.add('preview-unavailable');
  }

  function setComposerMode(mode, { chooseFile = false, fromNode = false } = {}) {
    if (!composerModes[mode]) mode = 'reference';
    if (!fromNode && canvasWan30ModelId(composerModel?.value) && mode !== 'reference') { showToast('Wan 3.0 请使用全能参考模式，不支持首尾帧或视频编辑'); return false; }
    const availability = modeAvailability(mode);
    state.composerMode = mode;
    const selected = selectedPromptNode();
    if (selected && !fromNode) {
      selected.settings = normalizePromptSettings(selected.settings, selected.prompt, selected.mediaRefs);
      selected.settings.mode = mode;
    }
    syncComposerFramesForMode(mode);
    for (const button of studio.querySelectorAll('[data-composer-mode]')) button.setAttribute('aria-selected', String(button.dataset.composerMode === mode));
    revealComposerModeTab(mode);
    const textOnly = mode === 'text';
    composerAssets.classList.toggle('text-mode', textOnly);
    const guides = {
      reference: '可继续上传图片、视频与音频参考；素材会标为文件1、文件2，单次 H3 生成的参考图片与参考音色合计最多 9 个。H3 可生成原生音轨，结果由模型、提示词与参考音频共同决定。',
      image: '上传一张图片作为首帧，再描述希望发生的动作与运镜。',
      frames: '依次上传起始帧与结束帧，模型会生成两帧之间的运动过程。',
      multiframe: '上传 3–10 张按时间排序的关键帧；需要支持 multi_reference 的模型或本地工作流。',
      continue: '本地上传视频只能交给 ComfyUI；Wan 云端续写或编辑需从已完成的公网云视频卡片进入。',
      edit: 'Wan 2.7 云端编辑需从已完成的云视频卡片进入；127.0.0.1、本地文件和局域网媒体只能交给 ComfyUI。',
      text: '只使用文字生成视频，不会读取参考素材。',
    };
    if (canvasWan30ModelId(fromNode ? selected?.settings?.modelId : composerModel?.value)) guides.reference = 'Wan 3.0 支持 1–10 张参考图片及最多 5 条参考音频，不支持参考视频；输出 5–30 秒。';
    const managedModel = canvasConfiguredModel(fromNode ? selected?.settings?.modelId : composerModel?.value);
    if (managedModel) {
      const c = managedModel.constraints || {};
      const unknown = (value) => value === undefined || value === null;
      if (managedModel.capability_status === 'unconfirmed') {
        guides.reference = '该模型能力未登记，暂不能提交生成；请联系管理员在管理后台补全能力表。';
      } else {
        const parts = [];
        if (!unknown(c.max_reference_images)) parts.push(Number(c.max_reference_images) + ' 张参考图');
        if (!unknown(c.max_reference_audios)) parts.push(Number(c.max_reference_audios) + ' 条参考音频');
        if (!unknown(c.max_reference_videos)) parts.push(Number(c.max_reference_videos) + ' 条参考视频');
        guides.reference = (parts.length ? '当前模型最多使用 ' + parts.join('、') : '当前模型未声明参考素材上限')
          + '；时长与画幅按此通道的可选档位提交。';
      }
    }
    const queueNotice = '任务数量不限，超出并发自动排队。';
    composerGuide.textContent = reviewedReferenceLimitMessage(selected) || `${availability.available ? guides[mode] : `${guides[mode]} 当前尚未连接可执行此模式的模型，仍可先配置素材与参数。`} ${queueNotice}`;
    const legacyMode = document.querySelector('#generationMode');
    if (legacyMode) {
      legacyMode.dataset.canvasMode = mode;
      legacyMode.value = composerModes[mode].operation === 'video_to_video' ? 'video_to_video' : 'auto';
      legacyMode.dispatchEvent(new Event('change', { bubbles: true }));
    }
    renderComposerAssets();
    applyComposerModelSchema();
    updateComposerCost();
    persist();
    if (chooseFile && composerModes[mode].input !== 'text') chooseComposerFile(composerModes[mode].input);
    if (!availability.available) showToast(availability.reason);
    return true;
  }

  function revealComposerModeTab(mode) {
    const tabs = composer?.querySelector('.canvas-composer-tabs');
    if (!tabs) return;
    const active = [...tabs.querySelectorAll('[data-composer-mode]')]
      .find((button) => button.dataset.composerMode === mode);
    if (!active) return;
    requestAnimationFrame(() => {
      const maxLeft = Math.max(0, tabs.scrollWidth - tabs.clientWidth);
      if (maxLeft < 1) return;
      const centered = active.offsetLeft - (tabs.clientWidth - active.offsetWidth) / 2;
      const left = Math.min(maxLeft, Math.max(0, centered));
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      tabs.scrollTo({ left, behavior: reducedMotion ? 'auto' : 'smooth' });
    });
  }

  function setControlValue(target, value) {
    if (!target || value === undefined || value === null) return false;
    const next = String(value);
    if (target.options && ![...target.options].some((option) => option.value === next)) return false;
    target.value = next;
    return true;
  }

  function hydrateComposerFromNode(node, { restoreMedia = false } = {}) {
    if (!node || node.type !== 'prompt') return;
    node.settings = normalizePromptSettings(node.settings, node.prompt, node.mediaRefs);
    if (restoreMedia) restoreComposerFilesFromNode(node);
    setComposerMode(node.settings.mode || 'reference', { fromNode: true });
    restoreComposerModel(node.settings.modelId);
    // Refresh shared batch options before restoring the node's saved values.
    if (typeof applyVideoModelOptions === 'function') applyVideoModelOptions();
    setControlValue(composerResolution, node.settings.resolution);
    setControlValue(document.querySelector('#resolution'), node.settings.resolution);
    applyComposerModelSchema();
    const controls = [
      [composerSkill, document.querySelector('#skillSelect'), node.settings.skillId],
      [composerRatio, document.querySelector('#ratio'), node.settings.ratio],
      [composerDuration, document.querySelector('#duration'), node.settings.duration],
      [composerResolution, document.querySelector('#resolution'), node.settings.resolution],
    ];
    for (const [target, source, value] of controls) {
      setControlValue(target, value);
      setControlValue(source, value);
    }
    if (composerSound) composerSound.checked = Boolean(node.settings.sound);
    if (composerAmbienceAudio) composerAmbienceAudio.checked = Boolean(node.settings.ambienceAudio);
    if (composerKeepOriginalSound) composerKeepOriginalSound.checked = Boolean(node.settings.keepOriginalSound);
    updateComposerCost();
    if (typeof setBusy === 'function') setBusy(false);
  }

  function restoreComposerModel(modelId) {
    const id = canvasSeedanceModelId(modelId) || canvasPublicModelId(modelId || H3_VIDEO_MODEL_ID);
    for (const select of [composerModel, document.querySelector('#videoModel')]) {
      if (!select) continue;
      if (![...select.options].some(option => option.value === id)) {
        const label = id === SEEDANCE20_MINI_VIDEO_MODEL_ID ? 'Seedance2.0 Mini' : id === SEEDANCE20_VIDEO_MODEL_ID ? 'Seedance 2.0' : id === SEEDANCE_VIDEO_MODEL_ID ? 'Seedance 2.5' : canvasH3ModelId(id) ? 'MiniMax H3' : canvasWan30ModelId(id) ? 'Wan 3.0' : id === 'fanke:seedance2.0fast' ? 'seedance2.0fast' : id;
        select.insertAdjacentHTML('beforeend', `<option value="${safe(id)}" disabled>${safe(label)} · 暂不可用</option>`);
      }
      // 历史卡片可能保存了已经下线的通道 ID。保留占位让用户看到原选择，但绝不能让
      // 禁用项成为默认值，否则整个生成面板会卡在“所选视频模型当前不可用”。
      const usable = [...select.options].find(option => option.value === id && !option.disabled)
        || [...select.options].find(option => option.value && !option.disabled);
      if (usable) select.value = usable.value;
    }
  }

  function chooseComposerFile(kind = '') {
    if (!composerFile) return;
    if (canvasWan30ModelId(composerModel?.value) && kind === 'video') return showToast('Wan 3.0 不支持参考视频');
    composerFile.dataset.requestedKind = kind;
    composerFile.multiple = state.composerMode === 'reference' || (kind === 'image' && ['frames', 'multiframe'].includes(state.composerMode));
    composerFile.accept = kind === 'image' ? 'image/*' : kind === 'video' ? 'video/mp4,video/webm,video/quicktime,.mov,.mkv' : kind === 'audio' ? 'audio/*' : canvasWan30ModelId(composerModel?.value) ? 'image/*,audio/*' : 'image/*,video/mp4,video/webm,video/quicktime,audio/*';
    composerFile.click();
  }

  function assignFile(target, file) {
    if (!target || !file) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    target.files = transfer.files;
    target.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function composerMediaDuration(file, kind = '') {
    if (!file || !['video', 'audio'].includes(kind)) return Promise.resolve(0);
    return new Promise((resolve, reject) => {
      const media = document.createElement(kind === 'audio' ? 'audio' : 'video');
      const url = URL.createObjectURL(file);
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        media.onloadedmetadata = null;
        media.onerror = null;
        media.removeAttribute('src');
        callback(value);
      };
      const timer = setTimeout(() => finish(reject, new Error(`无法读取“${file.name}”的媒体时长`)), 10000);
      media.preload = 'metadata';
      media.onloadedmetadata = () => {
        const duration = Number(media.duration || 0);
        if (!Number.isFinite(duration) || duration <= 0) finish(reject, new Error(`无法读取“${file.name}”的媒体时长`));
        else finish(resolve, duration);
      };
      media.onerror = () => finish(reject, new Error(`无法读取“${file.name}”，请换用 MP4、MOV、WEBM、MP3 或 WAV`));
      media.src = url;
    });
  }

  function sortComposerFilesNaturally(files) {
    const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
    return [...(files || [])]
      .map((file, index) => ({ file, index }))
      .sort((first, second) => collator.compare(String(first.file?.name || ''), String(second.file?.name || '')) || first.index - second.index)
      .map(({ file }) => file);
  }

  function enqueueComposerFileBatch(queueMap, nodeKey, task) {
    const previous = queueMap.get(nodeKey) || Promise.resolve();
    const queued = previous.catch(() => undefined).then(task);
    queueMap.set(nodeKey, queued);
    return queued.then(
      (value) => {
        if (queueMap.get(nodeKey) === queued) queueMap.delete(nodeKey);
        return value;
      },
      (error) => {
        if (queueMap.get(nodeKey) === queued) queueMap.delete(nodeKey);
        throw error;
      },
    );
  }

  async function acceptComposerFiles(files, { targetNode = selectedPromptNode(), source = {} } = {}) {
    const incoming = sortComposerFilesNaturally(files);
    if (!incoming.length || !targetNode || targetNode.type !== 'prompt') return;
    const nodeQueueKey = String(targetNode.id || 'active-prompt');
    const batch = enqueueComposerFileBatch(
      composerFileQueues,
      nodeQueueKey,
      () => acceptComposerFilesBatch(incoming, { targetNode, source }),
    );
    syncGenerateState();
    try {
      return await batch;
    } finally {
      syncGenerateState();
      if (selectedPromptNode()?.id === targetNode.id) renderComposerAssets();
    }
  }

  async function acceptComposerFilesBatch(incoming, { targetNode, source }) {
    targetNode.settings = normalizePromptSettings(targetNode.settings, targetNode.prompt, targetNode.mediaRefs);
    let targetMode = targetNode.settings.mode;
    const reservedRefs = [
      ...serializePromptMediaRefs(targetNode),
      ...pendingPromptMediaRefs(targetNode),
    ];
    const stagedItems = [];
    for (const file of incoming) {
      const kind = file.type.startsWith('image/') || /\.(?:jpe?g|png|webp|heic|heif)$/i.test(file.name) ? 'image'
        : file.type.startsWith('video/') || /\.(?:mp4|mov|webm|mkv)$/i.test(file.name) ? 'video'
          : file.type.startsWith('audio/') || /\.(?:mp3|wav|m4a|aac|flac|ogg)$/i.test(file.name) ? 'audio' : '';
      if (!kind) continue;
      const wanIssue = canvasWan30IncomingIssue(targetNode, kind, reservedRefs);
      if (wanIssue) { showToast(wanIssue); continue; }
      if (kind === 'audio' && targetMode !== 'reference') {
        showToast('音频参考只用于全能参考模式');
        continue;
      }
      if (kind === 'image' && ['continue', 'edit'].includes(targetMode)) {
        showToast('当前任务卡的视频续写/编辑只接收源视频；参考图片请在全能参考或首尾帧模式使用');
        continue;
      }
      if (kind === 'video' && !['reference', 'continue', 'edit'].includes(targetMode)) {
        showToast('已切换到视频编辑模式；本地上传不会提交给 Wan 云端，只能使用 ComfyUI');
        targetMode = 'edit';
        targetNode.settings.mode = targetMode;
        if (selectedPromptNode()?.id === targetNode.id) setComposerMode(targetMode);
        else persist(true);
      }
      // The task can keep more reference images than H3 accepts in one request.
      // Submission ranks the current shot's confirmed relations and sends the
      // best nine without deleting or hiding the rest of the task assets.
      const imageLimit = targetMode === 'multiframe' ? 10 : targetMode === 'reference' ? Number.POSITIVE_INFINITY : targetMode === 'image' ? 1 : 2;
      if (kind === 'image' && Number.isFinite(imageLimit) && reservedRefs.filter((item) => item.kind === 'image').length >= imageLimit) {
        showToast(`当前模式最多使用 ${imageLimit} 张图片`);
        continue;
      }
      const seedance25Reference = targetMode === 'reference' && canvasSeedanceModelId(targetNode.settings.modelId) === SEEDANCE_VIDEO_MODEL_ID;
      const seedance20Reference = targetMode === 'reference' && [SEEDANCE20_MINI_VIDEO_MODEL_ID, SEEDANCE20_VIDEO_MODEL_ID].includes(canvasSeedanceModelId(targetNode.settings.modelId));
      const configuredConstraints = canvasConfiguredModel(targetNode.settings.modelId)?.constraints;
      if (kind === 'video' && targetMode === 'reference' && canvasSeedanceModelId(targetNode.settings.modelId) === SEEDANCE20_VIDEO_MODEL_ID && file.size > 50 * 1024 * 1024) {
        showToast('Seedance2.0 标准版单条参考视频不能超过 50MB');
        continue;
      }
      const videoLimit = configuredConstraints ? Number(configuredConstraints.max_reference_videos || 0) : seedance25Reference ? 1 : targetMode === 'reference' ? 3 : 1;
      if (kind === 'video' && reservedRefs.filter((item) => item.kind === 'video').length >= videoLimit) {
        showToast(`当前模式最多使用 ${videoLimit} 个视频`);
        continue;
      }
      let duration = 0;
      if (kind === 'video' || kind === 'audio') {
        try {
          duration = await composerMediaDuration(file, kind);
        } catch (error) {
          showToast(error.message || '无法读取媒体时长');
          continue;
        }
        const existingDuration = reservedRefs.filter((item) => item.kind === kind).reduce((total, item) => total + Number(item.duration || 0), 0);
        const videoMaxSeconds = configuredConstraints ? Number(configuredConstraints.max_reference_video_seconds || Infinity) : seedance25Reference ? 30 : seedance20Reference ? 15 : 15.5;
        const totalMaxSeconds = configuredConstraints ? Number(configuredConstraints[kind === 'audio' ? 'max_reference_audio_total_seconds' : 'max_reference_video_total_seconds'] || Infinity) : canvasWan30ModelId(targetNode.settings.modelId) && kind === 'audio' ? Infinity : kind === 'video' && seedance25Reference ? 30 : 15;
        if (kind === 'video' && seedance25Reference && duration < 2) {
          showToast(`Seedance 2.5 参考视频“${file.name}”至少需要 2 秒`);
          continue;
        }
        if (kind === 'video' && duration > videoMaxSeconds) {
          showToast(`参考视频“${file.name}”不能超过 ${videoMaxSeconds} 秒`);
          continue;
        }
        if (existingDuration + duration > totalMaxSeconds + (kind === 'video' && seedance20Reference ? 0 : 0.001)) {
          showToast(`${kind === 'video' ? '参考视频' : '参考音频'}合计不能超过 ${totalMaxSeconds} 秒`);
          continue;
        }
      }
      const imageIndex = reservedRefs.filter((entry) => entry.kind === 'image').length;
      const role = kind === 'image' && targetMode === 'image'
        ? 'start'
        : kind === 'image' && targetMode === 'frames' ? (imageIndex === 0 ? 'start' : 'end') : '';
      const itemDescriptor = mediaRefDescriptor({
        ...source,
        kind,
        name: source.name || file.name,
        role: source.role || role,
        duration,
      });
      if (itemDescriptor && !itemDescriptor.fileAlias) itemDescriptor.fileAlias = nextMediaAlias(reservedRefs, targetNode.prompt);
      const targetIsActive = selectedPromptNode()?.id === targetNode.id;
      const item = targetIsActive
        ? addComposerDescriptor(itemDescriptor, { file })
        : (itemDescriptor ? { ...itemDescriptor, file, objectUrl: '' } : null);
      if (!item) continue;
      item.uploadPending = true;
      item.uploadError = '';
      // Keep unresolved File objects in browser-session state. This preserves
      // the chip and its @文件N alias across task switches without persisting
      // a non-recoverable blob descriptor into the remote workbench payload.
      rememberPendingComposerFile(targetNode, item);
      const reserved = mediaRefDescriptor(item);
      if (reserved) reservedRefs.push(reserved);
      if (targetIsActive && kind === 'image' && ['image', 'frames'].includes(targetMode)) {
        if (imageIndex < 2) applyMediaRefToFrame(imageIndex === 0 ? 'start' : 'end', item);
      } else if (targetIsActive && kind === 'video' && ['continue', 'edit'].includes(targetMode)) {
        assignFile(document.querySelector('#sourceVideo'), file);
      }
      stagedItems.push({ item, kind });
    }
    composerFile.value = '';
    if (selectedPromptNode()?.id === targetNode.id && stagedItems.length) {
      renderComposerAssets();
      updateComposerCost();
    }
    if (!canvasConfiguredModel(targetNode.settings.modelId) && !canvasWan30ModelId(targetNode.settings.modelId) && targetMode === 'reference' && reservedRefs.filter((item) => item.kind === 'image').length > 9) {
      showToast('参考素材已全部保留；生成时会按当前镜头的人物、场景、道具关系自动提交最相关的 9 张');
    }

    const uploadResults = [];
    for (const { item } of stagedItems) {
      try {
        uploadResults.push({ status: 'fulfilled', value: await ensureLocalMediaAsset(item) });
      } catch (reason) {
        uploadResults.push({ status: 'rejected', reason });
      }
    }
    uploadResults.forEach((result, index) => {
      const { item, kind } = stagedItems[index];
      item.uploadPending = false;
      if (result.status === 'rejected') {
        item.uploadError = String(result.reason?.message || '未知错误');
        rememberPendingComposerFile(targetNode, item);
        showToast(`${kind === 'image' ? '图片' : kind === 'video' ? '视频' : '音频'}保存失败，素材与 @引用仍保留；可点击缩略图上的 ↻ 重试：${item.uploadError}`);
        return;
      }
      item.uploadError = '';
      bindComposerItemToPrompt(item, targetNode);
      forgetPendingComposerFile(targetNode, item);
    });

    const activeNode = selectedPromptNode();
    if (activeNode?.id === targetNode.id) {
      restoreComposerFilesFromNode(targetNode);
    } else if (activeNode) {
      restoreComposerFilesFromNode(activeNode);
    }
    syncComposerFramesForMode(state.composerMode);
    renderComposerAssets();
    renderNodes();
    updateComposerCost();
  }

  function normalizeCanvasAsset(asset = {}) {
    const mimeType = String(asset.mime_type || asset.mimeType || '');
    const mediaType = String(asset.media_type || asset.mediaType || mimeType.split('/')[0] || '');
    return {
      id: String(asset.id || asset.asset_id || asset.reference_id || ''),
      assetId: String(asset.assetId || asset.asset_id || (['asset', 'account-library'].includes(asset.kind) ? asset.id : '') || ''),
      referenceId: String(asset.referenceId || asset.reference_id || (asset.kind === 'reference' ? asset.id : '') || ''),
      name: normalizeTaskName(asset.name || asset.title, '未命名素材'),
      url: String(asset.url || asset.result_url || ''),
      thumbnailUrl: String(asset.thumbnailUrl || asset.thumbnail_url || asset.thumb_url || asset.preview_url || ''),
      mimeType,
      mediaType,
      summary: String(asset.summary || asset.description || asset.text || asset.content || '').slice(0, 5000),
      provider: String(asset.provider || ''),
      providerFileId: String(asset.provider_file_id || asset.providerFileId || ''),
      localJobId: String(asset.local_job_id || asset.localJobId || asset.source_job_id || asset.sourceJobId || ''),
      nodeType: String(asset.nodeType || asset.node_type || ''),
      origin: String(asset.origin || asset.source || 'asset-library'),
      file: asset.file instanceof File ? asset.file : null,
      mediaProbe: mediaProbeFrom(asset),
    };
  }

  function canvasAssetFromElement(element) {
    const host = element?.closest?.('[data-canvas-asset-id]') || element;
    const data = host?.dataset || {};
    const probeAvailable = Boolean(data.canvasAssetProbeStatus || data.canvasAssetHasAudioTrack || data.canvasAssetAudioCodec || data.canvasAssetDurationMs);
    return normalizeCanvasAsset({
      id: data.canvasAssetId,
      asset_id: ['asset', 'account-library'].includes(data.canvasAssetKind) ? data.canvasAssetId : '',
      reference_id: data.canvasReferenceId || (!data.canvasAssetKind || data.canvasAssetKind === 'reference' ? data.canvasAssetId : ''),
      name: data.canvasAssetName,
      url: data.canvasAssetUrl,
      thumbnail_url: data.canvasAssetThumbnailUrl,
      mime_type: data.canvasAssetMimeType,
      media_type: data.canvasAssetMediaType,
      summary: data.canvasAssetSummary,
      provider: data.canvasAssetProvider,
      provider_file_id: data.canvasAssetProviderFileId,
      kind: data.canvasAssetKind || 'reference',
      media_probe: probeAvailable ? {
        status: data.canvasAssetProbeStatus,
        has_audio_track: data.canvasAssetHasAudioTrack,
        audio_codec: data.canvasAssetAudioCodec,
        sample_rate_hz: data.canvasAssetSampleRateHz,
        channels: data.canvasAssetChannels,
        duration_ms: data.canvasAssetDurationMs,
      } : null,
    });
  }

  async function fetchAccountCanvasAssets() {
    const projectQuery = `project_id=${encodeURIComponent(projectKey)}&limit=200`;
    const [assetResult, referenceResult] = await Promise.allSettled([
      getJSON(`/api/assets?${projectQuery}`),
      getJSON(`/api/references?${projectQuery}`),
    ]);
    const assetPayload = assetResult.status === 'fulfilled' ? assetResult.value : [];
    const referencePayload = referenceResult.status === 'fulfilled' ? referenceResult.value : {};
    const assets = Array.isArray(assetPayload)
      ? assetPayload
      : Array.isArray(assetPayload?.assets)
        ? assetPayload.assets
        : Array.isArray(assetPayload?.items) ? assetPayload.items : [];
    const referenceItems = Array.isArray(referencePayload)
      ? referencePayload
      : Array.isArray(referencePayload?.references)
        ? referencePayload.references
        : Array.isArray(referencePayload?.items) ? referencePayload.items : [];
    return [
      ...assets.map((item) => normalizeCanvasAsset({ ...item, kind: 'asset', asset_id: item.id })),
      ...referenceItems.map((item) => normalizeCanvasAsset({ ...item, kind: 'reference', reference_id: item.id })),
    ];
  }

  async function resolveCanvasAsset(asset) {
    const normalized = normalizeCanvasAsset(asset);
    if (normalized.url || normalized.file) return normalized;
    const all = await fetchAccountCanvasAssets();
    const found = all.find((item) => (normalized.referenceId && item.referenceId === normalized.referenceId)
      || (normalized.assetId && item.assetId === normalized.assetId)
      || (normalized.id && [item.id, item.referenceId, item.assetId].includes(normalized.id)));
    if (!found) throw new Error('素材不存在或不属于当前账号');
    return { ...found, ...Object.fromEntries(Object.entries(normalized).filter(([, value]) => value !== '')) };
  }

  function assetFilename(asset, kind, blob) {
    const extension = String(asset.name || '').match(/\.([a-z0-9]{2,8})$/i)?.[1]
      || String(blob?.type || asset.mimeType || '').split('/')[1]?.replace('jpeg', 'jpg')
      || ({ image: 'png', video: 'mp4', audio: 'mp3' }[kind] || 'bin');
    const stem = normalizeTaskName(asset.name || `${kind}-reference`, `${kind}-reference`).replace(/[\\/:*?"<>|]/g, '-').replace(/\.[a-z0-9]{2,8}$/i, '');
    return `${stem}.${extension}`;
  }

  async function canvasAssetFile(asset, kind) {
    if (asset.file instanceof File) return asset.file;
    if (!asset.url) throw new Error('素材没有可读取的账号私有地址');
    const target = new URL(asset.url, location.href);
    const response = await fetch(target.href, { credentials: target.origin === location.origin ? 'same-origin' : 'omit' });
    if (!response.ok) throw new Error(`读取素材失败（${response.status}）`);
    const blob = await response.blob();
    return new File([blob], assetFilename(asset, kind, blob), { type: blob.type || asset.mimeType || `${kind}/*` });
  }

  function referenceByCanvasNode(node) {
    const referenceId = String(node?.referenceId || '');
    if (!referenceId) return null;
    try { return references.find((item) => String(item.id) === referenceId) || null; } catch (_) { return null; }
  }

  function publicLibraryReferenceTarget(asset, targetPromptId) {
    const target = state.nodes.find((item) => item.id === targetPromptId && item.type === 'prompt');
    if (!target) throw new Error('目标镜头未选中或已被删除，请重新选择镜头');
    if (canvasWan30ModelId(target.settings?.modelId)) throw new Error('Wan 3.0 不支持参考视频');
    if (nodeMediaKind(asset) !== 'video') throw new Error('公共素材不是可用的参考视频');
    const probe = mediaProbeFrom(asset);
    const duration = Number(asset.duration || probe?.durationMs / 1000 || 0);
    if (!(duration > 0)) throw new Error('无法确认参考视频时长，请重新选择素材');
    const seedance25 = canvasSeedanceModelId(target.settings?.modelId) === SEEDANCE_VIDEO_MODEL_ID;
    const seedance20 = [SEEDANCE20_MINI_VIDEO_MODEL_ID, SEEDANCE20_VIDEO_MODEL_ID].includes(canvasSeedanceModelId(target.settings?.modelId));
    const seedanceLabel = canvasSeedanceModelId(target.settings?.modelId) === SEEDANCE20_VIDEO_MODEL_ID ? 'Seedance2.0 标准版' : 'Seedance2.0 Mini';
    if (canvasSeedanceModelId(target.settings?.modelId) === SEEDANCE20_VIDEO_MODEL_ID && Number(asset.size || asset.size_bytes || 0) > 50 * 1024 * 1024) throw new Error('Seedance2.0 标准版单条参考视频不能超过 50MB');
    const videos = normalizeMediaRefs(target.mediaRefs).filter((item) => item.kind === 'video'
      && !(asset.assetId && item.assetId === asset.assetId));
    const limit = seedance25 ? 1 : 3, seconds = seedance25 ? 30 : 15;
    if (videos.length >= limit) throw new Error(`此镜头最多使用 ${limit} 条参考视频，请先移除该镜头原有视频参考`);
    if (seedance25 && duration < 2) throw new Error('Seedance 2.5 参考视频至少需要 2 秒');
    const existingDuration = videos.reduce((total, item) => total + Number(item.duration || item.mediaProbe?.durationMs / 1000 || 0), 0);
    if (seedance20 && duration > 15) throw new Error(seedanceLabel + ' 单条参考视频不能超过 15 秒');
    if (existingDuration + duration > seconds + (seedance20 ? 0 : 0.001)) throw new Error(`此镜头参考视频合计不能超过 ${seconds} 秒`);
    return { target, duration };
  }

  function mapPublicLibraryNodeToPrompt(node, targetPromptId) {
    const { target, duration } = publicLibraryReferenceTarget(node, targetPromptId);
    const bound = upsertPromptMediaRef(target, {
      kind: 'video', name: node.title || node.name, url: node.url,
      assetId: node.assetId, referenceId: node.referenceId,
      provider: node.provider, providerFileId: node.providerFileId,
      sourceNodeId: node.id, mediaProbe: node.mediaProbe, duration,
    });
    if (!bound) throw new Error('素材未能加入目标镜头的生成参考');
    target.settings = { ...target.settings, mode: 'reference' };
    // A pending library request can finish after the user selects another shot.
    // Only the captured target changes; never touch the other shot's composer.
    if (state.selectedId === target.id && activePromptId === target.id) {
      hydrateComposerFromNode(target, { restoreMedia: true });
      renderComposerAssets();
    }
    renderNodes();
    persist(true);
    return true;
  }

  async function mapCanvasNodeToComposer(node, { silent = false, targetPromptId = '', publicReference = false } = {}) {
    if (!node) return false;
    if (publicReference) return mapPublicLibraryNodeToPrompt(node, targetPromptId);
    const targetNode = selectedPromptNode();
    const kind = nodeMediaKind(node);
    if (!['image', 'video', 'audio'].includes(kind)) {
      if (!silent) showToast('这个节点不是可用的图片、视频或音频参考');
      return false;
    }
    const wanIssue = canvasWan30IncomingIssue(targetNode, kind);
    if (wanIssue) { if (!silent) showToast(wanIssue); return false; }
    const reference = kind === 'image' ? referenceByCanvasNode(node) : null;
    if (kind === 'audio' && state.composerMode !== 'reference') setComposerMode('reference');
    else if (kind === 'video' && !['reference', 'edit', 'continue'].includes(state.composerMode)) setComposerMode('reference');
    else if (kind === 'image' && state.composerMode === 'text') setComposerMode('reference');
    const currentImages = composerFiles.filter((item) => item.kind === 'image');
    const role = kind === 'image' && state.composerMode === 'image'
      ? 'start'
      : kind === 'image' && state.composerMode === 'frames' ? (currentImages.some((item) => item.role === 'start') ? 'end' : 'start') : '';
    const descriptor = normalizeMediaRef({
      ...(reference || {}),
      kind,
      name: node.title || reference?.name,
      url: node.url || reference?.url,
      referenceId: node.referenceId || reference?.id,
      assetId: node.assetId || reference?.asset_id,
      provider: node.provider || reference?.provider,
      providerFileId: node.providerFileId || reference?.provider_file_id,
      sourceNodeId: node.id,
      role,
      mediaProbe: node.mediaProbe || reference?.media_probe,
    });
    if (String(descriptor?.provider || '').toLowerCase() === 'metaso' && descriptor.providerFileId) {
      const item = addComposerDescriptor(descriptor);
      bindComposerItemToPrompt(item, targetNode);
      syncComposerFramesForMode(state.composerMode);
      renderComposerAssets();
      renderNodes();
      if (!silent) showToast(`已把“${node.title || descriptor.name}”加入当前任务参考槽`);
      return true;
    }
    // Assets already persisted by this account must be referenced directly.
    // Downloading and uploading the same file again was both slow and fragile,
    // and made an account-library image look as if it could not be used.
    if (descriptor?.url && (descriptor.assetId || descriptor.referenceId)) {
      const item = addComposerDescriptor(descriptor);
      bindComposerItemToPrompt(item, targetNode);
      syncComposerFramesForMode(state.composerMode);
      renderComposerAssets();
      renderNodes();
      if (!silent) showToast(`已把“${node.title || descriptor.name}”直接加入当前任务参考槽`);
      return true;
    }
    try {
      const file = await canvasAssetFile(node, kind);
      await acceptComposerFiles([file], { targetNode, source: descriptor || {} });
      const added = [...composerFiles].reverse().find((item) => item.file === file);
      if (added) {
        added.assetId = String(node.assetId || added.assetId || '');
        added.referenceId = String(node.referenceId || added.referenceId || '');
        added.sourceNodeId = String(node.id || '');
        bindComposerItemToPrompt(added, targetNode);
      }
      if (!silent) showToast(`已把“${node.title || file.name}”加入当前任务参考槽`);
      return true;
    } catch (error) {
      if (!silent) showToast(error.message || '素材加入参考槽失败');
      return false;
    }
  }

  async function addCanvasAssetNode(asset, options = {}) {
    const resolved = await resolveCanvasAsset(asset);
    if (options.publicReference) publicLibraryReferenceTarget(resolved, options.targetPromptId);
    const type = canvasNodeTypeForAsset(resolved);
    const dimensions = canvasNodeDimensions(type);
    const duplicate = state.nodes.find((item) => item.type !== 'prompt' && (
      (resolved.referenceId && item.referenceId === resolved.referenceId)
      || (resolved.assetId && item.assetId === resolved.assetId)
      || (resolved.url && item.url === resolved.url && item.type === type)
    ));
    if (duplicate && options.allowDuplicate !== true) {
      if (options.mapToComposer !== false) await mapCanvasNodeToComposer(duplicate, options);
      if (options.focus !== false) {
        if (options.mapToComposer === false) selectNode(duplicate.id);
        focusNode(duplicate.id);
      }
      return duplicate;
    }
    remember();
    const position = findNonOverlappingPosition(dimensions.width, dimensions.height, occupiedCanvasRectangles(), options.preferred || contextWorldPoint || { x: 560, y: 180 });
    const node = normalizePersistedCanvasNode({
      id: uid(type), type, x: position.x, y: position.y,
      title: resolved.name, url: resolved.url, summary: resolved.summary,
      mimeType: resolved.mimeType, mediaType: resolved.mediaType,
      assetId: resolved.assetId, referenceId: resolved.referenceId,
      provider: resolved.provider, providerFileId: resolved.providerFileId,
      localJobId: resolved.localJobId,
      mediaProbe: resolved.mediaProbe,
      origin: resolved.origin,
      mediaKind: canvasNodeTypeForAsset({ ...resolved, nodeType: '' }),
    });
    state.nodes.push(node);
    renderNodes();
    persist(true);
    if (options.mapToComposer !== false) await mapCanvasNodeToComposer(node, options);
    if (options.focus !== false) {
      if (options.mapToComposer === false) selectNode(node.id);
      focusNode(node.id);
    }
    return node;
  }

  function addCanvasTextNode(text, options = {}) {
    remember();
    const dimensions = canvasNodeDimensions('text');
    const position = findNonOverlappingPosition(dimensions.width, dimensions.height, occupiedCanvasRectangles(), options.preferred || contextWorldPoint || { x: 560, y: 180 });
    const node = normalizePersistedCanvasNode({ id: uid('text'), type: 'text', x: position.x, y: position.y, title: options.title || '文本', summary: String(text || '') });
    state.nodes.push(node);
    renderNodes();
    persist(true);
    if (options.focus !== false) { selectNode(node.id); focusNode(node.id); }
    return node;
  }

  function addCanvasDocumentNode(documentAsset, options = {}) {
    return addCanvasAssetNode({ ...documentAsset, nodeType: 'document' }, { ...options, mapToComposer: false });
  }

  async function pinOutputAsCanvasNode(job, options = {}) {
    if (!job?.url) throw new Error('输出尚未生成完成');
    const mediaKind = job.mediaKind || nodeMediaKind({ url: job.url }) || 'video';
    const node = await addCanvasAssetNode({
      id: String(job.localJobId || job.id || job.clientId || ''),
      nodeType: 'output', name: outputDisplayName(job), url: job.url, localJobId: job.localJobId,
      media_type: mediaKind, mime_type: `${mediaKind}/*`, summary: job.prompt || job.spec || '',
      origin: 'generation-output', provider: job.provider || '',
      media_probe: job.mediaProbe || job.media_probe,
    }, { ...options, allowDuplicate: false, mapToComposer: false, focus: false });
    let mapped = await mapCanvasNodeToComposer(node, { silent: true });
    if (!mapped && mediaKind === 'video' && hasComfyVideoEditModel()) {
      try {
        const imported = await getJSON('/api/comfyui/import-video', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: job.url }),
        });
        const value = String(imported.workflow_value || '');
        if (!value) throw new Error('ComfyUI 导入没有返回工作流素材标识');
        node.provider = 'comfyui-local';
        node.providerFileId = value;
        node.referenceId = String(imported.reference?.id || node.referenceId || '');
        const input = document.querySelector('#sourceVideo');
        if (input) {
          input.value = '';
          input.dataset.comfyFileId = value;
          if (node.referenceId) input.dataset.referenceId = node.referenceId;
        }
        setComposerMode('edit');
        renderComposerAssets();
        persist(true);
        mapped = true;
      } catch (_) {}
    }
    if (options.focus !== false) focusNode(node.id);
    showToast(mapped ? `已把“${node.title}”作为下一任务参考` : '结果已固定到画布；当前浏览器无法读取该外部媒体，请从“更多操作”使用 H3/Wan 云端编辑');
    return node;
  }

  function removeComposerFile(index) {
    const removed = composerFiles[index];
    if (!removed) return;
    stopComposerAudioPreview();
    revokeComposerPreview(removed);
    composerFiles.splice(index, 1);
    const owner = selectedPromptNode();
    if (owner) {
      const removedKey = mediaRefKey(removed);
      forgetPromptSessionFile(owner, removed);
      forgetPendingComposerFile(owner, removed);
      owner.mediaRefs = promptMediaRefs(owner).filter((item) => mediaRefKey(item) !== removedKey);
      if (syncReviewedReferencePrompt(owner)) setComposerPromptText(owner.prompt, {moveCaret:false});
    }
    if (removed.kind === 'video') {
      const input = document.querySelector('#sourceVideo');
      if (input) { input.value = ''; delete input.dataset.comfyFileId; input.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    syncComposerFramesForMode(state.composerMode);
    renderComposerAssets();
    renderNodes();
    updateComposerCost();
    persist(true);
  }

  async function retryComposerFile(index) {
    const item = composerFiles[index];
    const owner = selectedPromptNode();
    if (!item || !owner) return;
    if (!(item.file instanceof File)) {
      showToast('浏览器已无法读取原文件，请先移除这个素材，再重新上传');
      return;
    }
    const nodeQueueKey = String(owner.id || 'active-prompt');
    item.uploadPending = true;
    item.uploadError = '';
    rememberPendingComposerFile(owner, item);
    renderComposerAssets();
    syncGenerateState();
    const retry = enqueueComposerFileBatch(composerFileQueues, nodeQueueKey, async () => {
      await ensureLocalMediaAsset(item);
      item.uploadPending = false;
      bindComposerItemToPrompt(item, owner);
      forgetPendingComposerFile(owner, item);
      return item;
    });
    try {
      await retry;
      showToast(`“${composerItemName(item)}”已保存，可继续使用 @${normalizeMediaAlias(item.fileAlias)}`);
    } catch (error) {
      item.uploadPending = false;
      item.uploadError = String(error?.message || '未知错误');
      rememberPendingComposerFile(owner, item);
      showToast(`保存仍未成功，素材和 @引用已继续保留：${item.uploadError}`);
    } finally {
      const active = selectedPromptNode();
      if (active?.id === owner.id) restoreComposerFilesFromNode(owner);
      renderComposerAssets();
      renderNodes();
      updateComposerCost();
      syncGenerateState();
      persist(true);
    }
  }

  function removeFrameBinding(role) {
    const owner = selectedPromptNode();
    if (!owner) return;
    const refs = promptMediaRefs(owner);
    const images = normalizeMediaRefs([...refs, ...pendingPromptMediaRefs(owner)]).filter((item) => item.kind === 'image');
    const target = images.find((item) => item.role === role)
      || (role === 'start' ? images[0] : images.find((item) => item !== images[0]) || images[1]);
    if (!target) return;
    const key = mediaRefKey(target);
    forgetPromptSessionFile(owner, target);
    forgetPendingComposerFile(owner, target);
    owner.mediaRefs = refs.filter((item) => mediaRefKey(item) !== key);
    if (syncReviewedReferencePrompt(owner)) setComposerPromptText(owner.prompt, {moveCaret:false});
    const composerIndex = composerFiles.findIndex((item) => mediaRefKey(item) === key);
    if (composerIndex >= 0) {
      revokeComposerPreview(composerFiles[composerIndex]);
      composerFiles.splice(composerIndex, 1);
    }
    setTimeout(() => {
      syncComposerFramesForMode(state.composerMode);
      renderComposerAssets();
      renderNodes();
      updateComposerCost();
      persist(true);
    }, 0);
  }

  function resetComposerPromptViewport({ moveCaret = true } = {}) {
    if (!composerPrompt) return;
    const reset = () => {
      if (moveCaret && typeof composerPrompt.setSelectionRange === 'function') composerPrompt.setSelectionRange(0, 0);
      composerPrompt.scrollTop = 0;
      composerPrompt.scrollLeft = 0;
    };
    reset();
    requestAnimationFrame(reset);
  }

  function restoreComposerPromptViewport(position = {}) {
    if (!composerPrompt) return;
    const top = Math.max(0, Number(position.top || 0));
    const left = Math.max(0, Number(position.left || 0));
    const restore = () => {
      composerPrompt.scrollTop = top;
      composerPrompt.scrollLeft = left;
    };
    restore();
    requestAnimationFrame(() => {
      restore();
      requestAnimationFrame(restore);
    });
  }

  function setComposerPromptText(value, { moveCaret = true } = {}) {
    if (!composerPrompt) return;
    composerPrompt.value = String(value || '');
    resetComposerPromptViewport({ moveCaret });
  }

  function syncComposerPrompt() {
    const selected = selectedPromptNode();
    if (!selected) return;
    const ownerChanged = String(composerPrompt.dataset.promptNodeId || '') !== String(selected.id || '');
    if (!ownerChanged && document.activeElement === composerPrompt) return;
    composerPrompt.dataset.promptNodeId = String(selected.id || '');
    // 提示词框只放用户可编辑的内容：历史注入的图片风格段落在这里剥掉（不写回节点数据）。
    setComposerPromptText(cleanAutoStyleText(selected.prompt));
  }

  // ── 视频自动附加风格（2026-12-18 R8）──────────────────────────────
  // 分镜原文与「自动附加的风格」分开展示：输入框只放用户可编辑内容，
  // 下方只读标签显示自动附加的项目视频风格，可查看全文、可关闭、可预览最终提交内容。
  let videoAutoStyle = null;
  function autoStyleInfo() {
    return videoAutoStyle || { enabled: true, style_name: '', fragment: '', strip: [] };
  }
  function cleanAutoStyleText(value) {
    let text = String(value || '');
    const info = videoAutoStyle;
    if (!info) return text;
    for (const block of info.strip) {
      if (block && block.length >= 8 && text.includes(block)) text = text.split(block).join('\n');
    }
    const quality = /^\s*(?:photorealistic cinematic still|cinematic still|film still|masterpiece|best quality|highly detailed|ultra detailed|8k|4k|uhd)(?:[\s,，、;；]+(?:photorealistic cinematic still|cinematic still|film still|masterpiece|best quality|highly detailed|ultra detailed|8k|4k|uhd))*[\s,，、;；]*$/i;
    return text.split('\n')
      .map((line) => (quality.test(line) ? '' : line))
      .join('\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  async function ensureVideoAutoStyle() {
    if (videoAutoStyle) return videoAutoStyle;
    try {
      const data = await getJSON(`/api/project-asset-style?purpose=video&projectId=${encodeURIComponent(projectKey)}`, { cache: 'no-store' });
      videoAutoStyle = {
        enabled: data.auto_style_enabled !== false,
        style_name: String(data.style_name || ''),
        fragment: String(data.auto_style_fragment || ''),
        strip: Array.isArray(data.strip_blocks) ? data.strip_blocks.filter(Boolean) : [],
      };
    } catch (_) {
      videoAutoStyle = { enabled: true, style_name: '', fragment: '', strip: [] };
    }
    renderAutoStyleBar();
    // 风格信息到位后重绘提示词卡片与输入框（把历史注入的图片风格从展示里去掉）。
    try {
      for (const node of promptNodes()) patchPromptNodeElement(node);
      if (document.activeElement !== composerPrompt) syncComposerPrompt();
    } catch (_) {}
    return videoAutoStyle;
  }
  function renderAutoStyleBar() {
    const bar = document.querySelector('#canvasAutoStyleBar');
    if (!bar) return;
    const info = autoStyleInfo();
    if (!info.style_name) { bar.hidden = true; return; }
    bar.hidden = false;
    const name = document.querySelector('#canvasAutoStyleName');
    if (name) name.textContent = info.style_name;
    const chip = document.querySelector('#canvasAutoStyleChip');
    if (chip) chip.classList.toggle('is-off', !info.enabled);
    const toggle = document.querySelector('#canvasAutoStyleToggle');
    if (toggle) toggle.checked = !!info.enabled;
    const detail = document.querySelector('#canvasAutoStyleDetail');
    if (detail && !detail.hidden) detail.textContent = info.fragment || '当前项目风格没有可附加的视频片段。';
  }
  function setVideoAutoStyleEnabled(next) {
    const info = autoStyleInfo();
    info.enabled = !!next;
    videoAutoStyle = info;
    renderAutoStyleBar();
    fetch(`/api/projects/${encodeURIComponent(projectKey)}/creative-state`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ video_auto_style: !!next }),
    }).catch(() => {});
  }
  async function previewFinalPrompt() {
    const node = selectedPromptNode();
    const prompt = cleanAutoStyleText(node?.prompt || composerPrompt?.value || '');
    const dialog = document.querySelector('#canvasPreviewDialog');
    const textEl = document.querySelector('#canvasPreviewText');
    const charsEl = document.querySelector('#canvasPreviewChars');
    const clipEl = document.querySelector('#canvasPreviewClip');
    if (!dialog || !textEl) return;
    dialog.hidden = false;
    textEl.textContent = '正在生成预览…';
    if (charsEl) charsEl.textContent = '';
    if (clipEl) clipEl.textContent = '';
    try {
      const model = document.querySelector('#canvasComposerModel')?.value || '';
      const data = await getJSON('/api/video/preview-prompt', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: projectKey, prompt, model_id: model }),
      });
      textEl.textContent = String(data.prompt_final || '');
      if (charsEl) charsEl.textContent = `${Number(data.prompt_chars) || 0} 字`;
      const clipped = Array.isArray(data.clipped) ? data.clipped : [];
      if (clipEl) {
        clipEl.textContent = clipped.length
          ? '超长已裁剪：' + clipped.map((c) => (c.part === 'style_fragment' ? `自动风格 ${c.chars} 字` : `用户原文 ${c.chars} 字`)).join('、')
          : '';
      }
    } catch (error) {
      textEl.textContent = `预览失败：${error?.message || error}`;
    }
  }
  document.querySelector('#canvasAutoStylePeek')?.addEventListener('click', () => {
    const detail = document.querySelector('#canvasAutoStyleDetail');
    if (!detail) return;
    detail.hidden = !detail.hidden;
    detail.textContent = autoStyleInfo().fragment || '当前项目风格没有可附加的视频片段。';
  });
  document.querySelector('#canvasAutoStyleToggle')?.addEventListener('change', (event) => {
    setVideoAutoStyleEnabled(!!event.target.checked);
  });
  document.querySelector('#canvasPreviewFinal')?.addEventListener('click', () => { previewFinalPrompt(); });
  document.querySelector('#canvasPreviewClose')?.addEventListener('click', () => {
    const dialog = document.querySelector('#canvasPreviewDialog');
    if (dialog) dialog.hidden = true;
  });
  ensureVideoAutoStyle();

  function positionMediaToolbar() {
    if (!mediaToolbar || mediaToolbar.hidden) return;
    const selected = visualNodes().find((node) => node.id === state.selectedId)
      || state.nodes.find((node) => node.type === 'prompt' && String(node.id) === String(state.selectedId));
    if (!selected) return;
    const x = state.view.panX + (selected.x + selected.width / 2) * state.view.zoom;
    const y = state.view.panY + selected.y * state.view.zoom - 10;
    mediaToolbar.style.left = `${clamp(x, 220, viewport.clientWidth - 220)}px`;
    mediaToolbar.style.top = `${clamp(y, 62, viewport.clientHeight - 260)}px`;
  }

  let viewportRenderTimer=0;
  function scheduleViewportRender(){if(viewportRenderTimer)return;viewportRenderTimer=setTimeout(()=>{viewportRenderTimer=0;renderNodes()},100)}
  function updateTransform() {
    const { panX, panY, zoom } = state.view;
    world.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    viewport.style.backgroundPosition = `${panX}px ${panY}px`;
    viewport.style.backgroundSize = `${38 * zoom}px ${38 * zoom}px`;
    zoomValue.textContent = `${Math.round(zoom * 100)}%`;
    renderMinimap();
    positionMediaToolbar();
    positionComposerNearSelectedNode();
    scheduleViewportRender();
  }

  function selectNode(id, { append = false } = {}) {
    const previousPromptId = String(activePromptId || '');
    const value = id || '';
    if (append && value) {
      state.selectedIds = state.selectedIds.includes(value) ? state.selectedIds.filter((item) => item !== value) : [...state.selectedIds, value];
      state.selectedId = state.selectedIds.at(-1) || '';
    } else {
      state.selectedId = value;
      state.selectedIds = value ? [value] : [];
    }
    const selected = visualNodes().find((node) => node.id === state.selectedId)
      || state.nodes.find((node) => node.type === 'prompt' && String(node.id) === String(state.selectedId));
    if (selected?.type === 'prompt') {
      activePromptId = selected.id;
      if (String(activePromptId) !== previousPromptId) activeCreatorJobId = '';
    }
    state.composerOpen = selected?.type === 'prompt';
    renderNodes();
    // Video actions now live inside each preview and appear on hover/focus.
    // Keep the legacy floating toolbar hidden so it never obscures nearby cards.
    if (mediaToolbar) mediaToolbar.hidden = true;
    if (selected?.type === 'prompt') hydrateComposerFromNode(selected, { restoreMedia: true });
    syncComposerPrompt();
    syncCreatorPreview();
    persist();
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    toast.textContent = publicVideoErrorMessage(message || '操作失败').replace(/\bundefined\b/gi, '').trim();
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4800);
  }

  function closeSearch() {
    if (!searchPanel) return;
    searchPanel.hidden = true;
    searchInput.value = '';
    searchResults.innerHTML = '';
  }

  function renderSearchResults() {
    if (!searchResults) return;
    const query = searchInput.value.trim().toLowerCase();
    const matches = visualNodes().filter((node) => {
      if (!query) return true;
      const job = node.job || {};
      return [node.title, node.prompt, node.summary, node.assetId, node.referenceId, job.prompt, job.id, job.model].some((value) => String(value || '').toLowerCase().includes(query));
    }).slice(0, 20);
    searchResults.innerHTML = matches.length ? matches.map((node) => {
      const title = node.type === 'output' ? node.job?.model || '视频输出' : node.title || '未命名节点';
      const detail = node.type === 'prompt' ? node.prompt : node.job ? node.job?.id || node.job?.status || '' : node.summary || node.mimeType || `${node.type} 素材`;
      return `<button type="button" data-search-node="${safe(node.id)}"><strong>${safe(title)}</strong><small>${safe(String(detail || '').slice(0, 80))}</small></button>`;
    }).join('') : '<p class="canvas-help">没有找到匹配的任务</p>';
  }

  function openSearch() {
    if (!searchPanel) return;
    searchPanel.hidden = false;
    renderSearchResults();
    searchInput.focus();
  }

  function syncCanvasControls() {
    viewport.classList.toggle('pan-mode', state.tool === 'pan');
    viewport.classList.toggle('edges-hidden', !state.edgesVisible);
    minimapPanel?.classList.toggle('collapsed', state.minimapCollapsed);
    const toggle = minimapPanel?.querySelector('.canvas-minimap-toggle');
    if (toggle) {
      toggle.textContent = state.minimapCollapsed ? '+' : '−';
      toggle.setAttribute('aria-label', state.minimapCollapsed ? '展开小地图' : '收起小地图');
      toggle.title = state.minimapCollapsed ? '展开小地图' : '收起小地图';
    }
    const edgesToggle = studio.querySelector('[data-canvas-action="toggle-edges"]');
    if (edgesToggle) {
      edgesToggle.setAttribute('aria-label', state.edgesVisible ? '隐藏连线' : '显示连线');
      edgesToggle.title = state.edgesVisible ? '隐藏连线' : '显示连线';
    }
    for (const button of studio.querySelectorAll('[data-canvas-action="select"],[data-canvas-action="pan"]')) {
      const active = button.dataset.canvasAction === state.tool;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  function syncLegacyPrompts() {
    const holder = document.querySelector('#promptTasks');
    if (!holder) return;
    const prompts = promptNodes();
    const desired = Math.max(1, prompts.length);
    let inputs = [...holder.querySelectorAll('.task-prompt')];
    while (inputs.length < desired) {
      addPromptTask();
      inputs = [...holder.querySelectorAll('.task-prompt')];
    }
    while (inputs.length > desired) {
      inputs.at(-1).closest('.prompt-task').remove();
      inputs = [...holder.querySelectorAll('.task-prompt')];
    }
    inputs.forEach((input, index) => {
      input.value = prompts[index]?.prompt || '';
    });
    if (typeof renumberPromptTasks === 'function') renumberPromptTasks();
    if (typeof updateCount === 'function') updateCount();
  }

  function unsubmittedPromptNodes() {
    return promptNodes().filter(node => node.prompt?.trim() && jobsForPrompt(node).length === 0);
  }

  function syncReviewedReferencePrompt(node) {
    if (!node) return false;
    const handoff = window.DreammanStoryboardHandoff;
    if (!handoff?.composeTaskPrompt) return false;
    const prompt = String(node.prompt || ''), baseline = String(node.importedPromptBaseline || '');
    const tracked = node.referenceSelectionReview?.managedReferenceLine;
    const previous = typeof tracked === 'string' ? tracked : baseline.split('\n\n')[0];
    if ((previous && !previous.startsWith('参考素材：')) || (!previous && typeof tracked !== 'string')) return false;
    // Only our unchanged generated prefix is managed. User-written references,
    // including references to a deleted image, remain for the compiler to check.
    const matches = value => !previous || value === previous || value.startsWith(previous + '\n\n');
    if (!matches(prompt) || !matches(baseline)) return false;
    const refs = normalizeMediaRefs([...(node.mediaRefs || []), ...pendingPromptMediaRefs(node)]);
    const generated = refs.length ? handoff.composeTaskPrompt({prompt:''}, refs).split('\n\n')[0] : '';
    if (generated === previous) return false;
    const replace = value => {
      const rest = previous ? value.slice(previous.length).replace(/^\n\n/, '') : value;
      return generated ? generated + (rest ? '\n\n' + rest : '') : rest;
    };
    node.prompt = replace(prompt);
    node.importedPromptBaseline = replace(baseline);
    if (node.referenceSelectionReview) node.referenceSelectionReview = {...node.referenceSelectionReview, managedReferenceLine:generated};
    // importedRefsBaseline intentionally stays unchanged: deletion is a manual
    // selection that future imports must protect.
    return true;
  }

  function reviewedReferenceLimitMessage(node) {
    if (!node || node.type !== 'prompt') return '';
    // Inspect every complete card before mode selection can reduce its refs.
    // Historical review counts and file alias numbers are not model budgets.
    const refs = normalizeMediaRefs([...(node.mediaRefs || []), ...pendingPromptMediaRefs(node)]);
    const issue = videoReferenceLimitIssue(refs, node?.settings?.modelId || H3_VIDEO_MODEL_ID,
      {requireImage:false,mode:node?.settings?.mode||'reference'});
    return issue ? `“${node.title || '当前镜头'}”：${issue}` : '';
  }

  async function generateNodes(targets, { modelId = '', onlyUnsubmitted = false } = {}) {
    if (preparingNodeGeneration) return showToast('正在核对参考素材，请稍候');
    const settingsSnapshot = new Map(targets.map(node => [node.id, { ...node.settings }]));
    preparingNodeGeneration = true;
    syncGenerateState();
    try {
      await refreshLateStationReferences(targets, { modelId, settingsSnapshot: onlyUnsubmitted ? settingsSnapshot : null });
      if (onlyUnsubmitted) targets = targets.map(node => state.nodes.find(live => live.id === node.id && live.type === 'prompt'))
        .filter(node => node && jobsForPrompt(node).length === 0);
      if (onlyUnsubmitted && !targets.length) return showToast('镜头已有任务或已移除，本次未重复提交');
      return generatePreparedNodes(targets, { modelId, onlyUnsubmitted, settingsSnapshot });
    } catch (error) {
      showToast(`参考素材核对失败，请重试：${error.message}`);
    } finally { preparingNodeGeneration = false; syncGenerateState(); }
  }

  function canvasSubmissionBusy() {
    return document.body.dataset.generationPreparing === 'true' || (typeof generationInFlight !== 'undefined' && generationInFlight);
  }

  function generatePreparedNodes(targets, { modelId = '', onlyUnsubmitted = false, settingsSnapshot = new Map() } = {}) {
    const override = Boolean(onlyUnsubmitted && modelId);
    if (canvasSubmissionBusy() || (hiddenGenerate.disabled && !override)) return showToast('当前任务正在准备或提交，请勿重复点击');
    if (override && (!canvasModelConfig(modelId) || typeof providerConnected !== 'undefined' && !providerConnected)) return showToast('所选批量模型当前不可用，请重新选择');
    const ready = targets.filter((node) => node.prompt?.trim()).map(node => onlyUnsubmitted
      ? { ...node, settings: promptSettingsForModel({ ...node, settings: settingsSnapshot.get(node.id) || node.settings }, modelId || (settingsSnapshot.get(node.id) || node.settings).modelId, { preserveParameters: true }) } : node);
    if (!ready.length) return showToast('请先在视频任务节点中填写提示词');
    const uploadingNode = ready.find((node) => composerFileQueues.has(String(node.id || 'active-prompt')));
    if (uploadingNode) return showToast(`“${uploadingNode.title}”的参考素材仍在保存，请等待缩略图全部显示为可用后再生成`);
    const needsReferenceReview = ready.map(reviewedReferenceLimitMessage).find(Boolean);
    if (needsReferenceReview) return showToast(needsReferenceReview);
    let referencesSynced = false;
    for (const node of ready) {
      if (!syncReviewedReferencePrompt(node)) continue;
      referencesSynced = true;
      if (!onlyUnsubmitted && node.id === state.selectedId) setComposerPromptText(node.prompt, {moveCaret:false});
    }
    if (!onlyUnsubmitted) ready.forEach((node) => { node.settings = normalizePromptSettings(node.settings, node.prompt, node.mediaRefs); });
    for (const node of ready) {
      if (onlyUnsubmitted || canvasConfiguredModel(node.settings.modelId)) {
        const model = canvasModelConfig(node.settings.modelId), constraints = model?.constraints || {};
        if (!model || !modelSupportsMode(model, node.settings.mode)) return showToast(`“${node.title}”的当前模式不受所选模型支持，请先调整卡片`);
        const duration = Number(node.settings.duration);
        if (!Number.isInteger(duration) || duration < canvasDurationMinimum(node.settings.modelId) || duration > canvasDurationLimit(node.settings.modelId)
            || Array.isArray(constraints.durations) && !constraints.durations.map(Number).includes(duration)) return showToast(`“${node.title}”的 ${duration} 秒不受所选模型支持，请先调整卡片时长`);
        const ratios = typeof videoModelRatios === 'function' ? videoModelRatios(node.settings.modelId, node.settings.resolution) : constraints.ratios || [];
        if (ratios.length && !ratios.includes(node.settings.ratio)) return showToast(`“${node.title}”的画幅 ${node.settings.ratio} 不受所选模型支持，请先调整卡片`);
        if (!canvasResolutionAvailable(model, node.settings.resolution)) return showToast(isSeedanceFlatVideoModel(node.settings.modelId) ? '当前视频生成服务暂不可用，请稍后再试。' : `“${node.title}”的 ${node.settings.resolution} 暂不可用，请先调整卡片`);
      }
      if (!canvasModelResolutions(node.settings.modelId).includes(node.settings.resolution)) return showToast(isSeedanceFlatVideoModel(node.settings.modelId) ? '当前视频生成服务暂不可用，请稍后再试。' : `“${node.title}”的 ${node.settings.resolution} 不受所选模型支持，请重新选择分辨率`);
      const constraints = canvasModelConfig(node.settings.modelId)?.constraints || {};
      if (constraints.ratios_by_resolution && !canvasRatiosForResolution(constraints, node.settings.resolution).includes(node.settings.ratio)) return showToast(`“${node.title}”的${isSeedanceFlatVideoModel(node.settings.modelId) ? '模型' : ` ${node.settings.resolution}`} 不支持画幅 ${node.settings.ratio}，请重新选择比例`);
      const mode = node.settings.mode || 'reference';
      if (canvasSeedanceModelId(node.settings.modelId) === SEEDANCE20_MINI_VIDEO_MODEL_ID) {
        if (!['text', 'reference'].includes(mode)) return showToast('Seedance2.0 Mini 仅支持文生视频和全能参考，请先调整卡片模式');
        if (!Number.isInteger(node.settings.duration) || node.settings.duration < canvasDurationMinimum(node.settings.modelId) || node.settings.duration > canvasDurationLimit(node.settings.modelId)) return showToast('Seedance2.0 Mini 当前通道仅支持 5–15 秒整数时长，请重新选择时长');
        if (!constraints.ratios?.includes(node.settings.ratio)) return showToast('Seedance2.0 Mini 不支持当前画面比例，请重新选择');
      }
      if (canvasSeedanceModelId(node.settings.modelId)===SEEDANCE20_VIDEO_MODEL_ID) {
        const issue=tianyueSd20MediaIssue(normalizeMediaRefs([...(node.mediaRefs||[]),...pendingPromptMediaRefs(node)]),{mode});
        if(issue)return showToast(issue);
        if(!Number.isInteger(node.settings.duration)||node.settings.duration<canvasDurationMinimum(node.settings.modelId)||node.settings.duration>canvasDurationLimit(node.settings.modelId))return showToast('Seedance2.0 当前通道仅支持 5–15 秒整数，请重新选择时长');
        if(Array.isArray(constraints.ratios)&&!constraints.ratios.includes(node.settings.ratio))return showToast('Seedance2.0 当前通道不支持当前画幅，请重新选择');
      }
      if (canvasWan30ModelId(node.settings.modelId)) {
        const issue = wan30MediaIssue(normalizeMediaRefs([...(node.mediaRefs || []), ...pendingPromptMediaRefs(node)]), {mode});
        if (issue) return showToast(issue);
        if (!['16:9','9:16','4:3','3:4','1:1'].includes(node.settings.ratio)) return showToast('Wan 3.0 不支持当前画幅，请重新选择');
      }
      const refs = generationPromptMediaRefs(node, mode);
      const imageCount = refs.filter((item) => item.kind === 'image').length;
      const videoCount = refs.filter((item) => item.kind === 'video').length;
      if (canvasConfiguredModel(node.settings.modelId)) {
        const issue = videoReferenceLimitIssue(refs, node.settings.modelId, {mode, requireImage:true});
        if (issue) return showToast(`“${node.title}”：${issue}`);
      }
      if (onlyUnsubmitted || canvasConfiguredModel(node.settings.modelId)) {
        const modifying = ['continue', 'edit'].includes(mode), framed = ['image', 'frames'].includes(mode);
        const operation = modifying ? 'video_to_video' : framed || imageCount > 0 ? 'image_to_video' : 'text_to_video';
        const required = [operation, ...(framed ? ['first_frame', ...(mode === 'frames' ? ['last_frame'] : [])] : imageCount > 0 ? ['multi_reference'] : []),
          ...(!modifying && videoCount ? ['reference_video'] : []), ...(!modifying && refs.some(item => item.kind === 'audio') ? ['reference_audio'] : [])];
        if (typeof selectedModelBlockers === 'function') {
          const blockers = selectedModelBlockers(canvasModelConfig(node.settings.modelId), { ...node.settings, required_capabilities: required, reference_count: imageCount });
          if (blockers.length) return showToast(publicVideoErrorMessage(`“${node.title}”：${blockers.join('；')}`, { modelId: node.settings.modelId }));
        }
        if (!modifying && typeof validateSeedance25ReferenceVideos === 'function') {
          try { validateSeedance25ReferenceVideos(node.settings.modelId, refs.filter(item => item.kind === 'video')); }
          catch (error) { return showToast(`“${node.title}”：${error.message}`); }
        }
      }
      if (mode === 'image' && imageCount < 1) return showToast(`“${node.title}”需要先上传一张参考图片`);
      if (mode === 'frames' && imageCount < 2) return showToast(`“${node.title}”需要同时上传首帧和尾帧`);
      if (mode === 'multiframe' && imageCount < 3) return showToast(`“${node.title}”的智能多帧需要至少 3 张图片`);
      if (['continue', 'edit'].includes(mode) && videoCount < 1) return showToast(`“${node.title}”的${composerModes[mode].label}需要先上传源视频`);
    }
    if (onlyUnsubmitted) {
      for (const node of ready) {
        const live = state.nodes.find(item => item.id === node.id);
        Object.assign(live, { settings: node.settings, prompt: node.prompt, importedPromptBaseline: node.importedPromptBaseline, referenceSelectionReview: node.referenceSelectionReview });
        patchPromptNodeElement(live);
        if (node.id === state.selectedId && referencesSynced) setComposerPromptText(node.prompt, {moveCaret:false});
      }
      persist(true);
      const selected = ready.find(node => node.id === state.selectedId);
      if (override && selected) hydrateComposerFromNode(state.nodes.find(node => node.id === selected.id));
    } else if (referencesSynced) persist(true);
    const modeFiles = activeComposerFiles();
    syncLegacyPrompts();
    window.__canvasGeneratePrompts = ready.map((node) => node.prompt);
    window.__canvasGenerateNodeIds = ready.map((node) => node.id);
    window.__canvasGenerateNodeSettings = ready.map((node) => ({
      nodeId: node.id,
      storyboardId: node.canonicalStoryboardId || '',
      storyShotId: node.canonicalStoryboardShotId || '',
      referenceSelectionReview: node.referenceSelectionReview || null,
      shotNumber: promptStoryboardNumbers(node).shot || normalizeShotNumber(node.shotNumber) || promptNodes().indexOf(node) + 1,
      episodeNumber: promptStoryboardNumbers(node).episode || explicitEpisodeNumberFromText(node.prompt) || episodeNumberFromProjectName(),
      modelId: node.settings.modelId || H3_VIDEO_MODEL_ID,
      skillId: node.settings.skillId || '',
      duration: node.settings.duration,
      resolution: node.settings.resolution,
      ratio: node.settings.ratio,
      mode: node.settings.mode || state.composerMode,
      sound: Boolean(node.settings.sound),
      ambienceAudio: Boolean(node.settings.ambienceAudio),
      keepOriginalSound: Boolean(node.settings.keepOriginalSound),
      generateType: composerModes[node.settings.mode || state.composerMode]?.generateType || 'ref2v',
      files: generationPromptMediaRefs(node, node.settings.mode || state.composerMode),
    }));
    window.__canvasComposerContext = {
      mode: state.composerMode,
      generateType: composerModes[state.composerMode]?.generateType || 'ref2v',
      files: modeFiles.map((item) => ({
        ...mediaRefDescriptor(item),
        file: item.file || undefined,
        name: composerItemName(item),
      })),
      quantity: Math.max(1, Math.floor(Number(composerGenerateCount?.value) || 1)),
      outputFormat: composerOutputFormat?.value || 'mp4',
      motionStrength: composerMotionStrength?.value || 'auto',
      cfgScale: Number(composerCfgScale?.value || .7),
      sound: Boolean(composerSound?.checked),
      ambienceAudio: Boolean(composerAmbienceAudio?.checked),
      keepOriginalSound: Boolean(composerKeepOriginalSound?.checked),
      promptExtend: Boolean(composerPromptExtend?.checked),
    };
    if (override) void generate();
    else hiddenGenerate.click();
    const focusTarget = ready.find((node) => node.id === state.selectedId) || ready[0];
    if (focusTarget) {
      if (state.selectedId !== focusTarget.id || !state.composerOpen) selectNode(focusTarget.id);
      requestAnimationFrame(() => {
        if (composerAssets) composerAssets.scrollLeft = 0;
      });
    }
  }

  function visibleCanvasTaskPosition() {
    const zoom = Number(state.view.zoom) || 1;
    const viewportWidth = Number(viewport.clientWidth || 900);
    const viewportHeight = Number(viewport.clientHeight || 820);
    const taskWidth = PROMPT_CARD_WIDTH;
    const taskHeight = PROMPT_CARD_HEIGHT;
    return {
      x: (viewportWidth / 2 - Number(state.view.panX || 0)) / zoom - taskWidth / 2,
      y: (viewportHeight / 2 - Number(state.view.panY || 0)) / zoom - taskHeight / 2,
    };
  }

  function addTask(value = '', position = visibleCanvasTaskPosition()) {
    remember();
    const node = promptNode(promptNodes().length, value, position);
    state.nodes.push(node);
    state.selectedId = node.id;
    state.selectedIds = [node.id];
    activePromptId = node.id;
    activeCreatorJobId = '';
    state.composerOpen = true;
    syncLegacyPrompts();
    renderNodes();
    hydrateComposerFromNode(node, { restoreMedia: true });
    syncComposerPrompt();
    syncCreatorPreview();
    persist();
  }

  function deletePrompt(id) {
    const node = state.nodes.find((item) => item.id === id && item.type === 'prompt');
    if (!node) return;
    remember();
    state.nodes = state.nodes.filter((item) => item.id !== id);
    removeCanvasGroupMembers([id]);
    // 删掉的视频节点不能以“历史任务”的形式在刷新后被重新渲染出来：
    // 同时记下隐藏键与退役记录，历史任务仍在账号里，只是不再回到这张画布。
    const relatedJobs = jobsForPrompt(node);
    const relatedJobKeys = relatedJobs.flatMap(canvasHideJobKeys);
    if (relatedJobKeys.length) state.hiddenCanvasJobs = normalizeHiddenCanvasJobs([...state.hiddenCanvasJobs, ...relatedJobKeys]);
    const storyboardId = String(node.canonicalStoryboardId || '');
    const shotId = String(node.canonicalStoryboardShotId || '');
    if (relatedJobs.length) {
      const retained = state.nodes.some(other => other.type === 'prompt'
        && String(other.canonicalStoryboardId || '') === storyboardId
        && String(other.canonicalStoryboardShotId || '') === shotId);
      // 节点 id 本身就是退役凭据：刷新后的历史任务靠 request.node_id 指回这个节点，
      // 没有这条记录它就会以“独立成片”的形式重新铺到画布上。
      state.retiredStoryboardPrompts = {...(state.retiredStoryboardPrompts || {}),
        [id]: storyboardId && shotId && !retained ? {storyboardId, shotId, replacedAt: Date.now()} : {}};
    }
    // 只删真正挂在这个节点上的任务，避免同镜号的其他节点被连带删除。
    const ownedJobs = relatedJobs.filter(job => [job.canvasNodeId, job.request?.canvas_client_node_id, job.request?.node_id]
      .some(value => String(value || '') === String(node.id)));
    deleteCanvasJobsOnServer(ownedJobs.length ? ownedJobs : relatedJobs);
    if (state.selectedId === id) state.selectedId = '';
    state.selectedIds = state.selectedIds.filter((item) => item !== id);
    if (!state.selectedId) state.composerOpen = false;
    if (activePromptId === id) activePromptId = promptNodes()[0]?.id || '';
    // Keep session File objects until the page closes so Ctrl+Z can restore a
    // deleted prompt together with its not-yet-uploaded local references.
    syncLegacyPrompts();
    renderNodes();
    persist();
  }

  function deleteCanvasNode(id) {
    const node = state.nodes.find((item) => item.id === id);
    if (!node) return false;
    if (node.type === 'prompt') {
      deletePrompt(id);
      return true;
    }
    if (node.type === 'image' && node.role) {
      clearImage(node.role);
      return false;
    }
    remember();
    state.nodes = state.nodes.filter((item) => item.id !== id);
    removeCanvasGroupMembers([id]);
    const deletedIds = new Set([
      String(node.id || ''), String(node.assetId || node.asset_id || ''),
      String(node.referenceId || node.reference_id || ''),
      String(node.providerFileId || node.provider_file_id || ''), String(node.url || ''),
    ].filter(Boolean));
    const referencesDeletedNode = (item) => [
      item.sourceNodeId, item.assetId, item.referenceId, item.providerFileId, item.url,
    ].some((value) => deletedIds.has(String(value || '')));
    for (const prompt of promptNodes()) {
      const refs = promptMediaRefs(prompt);
      // Do not discard session File objects here: an undo snapshot can restore
      // these descriptors and must still be able to submit the original files.
      prompt.mediaRefs = refs.filter((item) => !referencesDeletedNode(item));
      syncReviewedReferencePrompt(prompt);
    }
    state.selectedIds = state.selectedIds.filter((item) => item !== id);
    if (state.selectedId === id) state.selectedId = '';
    restoreComposerFilesFromNode(selectedPromptNode());
    renderNodes();
    persist(true);
    return true;
  }

  async function requestDeleteCanvasNode(id) {
    const node = state.nodes.find((item) => item.id === id);
    if (!node) return false;
    const prompt = node.type === 'prompt';
    const frame = node.type === 'image' && Boolean(node.role);
    const message = prompt
      ? `删除“${normalizeTaskName(node.title, '未命名视频任务')}”的提示词与素材面板？已经生成的视频仍保留在项目历史，可使用 Ctrl+Z 撤销本次删除。`
      : frame
        ? `清空“${normalizeTaskName(node.title, node.role === 'start' ? '起始图片' : '结束图片')}”？这只会解除当前画布中的帧绑定，不会删除账号素材。`
        : `从当前画布移除“${normalizeTaskName(node.title, '未命名素材')}”？服务器中的原始素材不会被删除，可使用 Ctrl+Z 撤销本次操作。`;
    let approved = true;
    if (typeof window.confirmAction === 'function') {
      approved = await window.confirmAction(message, {
        title: prompt ? '删除视频任务节点' : frame ? '清空参考帧' : '移除素材节点',
        confirmLabel: prompt ? '确认删除节点' : frame ? '确认清空' : '确认移除',
        danger: true,
      });
    } else if (typeof window.confirm === 'function') {
      approved = window.confirm(message);
    }
    if (!approved) return false;
    if (frame) {
      clearImage(node.role);
      showToast('参考帧已清空，账号素材未删除');
      return true;
    }
    const deleted = deleteCanvasNode(id);
    if (deleted) showToast('节点已删除，可按 Ctrl+Z 撤销');
    return deleted;
  }

  let removingCanvasCards = false;
  async function removeCanvasCards(ids, {wholeGroup = false} = {}) {
    if (removingCanvasCards || !canvasAccountIsActive()) return;
    const selected = new Set(ids);
    const cards = visualNodes().filter(node => selected.has(node.id));
    if (!cards.length) return;
    const selectedNodeIds = new Set(cards.map(node => node.job ? node.replacesPromptId : node.id).filter(Boolean));
    const selectedJobs = cards.filter(node => node.job).map(node => node.job);
    const title = wholeGroup ? '移除整组卡片' : '移除所选卡片';
    const notice = '从画布移除 ' + cards.length + ' 张卡片？任务历史、成片和素材保留。可按 Ctrl+Z 撤销。';
    removingCanvasCards = true;
    try {
      const approved = typeof window.confirmAction === 'function'
        ? await window.confirmAction(notice, {title, confirmLabel: '确认移除', danger: true})
        : window.confirm(notice);
      if (!approved || !canvasAccountIsActive()) return;
      const removedNodes = state.nodes.filter(node => selectedNodeIds.has(node.id));
      if (!removedNodes.length && !selectedJobs.some(job => !hiddenCanvasJob(job))) return;
      remember();
      const retired = {...state.retiredStoryboardPrompts};
      const replacedAt = Date.now();
      for (const node of removedNodes.filter(item => item.type === 'prompt')) {
        // Explicit job-to-prompt links can arrive after removal. For old jobs
        // lacking that link, use the canonical shot only when no matching
        // prompt will remain in the canvas.
        const storyboardId = String(node.canonicalStoryboardId || '');
        const shotId = String(node.canonicalStoryboardShotId || '');
        const retainedMatch = storyboardId && shotId && state.nodes.some(other =>
          other.type === 'prompt' && !selectedNodeIds.has(other.id) &&
          String(other.canonicalStoryboardId || '') === storyboardId && String(other.canonicalStoryboardShotId || '') === shotId);
        retired[node.id] = storyboardId && shotId && !retainedMatch ? {storyboardId, shotId, replacedAt} : {};
      }
      state.retiredStoryboardPrompts = retired;
      const removedJobs = new Set([...selectedJobs, ...currentJobs().filter(job =>
        selectedNodeIds.has(String(job.canvasNodeId || job.request?.canvas_client_node_id || '')))]);
      const jobKeys = [...removedJobs].flatMap(canvasHideJobKeys);
      state.hiddenCanvasJobs = normalizeHiddenCanvasJobs([...state.hiddenCanvasJobs, ...jobKeys]);
      deleteCanvasJobsOnServer([...removedJobs]);
      state.nodes = state.nodes.filter(node => !selectedNodeIds.has(node.id));
      removeCanvasGroupMembers([...selectedNodeIds, ...jobKeys]);
      state.selectedIds = [];
      state.selectedId = '';
      state.composerOpen = false;
      activePromptId = '';
      activeCreatorJobId = '';
      syncLegacyPrompts();
      restoreComposerFilesFromNode(null);
      renderNodes();
      syncComposerPrompt();
      syncCreatorPreview();
      persist(true);
      showToast('已移除 ' + cards.length + ' 张画布卡片，可按 Ctrl+Z 撤销');
    } finally {
      removingCanvasCards = false;
    }
  }

  function createPromptCopy(source, point = null) {
    if (!source || source.type !== 'prompt') return;
    remember();
    const position = {
      x: Number(point?.x ?? Number(source.x || 0) + 42),
      y: Number(point?.y ?? Number(source.y || 0) + 42),
    };
    const copy = promptNode(promptNodes().length, source.prompt || '', position);
    copy.settings = normalizePromptSettings({ ...(source.settings || {}) }, copy.prompt, source.mediaRefs);
    copy.mediaRefs = serializePromptMediaRefs(source);
    const sourceSessionFiles = promptSessionFileMap(source);
    if (sourceSessionFiles?.size) promptSessionFiles.set(copy.id, new Map(sourceSessionFiles));
    copy.title = normalizeTaskName(`${String(source.title || '视频任务').slice(0, 44)} 副本`, nextDefaultPromptName());
    state.nodes.push(copy);
    syncLegacyPrompts();
    renderNodes();
    selectNode(copy.id);
    persist();
  }

  function renderContextMenu(target) {
    if (!contextMenu) return;
    if (state.selectedIds.length > 1 && (!target || state.selectedIds.includes(target.id))) {
      contextMenu.innerHTML = '<button type="button" data-canvas-action="context-remove-selection">移除所选卡片</button>';
      return;
    }
    if (target?.type === 'prompt') {
      contextMenu.innerHTML = '<button type="button" data-canvas-action="context-copy">复制任务</button><button type="button" data-canvas-action="context-cut">剪切任务</button><button type="button" data-canvas-action="context-duplicate">创建副本</button><button type="button" data-canvas-action="context-delete">删除任务</button>';
      return;
    }
    if (target?.type === 'output') {
      if (!target.job) {
        contextMenu.innerHTML = '<button type="button" data-canvas-action="context-use-reference">用于当前任务</button><button type="button" data-canvas-action="context-delete">删除节点</button>';
        return;
      }
      const canDelete = ['succeeded', 'failed', 'cancelled'].includes(String(target.job?.status || '').toLowerCase());
      contextMenu.innerHTML = `<button type="button" data-canvas-action="context-use-output">作为参考</button><button type="button" data-canvas-action="context-reuse">复用参数</button><button type="button" data-canvas-action="context-delete" ${canDelete ? '' : 'disabled title="任务完成或取消后才能删除"'}>${canDelete ? '删除视频' : '任务完成后可删除'}</button>`;
      return;
    }
    if (target && CANVAS_NODE_TYPE_SET.has(target.type)) {
      const canReference = Boolean(target.url && ['image', 'video', 'audio'].includes(nodeMediaKind(target)));
      contextMenu.innerHTML = `${canReference ? '<button type="button" data-canvas-action="context-use-reference">用于当前任务</button>' : ''}<button type="button" data-canvas-action="context-delete">删除节点</button>`;
      return;
    }
    contextMenu.innerHTML = `<button type="button" data-canvas-action="add-task">新增视频任务</button><button type="button" data-canvas-action="context-paste" ${promptClipboard ? '' : 'disabled'}>粘贴任务</button><button type="button" data-canvas-action="auto-layout">自动排版</button><button type="button" data-canvas-action="fit">显示全部</button>`;
  }

  function chooseImage(role) {
    document.querySelector(role === 'start' ? '#startFrame' : '#endFrame')?.click();
  }

  function clearImage(role) {
    document.querySelector(role === 'start' ? '#clearStartFrame' : '#clearEndFrame')?.click();
    setTimeout(() => {
      renderNodes();
      renderComposerAssets();
    }, 0);
  }

  function assignDroppedImage(role, files) {
    const file = [...(files || [])].find((item) => item.type.startsWith('image/') || /\.(?:jpe?g|png|webp|heic|heif)$/i.test(item.name));
    if (!file) return showToast('请拖入 JPG、PNG、WEBP、HEIC 或 HEIF 图片');
    const input = document.querySelector(role === 'start' ? '#startFrame' : '#endFrame');
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function autoLayout() {
    remember();
    // Close the live editor while arranging; every task remains a full-size
    // creator card and every result remains embedded in its parent task.
    state.composerOpen = false;
    const occupied = [];
    const place = (width, height, preferred) => {
      const position = findNonOverlappingPosition(width, height, occupied, preferred);
      occupied.push({ x: position.x, y: position.y, width, height });
      return position;
    };
    const start = SHOW_FRAME_REFERENCE_NODES ? imageNode('start') : null;
    const end = SHOW_FRAME_REFERENCE_NODES ? imageNode('end') : null;
    if (start) Object.assign(start, place(348, 276, { x: 150, y: 180 }));
    if (end) Object.assign(end, place(348, 276, { x: 150, y: 500 }));
    let assetY = 820;
    for (const node of state.nodes.filter((item) => item.type !== 'prompt' && !(item.type === 'image' && item.role))) {
      const dimensions = canvasNodeDimensions(node);
      const position = place(dimensions.width, dimensions.height, { x: 150, y: assetY });
      Object.assign(node, position);
      assetY = position.y + dimensions.height + 36;
    }
    const prompts = promptNodes();
    const lanes = prompts.map((node) => {
      const promptSize = canvasNodeDimensions(node);
      return {
        node,
        promptWidth: promptSize.width,
        promptHeight: promptSize.height,
        width: promptSize.width,
        height: promptSize.height,
      };
    });

    const columnWidths = Array.from({ length: AUTO_LAYOUT_COLUMNS }, () => 380);
    const rowHeights = [];
    lanes.forEach((lane, index) => {
      const column = index % AUTO_LAYOUT_COLUMNS;
      const row = Math.floor(index / AUTO_LAYOUT_COLUMNS);
      columnWidths[column] = Math.max(columnWidths[column], lane.width);
      rowHeights[row] = Math.max(rowHeights[row] || 0, lane.height);
    });
    const columnX = [];
    let nextColumnX = 560;
    columnWidths.forEach((width, index) => {
      columnX[index] = nextColumnX;
      nextColumnX += width + AUTO_LAYOUT_COLUMN_GAP;
    });
    const rowY = [];
    let nextRowY = 180;
    rowHeights.forEach((height, index) => {
      rowY[index] = nextRowY;
      nextRowY += height + AUTO_LAYOUT_ROW_GAP;
    });

    lanes.forEach((lane, index) => {
      const column = index % AUTO_LAYOUT_COLUMNS;
      const row = Math.floor(index / AUTO_LAYOUT_COLUMNS);
      lane.node.x = columnX[column];
      lane.node.y = rowY[row];
      occupied.push({ x: lane.node.x, y: lane.node.y, width: lane.promptWidth, height: lane.promptHeight });
    });

    renderNodes();
    persist();
    fitView();
    showToast('已按每行 5 个视频任务向下排版');
  }

  function fitView() {
    const all = visualNodes();
    if (!all.length) return;
    const minX = Math.min(...all.map((node) => node.x));
    const minY = Math.min(...all.map((node) => node.y));
    const maxX = Math.max(...all.map((node) => node.x + node.width));
    const maxY = Math.max(...all.map((node) => node.y + node.height));
    const padding = 90;
    const availableWidth = Math.max(1, viewport.clientWidth - padding * 2);
    const availableHeight = Math.max(1, viewport.clientHeight - padding * 2);
    const zoom = clamp(Math.min(availableWidth / Math.max(1, maxX - minX), availableHeight / Math.max(1, maxY - minY)), minZoom, 1.08);
    state.view.zoom = zoom;
    state.view.panX = (viewport.clientWidth - (maxX - minX) * zoom) / 2 - minX * zoom;
    state.view.panY = (viewport.clientHeight - (maxY - minY) * zoom) / 2 - minY * zoom;
    updateTransform();
    persist();
  }

  function canvasHasVisibleContent(all = visualNodes()) {
    const { panX, panY, zoom } = state.view;
    const viewportWidth = viewport.clientWidth;
    const viewportHeight = viewport.clientHeight;
    if (!all.length || ![panX, panY, zoom, viewportWidth, viewportHeight].every(Number.isFinite) || zoom < minZoom || zoom > maxZoom || viewportWidth <= 0 || viewportHeight <= 0) return false;
    const inset = 24;
    return all.some((node) => {
      const left = panX + node.x * zoom;
      const top = panY + node.y * zoom;
      const right = left + node.width * zoom;
      const bottom = top + node.height * zoom;
      return right >= inset && left <= viewportWidth - inset && bottom >= inset && top <= viewportHeight - inset;
    });
  }

  function ensureCanvasContentVisible() {
    if (!visualNodes().length || canvasHasVisibleContent()) return false;
    fitView();
    return true;
  }

  function focusNode(id, { minimumZoom = 0 } = {}) {
    const all = visualNodes();
    const sourcePrompt = state.nodes.find((item) => item.type === 'prompt' && String(item.id) === String(id));
    const node = all.find((item) => item.id === id)
      || (sourcePrompt ? all.find((item) => String(item.replacesPromptId || '') === String(sourcePrompt.id)) : null);
    if (!node) return;
    state.view.zoom = clamp(Math.max(state.view.zoom, Number(minimumZoom || 0)), minZoom, maxZoom);
    const horizontalNudge = (node.type === 'prompt' || sourcePrompt) && viewport.clientWidth >= 1100 ? Math.min(72, viewport.clientWidth * .05) : 0;
    state.view.panX = viewport.clientWidth / 2 + horizontalNudge - (node.x + node.width / 2) * state.view.zoom;
    state.view.panY = viewport.clientHeight / 2 - (node.y + node.height / 2) * state.view.zoom;
    updateTransform();
    persist();
  }

  function focusNodeForStartup(id, preferredZoom = viewport.clientWidth <= 1366 ? .82 : 1) {
    state.view.zoom = clamp(Number(preferredZoom || .82), minZoom, maxZoom);
    focusNode(id);
  }

  function completedImportStartupTarget(meaningful, prompts) {
    const visible = meaningful.filter(node => canvasHasVisibleContent([node]));
    if (!visible.length || visible.some(node => node.type !== 'prompt'
      || !node.canonicalStoryboardId || !(Number(node.canonicalStoryboardRevision) > 0)
      || typeof node.importedPromptBaseline !== 'string' || node.prompt !== node.importedPromptBaseline
      || typeof node.importedRefsBaseline !== 'string'
      || referenceSyncFingerprint(node.mediaRefs) !== node.importedRefsBaseline)) return null;
    const boardId = String(visible[0].canonicalStoryboardId);
    if (visible.some(node => String(node.canonicalStoryboardId) !== boardId)) return null;
    const revision = Math.max(...prompts.filter(node => String(node.canonicalStoryboardId || '') === boardId)
      .map(node => Number(node.canonicalStoryboardRevision) || 0));
    const key = `${boardId}:${revision}`;
    if (key === completedImportViewKey || visible.some(node => Number(node.canonicalStoryboardRevision) >= revision)) return null;
    const sources = new Map(prompts.map(node => [String(node.id), node]));
    const completed = new Map(meaningful.filter(node => {
      const source = sources.get(String(node.replacesPromptId || ''));
      return node.type === 'output' && node.job?.url && node.job.status === 'succeeded'
        && node.job.mediaKind !== 'audio' && String(source?.canonicalStoryboardId || '') === boardId
        && Number(source?.canonicalStoryboardRevision) === revision;
    }).map(node => [String(node.replacesPromptId), node]));
    const source = prompts.find(node => completed.has(String(node.id)));
    return source ? { key, id: completed.get(String(source.id)).id } : null;
  }

  function restoreCanvasStartupView() {
    const prompts = promptNodes();
    const meaningful = visualNodes().filter(node => !isEmptyAutoStarter(node));
    const requestedFocusId = new URLSearchParams(location.search).get('focus_node_id') || '';
    if (requestedFocusId && requestedFocusId.length <= 180
        && (prompts.some(node => String(node.id) === requestedFocusId)
          || meaningful.some(node => String(node.id) === requestedFocusId))) {
      focusNodeForStartup(requestedFocusId);
      return;
    }
    if (hasPendingPromptFocus || remoteWorkbenchConflict) return;
    const completedImport = completedImportStartupTarget(meaningful, prompts);
    if (completedImport) {
      completedImportViewKey = completedImport.key;
      focusNodeForStartup(completedImport.id);
      return;
    }
    if (canvasHasVisibleContent(meaningful)) return;
    const outputs = meaningful.filter(node => node.type === 'output' && node.job?.url
      && node.job.status === 'succeeded' && node.job.mediaKind !== 'audio');
    if (outputs.length) {
      const latest = outputs.reduce((latest, node) =>
        (Date.parse(node.job.createdAt) || 0) > (Date.parse(latest.job.createdAt) || 0) ? node : latest);
      focusNodeForStartup(latest.id);
      return;
    }
    if (!meaningful.length) return;
    if (needsReadableViewMigration && state.view.zoom < .72) {
      // Migrate old overview zooms without changing any node positions.
      const readableTarget = prompts.find((node) => node.id === activePromptId) || prompts[0];
      if (readableTarget) focusNode(readableTarget.id, { minimumZoom: viewport.clientWidth <= 1366 ? .76 : .82 });
      else if (!saved?.view) fitView();
      persist(true);
    }
    else if (!saved?.view) fitView();
    else ensureCanvasContentVisible();
  }

  function focusWorldPoint(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    state.view.panX = viewport.clientWidth / 2 - x * state.view.zoom;
    state.view.panY = viewport.clientHeight / 2 - y * state.view.zoom;
    updateTransform();
    persist();
  }

  function zoomAt(nextZoom, clientX = viewport.getBoundingClientRect().left + viewport.clientWidth / 2, clientY = viewport.getBoundingClientRect().top + viewport.clientHeight / 2) {
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const worldX = (x - state.view.panX) / state.view.zoom;
    const worldY = (y - state.view.panY) / state.view.zoom;
    state.view.zoom = clamp(nextZoom, minZoom, maxZoom);
    state.view.panX = x - worldX * state.view.zoom;
    state.view.panY = y - worldY * state.view.zoom;
    updateTransform();
    persist();
  }

  function handleAction(action, actionButton = null) {
    const addedFromCanvasMenu = Boolean(actionButton?.closest?.('#canvasContextMenu'));
    contextMenu.hidden = true;
    const contextTarget = visualNodes().find((node) => node.id === contextTargetId);
    if (action === 'context-remove-selection') return void removeCanvasCards(state.selectedIds);
    if (action === 'context-copy' && contextTarget?.type === 'prompt') {
      promptClipboard = {
        type: 'prompt', title: contextTarget.title, prompt: contextTarget.prompt,
        settings: { ...(contextTarget.settings || {}) },
        mediaRefs: serializePromptMediaRefs(contextTarget),
      };
      return showToast('已复制视频任务');
    }
    if (action === 'context-cut' && contextTarget?.type === 'prompt') {
      promptClipboard = {
        id: contextTarget.id, type: 'prompt', title: contextTarget.title, prompt: contextTarget.prompt,
        settings: { ...(contextTarget.settings || {}) },
        mediaRefs: serializePromptMediaRefs(contextTarget),
      };
      // Cutting must retain the same recoverable confirmation path as every
      // other deletion entry.  The clipboard is populated first, so cancelling
      // the deletion still leaves a usable copy without removing the source.
      void requestDeleteCanvasNode(contextTarget.id).then((deleted) => {
        showToast(deleted ? '已剪切视频任务，可按 Ctrl+Z 撤销' : '已复制视频任务，原任务未删除');
      });
      return;
    }
    if (action === 'context-duplicate' && contextTarget?.type === 'prompt') return createPromptCopy(contextTarget);
    if (action === 'context-paste' && promptClipboard) return createPromptCopy({ ...promptClipboard, x: contextWorldPoint.x, y: contextWorldPoint.y }, contextWorldPoint);
    if (action === 'context-reuse' && contextTarget?.type === 'output') return reuseJob(contextTarget.job);
    if (action === 'context-use-output' && contextTarget?.job) return pinOutputAsCanvasNode(contextTarget.job);
    if (action === 'context-use-reference' && contextTarget && !contextTarget.job) return mapCanvasNodeToComposer(contextTarget);
    if (action === 'context-delete') {
      if (contextTarget?.type === 'prompt') return void requestDeleteCanvasNode(contextTarget.id);
      if (contextTarget?.type === 'output' && contextTarget.job) return nodesLayer.querySelector(`[data-node-id="${CSS.escape(contextTarget.id)}"] [data-delete-job]`)?.click();
      if (contextTarget && !contextTarget.job) return void requestDeleteCanvasNode(contextTarget.id);
      return;
    }
    if (action === 'add-task') return addTask('', addedFromCanvasMenu ? contextWorldPoint : visibleCanvasTaskPosition());
    if (action === 'upload-media') return pickCanvasMediaUpload(addedFromCanvasMenu ? contextWorldPoint : visibleCanvasTaskPosition());
    if (action === 'start-image') { selectNode('start-image'); return focusNode('start-image'); }
    if (action === 'end-image') { selectNode('end-image'); return focusNode('end-image'); }
    if (action === 'auto-layout') return autoLayout();
    if (action === 'fit') return fitView();
    if (action === 'zoom-in') return zoomAt(state.view.zoom * 1.15);
    if (action === 'zoom-out') return zoomAt(state.view.zoom / 1.15);
    if (action === 'reset-zoom') return zoomAt(1);
    if (action === 'select' || action === 'pan') {
      state.tool = action;
      syncCanvasControls();
      return;
    }
    if (action === 'toggle-edges') {
      state.edgesVisible = !state.edgesVisible;
      syncCanvasControls();
      persist();
      return;
    }
    if (action === 'toggle-minimap') {
      state.minimapCollapsed = !state.minimapCollapsed;
      syncCanvasControls();
      renderMinimap();
      persist();
      return;
    }
    if (action === 'undo') return undo();
    if (action === 'redo') return redo();
    if (action === 'search') return openSearch();
  }

  function recognizeComposerMode() {
    const prompt = composerPrompt.value.toLowerCase();
    const imageCount = composerFiles.filter((item) => item.kind === 'image').length;
    const hasVideo = composerFiles.some((item) => item.kind === 'video') || Boolean(document.querySelector('#sourceVideo')?.files[0]);
    let mode = 'text';
    if (hasVideo && /续写|延续|接着|continue/.test(prompt)) mode = 'continue';
    else if (/视频编辑|修改视频|视频转视频|video\s*to\s*video/.test(prompt)) mode = 'edit';
    else if (imageCount >= 3 || /智能多帧|多帧生成|关键帧序列/.test(prompt)) mode = 'multiframe';
    else if (imageCount >= 2 || /首尾帧|起始帧|结束帧/.test(prompt)) mode = 'frames';
    else if (imageCount === 1 || /参考图|图生视频|根据图片/.test(prompt)) mode = 'image';
    else if (composerFiles.length) mode = 'reference';
    if (setComposerMode(mode)) showToast(`已识别为${composerModes[mode]?.label || '视频生成'}`);
  }

  async function translateComposerPrompt(button) {
    const prompt = composerPrompt.value.trim();
    if (!prompt) return showToast('请先输入需要翻译的视频提示词');
    let approved = true;
    if (typeof confirmAction === 'function') approved = await confirmAction('翻译会调用已配置的文本模型，并记录本次模型用量。确认继续吗？', { title: '翻译提示词', confirmLabel: '开始翻译' });
    if (!approved) return;
    const oldText = button.textContent;
    button.disabled = true;
    button.textContent = '翻译中';
    try {
      const data = await getJSON('/api/llm/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, system: '把用户给出的中文视频生成提示词完整翻译成专业英文。保持镜头、动作、人物、场景、光线、风格和禁止项，不解释，只输出译文。', temperature: 0.2, max_tokens: 4096 }) });
      setComposerPromptText(String(data.output || '').trim());
      composerPrompt.dispatchEvent(new Event('input', { bubbles: true }));
      showToast('提示词已翻译为英文');
    } catch (error) {
      showToast(error.message || '翻译失败');
    } finally {
      button.disabled = false;
      button.textContent = oldText;
    }
  }

  async function enhanceComposerPrompt(button) {
    const prompt = composerPrompt.value.trim();
    if (!prompt) return showToast('请先输入需要增强的视频提示词');
    const modeLabel = composerModes[state.composerMode]?.label || '视频生成';
    let approved = true;
    if (typeof confirmAction === 'function') approved = await confirmAction('提示词增强会调用已配置的文本模型，并记录本次模型用量。确认继续吗？', { title: '提示词增强', confirmLabel: '开始增强' });
    if (!approved) return;
    const oldText = button.textContent;
    button.disabled = true;
    button.textContent = '增强中';
    try {
      const negative = composerNegativePrompt?.value.trim() || '';
      const system = `你是专业影视提示词工程师。把用户输入改写为可直接用于${modeLabel}的中文生成提示词。保留原意，不新增品牌、人物身份或剧情事实；补齐主体、动作、环境、镜头景别、运镜、光线、材质、节奏和防穿模约束；只输出最终提示词，不解释。${negative ? `需要规避：${negative}` : ''}`;
      const data = await getJSON('/api/llm/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, system, temperature: 0.35, max_tokens: 4096 }) });
      setComposerPromptText(String(data.output || '').trim());
      composerPrompt.dispatchEvent(new Event('input', { bubbles: true }));
      showToast('提示词增强完成');
    } catch (error) {
      showToast(error.message || '提示词增强失败');
    } finally {
      button.disabled = false;
      button.textContent = oldText;
    }
  }

  function handleComposerAction(action, button) {
    if (action === 'upload') {
      if (state.composerMode === 'text') return showToast('文生视频只使用文字；如需素材请切换生成模式');
      return chooseComposerFile(['edit', 'continue'].includes(state.composerMode) ? 'video' : state.composerMode === 'reference' ? '' : 'image');
    }
    if (action === 'recognize') return recognizeComposerMode();
    if (action === 'translate') return translateComposerPrompt(button);
    if (action === 'enhance') return enhanceComposerPrompt(button);
    if (action === 'expand') {
      state.composerExpanded = !state.composerExpanded;
      composer.classList.toggle('expanded', state.composerExpanded);
      if (composerAdvanced) composerAdvanced.hidden = !state.composerExpanded;
      button.setAttribute('aria-label', state.composerExpanded ? '收起生成面板' : '展开生成面板');
      renderNodes();
      persist();
    }
    if (action === 'close') return selectNode('');
  }

  async function runVideoPostprocess(job, action, options = {}) {
    if (!job.url) return showToast('视频尚未生成完成');
    const { skipConfirm = false, ...payloadOptions } = options;
    const labels = { upscale: '本地超分', remove_subtitles: '移除字幕轨', clip: '视频剪辑', extract_audio: '分离音频' };
    const label = labels[action] || '视频处理';
    let approved = true;
    if (!skipConfirm && typeof confirmAction === 'function') {
      const notice = action === 'remove_subtitles' ? '该操作会移除视频中的独立字幕轨；已经烧录进画面的硬字幕仍需要修复模型处理。' : `${label}会在本机使用 FFmpeg 处理，不扣积分，但会占用服务器 CPU 与磁盘。`;
      approved = await confirmAction(notice, { title: label, confirmLabel: '开始处理' });
    }
    if (!approved) return;
    showToast(`${label}处理中，请勿关闭页面`);
    try {
      const data = await getJSON('/api/video/postprocess', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, url: job.url, ...payloadOptions }) });
      const localJob = {
        clientId: uid('local-result'),
        id: data.asset?.id || uid('asset'),
        prompt: job.prompt || label,
        status: 'succeeded',
        provider: 'local-ffmpeg',
        model: data.label || label,
        url: data.url,
        spec: action === 'extract_audio' ? '本地 MP3 音频' : '本地 MP4 处理结果',
        mediaKind: action === 'extract_audio' ? 'audio' : 'video',
        canvasNodeId: job.canvasNodeId || '',
        storyboardId: job.storyboardId || job.request?.storyboard_id || '',
        storyShotId: job.storyShotId || job.request?.shot_id || '',
        shotNumber: jobShotNumber(job),
        episodeNumber: jobEpisodeNumber(job),
        shotTitle: job.shotTitle || job.request?.shot_title || '',
        canvasMode: job.canvasMode || '',
        estimatedCredits: 0,
        chargedCredits: 0,
      };
      jobs = [...currentJobs(), localJob];
      ensureIndependentOutputPosition(localJob);
      renderJobs();
      openUnifiedVideoJob(localJob);
      showToast(`${label}完成，结果已放到画布`);
      return localJob;
    } catch (error) {
      showToast(error.message || `${label}失败`);
      throw error;
    }
  }

  function currentDialogJob() {
    return currentJobs().find((job) => String(job.clientId) === dialogJobClientId) || null;
  }

  function setVideoDialogStatus(message, tone = '') {
    if (!videoDialogStatus) return;
    videoDialogStatus.textContent = publicVideoErrorMessage(message);
    videoDialogStatus.classList.toggle('success', tone === 'success');
    videoDialogStatus.classList.toggle('error', tone === 'error');
  }

  function selectedWanVideoEditModel() {
    const value = String(videoEditModel?.value || '');
    if (!value.startsWith('wan:')) return null;
    const modelId = value.slice(4);
    return wanVideoEditModels().find((model) => String(model.id || '') === modelId) || wanVideoEditModels()[0] || null;
  }

  function populateVideoEditModels(job) {
    if (!videoEditModel) return;
    const previous = String(videoEditModel.value || '');
    const options = [];
    if (hasH3CloudEditModel()) options.push({ value: 'h3-cloud-edit', label: 'MiniMax H3 · 云端视频编辑 / 2K' });
    for (const model of wanVideoEditModels()) options.push({ value: `wan:${model.id}`, label: `${model.name || model.model || 'Wan 2.7'} · 通用云编辑 / 720P` });
    if (hasComfyVideoEditModel()) options.push({ value: 'comfyui-local', label: '本地 ComfyUI · video_to_video' });
    if (!options.length) options.push({ value: 'unavailable', label: '暂无可用视频编辑模型' });
    videoEditModel.innerHTML = options.map((item) => `<option value="${safe(item.value)}">${safe(item.label)}</option>`).join('');
    if (options.some((item) => item.value === previous)) videoEditModel.value = previous;
    else if (h3CloudEditAvailability(job).available) videoEditModel.value = 'h3-cloud-edit';
    else if (wanEditAvailability(job).available && options.some((item) => item.value.startsWith('wan:'))) videoEditModel.value = options.find((item) => item.value.startsWith('wan:')).value;
    else if (options.some((item) => item.value === 'comfyui-local')) videoEditModel.value = 'comfyui-local';
    if (wanEditDuration) wanEditDuration.value = String(wanDurationForJob(job));
    if (wanEditResolution) wanEditResolution.value = '720P';
    if (wanEditReferenceJobs) wanEditReferenceJobs.value = '';
  }

  function updateVideoEditRouteUI(job) {
    if (!job) return;
    const choice = String(videoEditModel?.value || 'unavailable');
    const h3Selected = choice === 'h3-cloud-edit';
    const wanSelected = choice.startsWith('wan:');
    const comfySelected = choice === 'comfyui-local';
    const estimate = wanSelected
      ? wanVideoCreditValue(Number(wanEditDuration?.value || wanDurationForJob(job)))
      : videoCreditValue(jobDuration(job) || 5, h3Selected ? '2K' : job.request?.resolution || '768P');
    const wanAvailability = wanEditAvailability(job);
    const h3Availability = h3CloudEditAvailability(job);
    const available = h3Selected ? h3Availability.available : wanSelected ? wanAvailability.available : comfySelected ? hasComfyVideoEditModel() : false;
    if (wanEditOptions) wanEditOptions.hidden = !wanSelected;
    if (videoEditStrengthField) videoEditStrengthField.hidden = h3Selected || wanSelected;
    if (videoEditAudioField) videoEditAudioField.hidden = h3Selected || wanSelected;
    if (videoEditPrompt) {
      videoEditPrompt.maxLength = wanSelected ? 5000 : 7000;
      videoEditPrompt.placeholder = wanSelected ? '描述要基于当前公网云视频执行的画面修改，最多 5000 字。' : h3Selected ? '描述要基于当前成片执行的修改；H3 云端会输出 2K。' : '描述需要修改的动作、画面、风格或镜头。';
    }
    if (videoEditProviderHint) {
      videoEditProviderHint.textContent = wanSelected ? 'Wan 2.7 通用云编辑：源视频由服务端按 source_job_id 读取' : h3Selected ? 'H3 云端编辑：使用本账号服务端保存的成片，输出 2K' : comfySelected ? '本地 ComfyUI 工作流' : '没有可用编辑模型';
    }
    if (videoEditSubmit) {
      videoEditSubmit.textContent = wanSelected ? `使用 Wan 2.7 编辑 · 预计 ${formatCredits(estimate)} 积分` : h3Selected ? `使用 H3 编辑并生成 2K · 预计 ${formatCredits(estimate)} 积分` : comfySelected ? '提交到本地 ComfyUI' : '暂无可用模型';
      videoEditSubmit.disabled = !job.url || !available;
    }
    if (videoEditComfySubmit) {
      videoEditComfySubmit.hidden = comfySelected || !hasComfyVideoEditModel();
      videoEditComfySubmit.disabled = !job.url || !hasComfyVideoEditModel();
    }
    const message = h3Selected
      ? available
        ? `H3 将编辑这个账号已有的公网成片并固定输出 2K，预计 ${formatCredits(estimate)} 积分。源地址只由服务端读取。`
        : h3Availability.reason
      : wanSelected
        ? available
          ? `Wan 2.7 将编辑这个已完成的公网云视频，固定提交 720P，预计 ${formatCredits(estimate)} 积分。不会把 API Key 或本地媒体放进浏览器请求。`
          : wanAvailability.reason
        : comfySelected
          ? '本地上传和本地媒体只会交给 ComfyUI，不会伪装成 Wan 云端任务。'
          : '尚未连接可执行的视频编辑模型。';
    setVideoDialogStatus(message, available ? '' : 'error');
  }

  function closeVideoDialog() {
    videoDialogPlayer?.pause();
    audioDialogPlayer?.pause();
    videoDialog?.close();
  }

  function openVideoDialog(job) {
    if (!videoDialog || !job) return;
    dialogJobClientId = String(job.clientId || '');
    const audio = job.mediaKind === 'audio' || /audio\/|\.mp3(?:$|\?)/i.test(String(job.url || ''));
    videoDialogTitle.textContent = publicVideoJobModelName(job) || (audio ? '音频处理结果' : '视频预览与处理');
    updateVideoDialogMetadata(job);
    videoDialogPrompt.textContent = job.prompt || '暂无提示词';
    videoDialogPlayer.hidden = audio;
    audioDialogPlayer.hidden = !audio;
    videoDialogPlayer.removeAttribute('src');
    audioDialogPlayer.removeAttribute('src');
    if (job.url) {
      (audio ? audioDialogPlayer : videoDialogPlayer).src = audio ? job.url : jobPlaybackUrl(job);
      (audio ? audioDialogPlayer : videoDialogPlayer).load();
    }
    for (const button of videoDialog.querySelectorAll('[data-video-dialog-action]:not([data-video-dialog-action="close"])')) {
      button.disabled = !job.url || (audio && !['preview', 'download'].includes(button.dataset.videoDialogAction));
    }
    const cloudEditAvailable = canRegenerate2K(job);
    const regenerateButton = videoDialog.querySelector('[data-video-dialog-action="regenerate-2k"]');
    if (regenerateButton) {
      regenerateButton.hidden = !cloudEditAvailable;
      regenerateButton.disabled = !cloudEditAvailable;
    }
    clipPanel.hidden = true;
    advancedPanel.hidden = true;
    if (clipStart) clipStart.value = '0';
    const durationMatch = String(job.spec || '').match(/(\d+(?:\.\d+)?)s\b/i);
    if (clipEnd) clipEnd.value = String(Math.max(1, Number(durationMatch?.[1]) || Number(document.querySelector('#duration')?.value || 5)));
    if (videoEditPrompt) {
      videoEditPrompt.value = job.prompt || '';
    }
    if (videoEditPreserveAudio) {
      const requestedPreserveAudio = job.request?.preserve_audio ?? job.request?.keep_original_sound;
      videoEditPreserveAudio.checked = requestedPreserveAudio === undefined ? true : Boolean(requestedPreserveAudio);
    }
    populateVideoEditModels(job);
    updateVideoEditRouteUI(job);
    if (!videoDialog.open) videoDialog.showModal();
  }

  function updateVideoDialogMetadata(job) {
    videoDialogMeta.textContent = [`第 ${jobEpisodeNumber(job)} 集`, `分镜 ${String(jobShotNumber(job)).padStart(2, '0')}`,
      job.provider || '未知来源', canvasVideoJobSpec(job), job.dreaminaUpscaleStatus ? creatorStatusText(job) : ''].filter(Boolean).join(' · ');
  }

  function refreshOpenDreaminaVideoDialog(job) {
    if (!videoDialog?.open || String(job.clientId || '') !== dialogJobClientId || !job.dreaminaUpscaleStatus || !job.url) return;
    updateVideoDialogMetadata(job);
    const source = jobPlaybackUrl(job);
    if (source === videoDialogPlayer.getAttribute('src')) return;
    videoDialogPlayer.src = source;
  }

  function videoDownloadSource(job, filename) {
    const localJobId = String(job.localJobId || '');
    const savedOriginal = String(job.dreaminaOriginalUrl || '');
    if (dreaminaOriginalPlayable(job) && /^\/data\/generated-media\/scheduler_sched_[a-f0-9]{40}\.mp4$/.test(savedOriginal)) {
      return savedOriginal;
    }
    return localJobId
      ? '/api/video/download/' + encodeURIComponent(localJobId) + '?filename=' + encodeURIComponent(filename)
      : job.url;
  }

  function downloadDialogJob(job) {
    if (!job?.url) return showToast('文件尚未生成完成');
    const filename = videoDownloadFilename(job);
    const link = document.createElement('a');
    link.href = videoDownloadSource(job, filename);
    link.download = filename;
    link.target = '_blank';
    link.rel = 'noopener';
    link.click();
    showToast('正在下载：' + filename);
  }

  const VIDEO_DOWNLOAD_EXTENSIONS = {
    'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
    'video/x-m4v': '.m4v', 'video/x-matroska': '.mkv', 'video/x-msvideo': '.avi',
    'video/mpeg': '.mpeg', 'video/ogg': '.ogv', 'video/mp2t': '.ts',
  };
  const BATCH_DOWNLOAD_CONCURRENCY = 3;
  let batchDownloadEntries = [];
  let batchDownloadTransfer = null;

  function videoDownloadEntry(node) {
    const job = node.job;
    if (job) {
      if (!job.url || job.mediaKind === 'audio' || videoGenerationStatusOnly(job)) return null;
      const filename = videoDownloadFilename(job);
      return { filename, source: videoDownloadSource(job, filename) };
    }
    if (nodeMediaKind(node) !== 'video' || !node.url) return null;
    const extension = VIDEO_DOWNLOAD_EXTENSIONS[String(node.mimeType || '').toLowerCase()]
      || String(node.url).match(/(\.(?:mp4|mov|webm|m4v|mkv|avi|mpeg|ogv|ts))(?:[?#]|$)/i)?.[1].toLowerCase()
      || '.mp4';
    const base = safeDownloadName(node.title || node.name).replace(/\.(?:mp4|mov|webm|m4v|mkv|avi|mpeg|ogv|ts)$/i, '');
    return { filename: (base || '视频') + extension, source: node.url };
  }

  function availableVideoFilename(filename, occupied) {
    const dot = filename.lastIndexOf('.');
    const extension = filename.slice(dot);
    const original = filename.slice(0, dot);
    const base = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[. ]|$)/i.test(original) ? '视频 ' + original : original;
    let name = base + extension;
    let occurrence = 1;
    while (occupied.has(name.normalize('NFC').toLowerCase())) {
      occurrence += 1;
      name = base + ' (' + occurrence + ')' + extension;
    }
    return name;
  }

  function selectedVideoDownloads(nodes) {
    const selectedIds = new Set(state.selectedIds);
    const names = new Set();
    const entries = [];
    let selected = 0;
    for (const node of nodes) {
      if (!selectedIds.has(node.id) && !(node.replacesPromptId && selectedIds.has(node.replacesPromptId))) continue;
      selected += 1;
      const entry = videoDownloadEntry(node);
      if (!entry?.source) continue;
      let url;
      try { url = new URL(entry.source, window.location.href); }
      catch (_) { continue; }
      if (!['http:', 'https:', 'blob:'].includes(url.protocol) || url.username || url.password) continue;
      const filename = availableVideoFilename(entry.filename, names);
      names.add(filename.normalize('NFC').toLowerCase());
      entries.push({
        ...entry, label: filename, nativeDownload: url.origin === window.location.origin,
      });
    }
    return { entries, skipped: selected - entries.length };
  }

  function renderBatchDownloadEntries(entries) {
    batchDownloadEntries = entries;
    batchDownloadFiles.replaceChildren();
    for (const entry of entries) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = entry.source;
      link.download = entry.label;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = entry.label;
      item.append(link);
      batchDownloadFiles.append(item);
    }
    batchDownloadBrowser.hidden = !entries.some(entry => entry.nativeDownload);
    batchDownloadSave.hidden = !entries.length || typeof window.showDirectoryPicker !== 'function';
  }

  function openBatchDownload() {
    if (!batchDownloadDialog || batchDownloadDialog.open || batchDownloadTransfer) return;
    const { entries, skipped } = selectedVideoDownloads(visualNodes());
    if (!entries.length) return showToast('选中的卡片没有可下载的视频');
    renderBatchDownloadEntries(entries);
    batchDownloadSummary.textContent = '可下载 ' + entries.length + ' 个视频' +
      (skipped ? '，另有 ' + skipped + ' 张卡片无可下载视频。' : '。');
    batchDownloadDialog.showModal();
  }

  function setBatchDownloadBusy(busy) {
    batchDownloadSave.disabled = busy;
    batchDownloadBrowser.disabled = busy;
    batchDownloadClose.textContent = busy ? '取消下载' : '关闭';
  }

  async function saveBatchDownloadEntry(directory, entry, occupied, signal) {
    const response = await fetch(entry.source, { signal, credentials: 'same-origin', cache: 'no-store' });
    const mime = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
    try {
      signal.throwIfAborted();
      if (!canvasAccountIsActive()) throw new Error('账号已切换');
      if (!response.ok || !response.body || !(mime.startsWith('video/') || mime === 'application/octet-stream')) {
        throw new Error('视频文件不可下载');
      }
      const extension = VIDEO_DOWNLOAD_EXTENSIONS[mime];
      const filename = extension ? entry.filename.replace(/\.[^.]+$/, extension) : entry.filename;
      let name = availableVideoFilename(filename, occupied);
      for (;;) {
        signal.throwIfAborted();
        // Reserve the response filename before a parallel download can choose it.
        occupied.add(name.normalize('NFC').toLowerCase());
        try {
          await directory.getFileHandle(name);
        } catch (error) {
          if (error.name === 'NotFoundError') break;
          if (error.name !== 'TypeMismatchError') throw error;
        }
        name = availableVideoFilename(filename, occupied);
      }
      signal.throwIfAborted();
      if (!canvasAccountIsActive()) throw new Error('账号已切换');
      const file = await directory.getFileHandle(name, { create: true });
      try {
        signal.throwIfAborted();
        const writer = await file.createWritable();
        await response.body.pipeTo(writer, { signal });
      } catch (error) {
        // Writable streams commit only on close. Remove the empty file we just
        // created if saving fails, without touching a file replaced meanwhile.
        try {
          const current = await directory.getFileHandle(name);
          if (await current.isSameEntry(file) && (await current.getFile()).size === 0) {
            await directory.removeEntry(name);
            occupied.delete(name.normalize('NFC').toLowerCase());
          }
        } catch (_) {}
        throw error;
      }
    } finally {
      if (response.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
    }
  }

  async function saveBatchDownload() {
    if (batchDownloadTransfer || !batchDownloadEntries.length || !canvasAccountIsActive()) return;
    const entries = batchDownloadEntries;
    const controller = new AbortController();
    const { signal } = controller;
    batchDownloadTransfer = controller;
    setBatchDownloadBusy(true);
    try {
      const directory = await window.showDirectoryPicker({ mode: 'readwrite' });
      signal.throwIfAborted();
      const occupied = new Set();
      for await (const name of directory.keys()) occupied.add(name.normalize('NFC').toLowerCase());
      const saved = new Set();
      let nextIndex = 0;
      const showProgress = () => {
        batchDownloadSummary.textContent = '已保存 ' + saved.size + ' / ' + entries.length + ' 个视频。';
      };
      async function downloadNext() {
        while (!signal.aborted && canvasAccountIsActive() && nextIndex < entries.length) {
          const index = nextIndex++;
          try {
            await saveBatchDownloadEntry(directory, entries[index], occupied, signal);
            saved.add(index);
            showProgress();
          } catch (_) {
            // Leave this entry available for retry.
          }
        }
      }
      showProgress();
      await Promise.all(Array.from({ length: Math.min(BATCH_DOWNLOAD_CONCURRENCY, entries.length) }, downloadNext));
      const remaining = entries.filter((entry, index) => !saved.has(index));
      renderBatchDownloadEntries(remaining);
      batchDownloadSummary.textContent = (signal.aborted ? '下载已取消。' : '') +
        '已保存 ' + saved.size + ' / ' + entries.length + ' 个视频' +
        (remaining.length ? '，' + remaining.length + ' 个未保存。' : '。');
    } catch (error) {
      if (error.name !== 'AbortError') {
        batchDownloadSummary.textContent = '无法保存到此文件夹，可重选文件夹或使用浏览器下载。';
      }
    } finally {
      batchDownloadTransfer = null;
      setBatchDownloadBusy(false);
    }
  }

  function startBrowserBatchDownload() {
    if (batchDownloadTransfer || !canvasAccountIsActive()) return;
    let started = 0;
    [...batchDownloadFiles.querySelectorAll('a')].forEach((link, index) => {
      if (batchDownloadEntries[index]?.nativeDownload) {
        link.click();
        started += 1;
      }
    });
    batchDownloadSummary.textContent = '已请求下载 ' + started + ' 个视频。如浏览器询问，请允许下载多个文件。' +
      (started < batchDownloadEntries.length ? '其余文件可点下方链接下载。' : '');
  }

  function cancelOrCloseBatchDownload() {
    if (batchDownloadTransfer) batchDownloadTransfer.abort();
    else batchDownloadDialog.close();
  }

  function formatMediaTime(value) {
    const seconds = Math.max(0, Number(value || 0));
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  }

  function jobFromCardControl(control) {
    const card = control?.closest('.canvas-node[data-type="output"]');
    return card ? currentJobs().find((item) => `job:${item.clientId}` === card.dataset.nodeId) || null : null;
  }

  function updateCardPlayer(card, video) {
    if (!card || !video) return;
    card.classList.toggle('is-playing', !video.paused);
    card.querySelector('.canvas-output-media')?.classList.toggle('playing', !video.paused);
    const time = card.querySelector('[data-card-time]');
    if (time) time.textContent = `${formatMediaTime(video.currentTime)} / ${formatMediaTime(video.duration)}`;
  }

  function toggleCardVideo(control) {
    const card = control.closest('.canvas-node[data-type="output"]');
    const video = card?.querySelector('.canvas-output-video');
    if (!video) return;
    if (video.paused) {
      if (video.muted || video.volume === 0) {
        video.volume = .7;
        video.muted = false;
        const volume = card.querySelector('[data-card-volume]');
        if (volume) volume.value = '0.7';
      }
      video.play().catch((error) => showToast(error.message || '视频播放失败'));
    }
    else video.pause();
    updateCardPlayer(card, video);
  }

  async function captureCardFrame(control, position, targetRole = '') {
    const job = jobFromCardControl(control);
    const card = control.closest('.canvas-node[data-type="output"]');
    const video = card?.querySelector('.canvas-output-video');
    if (!job?.url || !video) return showToast('视频尚未生成完成');
    const buttons = [...card.querySelectorAll('[data-capture-frame]')];
    buttons.forEach((button) => { button.disabled = true; });
    showToast(`正在截取${position === 'first' ? '首帧' : position === 'last' ? '尾帧' : '当前帧'}…`);
    try {
      const data = await getJSON('/api/video/postprocess', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'capture_frame', url: job.url, position, timestamp_seconds: video.currentTime || 0 }),
      });
      if (typeof loadReferences === 'function') await loadReferences();
      let reference = data.reference || null;
      try {
        const id = String(data.reference?.id || '');
        reference = references.find((item) => String(item.id) === id) || reference;
      } catch (_) {}
      const role = targetRole || (position === 'last' ? 'end' : 'start');
      if (reference && typeof setReferenceRole === 'function') setReferenceRole(reference, role);
      if (reference) {
        const capturedNode = await addCanvasAssetNode({
          ...reference,
          reference_id: reference.id,
          nodeType: 'output',
          media_type: 'image',
          origin: 'captured-frame',
          name: `${outputDisplayName(job)} · ${position === 'last' ? '尾帧' : position === 'current' ? '当前帧' : '首帧'}`,
        }, { mapToComposer: false, focus: false });
        const item = addComposerDescriptor({
          ...reference,
          kind: 'image',
          referenceId: reference.id,
          assetId: reference.asset_id,
          providerFileId: reference.provider_file_id,
          sourceNodeId: capturedNode?.id || '',
          role,
        });
        bindComposerItemToPrompt(item);
        syncComposerFramesForMode(state.composerMode);
      }
      renderNodes();
      renderComposerAssets();
      card.querySelector('.canvas-shot-menu')?.setAttribute('hidden', '');
      showToast(`截图完成，已设为${role === 'start' ? '起始帧' : '结束帧'}`);
    } catch (error) {
      showToast(error.message || '视频截图失败');
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  function versionsForJob(job) {
    if (!job) return [];
    const sourceId = String(job.canvasNodeId || '');
    const matches = currentJobs().filter((item) => item.url && item.mediaKind !== 'audio' && (sourceId ? String(item.canvasNodeId || '') === sourceId : String(item.clientId) === String(job.clientId)));
    return matches.sort((a, b) => String(a.clientId).localeCompare(String(b.clientId)));
  }

  function closeVersionDialog() {
    versionCompareSelection.clear();
    versionAnchorClientId = '';
    if (versionCompareStage) {
      versionCompareStage.hidden = true;
      versionCompareStage.innerHTML = '';
    }
    versionDialog?.close();
  }

  function renderVersionDialog() {
    if (!versionDialog || !versionList) return;
    const anchor = currentJobs().find((item) => String(item.clientId) === versionAnchorClientId);
    const versions = versionsForJob(anchor);
    versionDialogTitle.textContent = anchor?.model || '候选版本';
    versionDialogMeta.textContent = `${versions.length} 个生成结果 · 最多选择两个进行对比`;
    versionCompareButton.disabled = versionCompareSelection.size !== 2;
    versionList.innerHTML = versions.map((job, index) => {
      const checked = versionCompareSelection.has(String(job.clientId));
      const charged = job.chargedCredits ?? job.estimatedCredits;
      return `<article class="canvas-version-card${String(job.clientId) === versionAnchorClientId ? ' current' : ''}"><video controls controlslist="nodownload" playsinline preload="none" src="${safe(jobPlaybackUrl(job))}"></video><div class="canvas-version-card-body"><div class="canvas-version-card-head"><strong>版本 ${index + 1}</strong><label><input type="checkbox" data-version-select="${safe(job.clientId)}" ${checked ? 'checked' : ''}> 对比</label></div><div class="canvas-version-card-meta"><span>${safe(canvasVideoJobSpec(job, publicVideoJobModelName(job) || '视频结果'))}</span><span>${charged === undefined ? '' : `生成花费 ${formatCredits(charged)} 积分`}</span></div><div class="canvas-version-card-actions"><button type="button" data-version-open="${safe(job.clientId)}">打开操作</button><button type="button" data-version-reuse="${safe(job.clientId)}">用于重新生成</button></div></div></article>`;
    }).join('') || '<p class="canvas-help">当前任务还没有可用的视频版本。</p>';
  }

  function openVersionDialog(job) {
    if (!job || !versionDialog) return;
    versionAnchorClientId = String(job.clientId || '');
    versionCompareSelection.clear();
    versionCompareStage.hidden = true;
    versionCompareStage.innerHTML = '';
    renderVersionDialog();
    if (!versionDialog.open) versionDialog.showModal();
  }

  function renderVersionCompare() {
    if (!versionCompareStage) return;
    const selected = [...versionCompareSelection].map((id) => currentJobs().find((job) => String(job.clientId) === id)).filter(Boolean);
    if (selected.length !== 2) return;
    versionCompareStage.hidden = false;
    versionCompareStage.innerHTML = `<div class="canvas-version-compare-head"><strong>双版本对比</strong><label><input type="checkbox" data-version-sync checked> 同步播放</label><button type="button" data-version-action="close-compare">收起对比</button></div><div class="canvas-version-compare-grid">${selected.map((job, index) => `<section><span>版本 ${index + 1}</span><video controls controlslist="nodownload" playsinline preload="none" src="${safe(jobPlaybackUrl(job))}"></video><small>${safe(canvasVideoJobSpec(job))}</small></section>`).join('')}</div>`;
    const players = [...versionCompareStage.querySelectorAll('video')];
    const syncEnabled = () => Boolean(versionCompareStage.querySelector('[data-version-sync]')?.checked);
    players.forEach((player, index) => {
      const peer = players[1 - index];
      player.addEventListener('play', () => { if (syncEnabled() && peer.paused) { peer.currentTime = player.currentTime; peer.play().catch(() => {}); } });
      player.addEventListener('pause', () => { if (syncEnabled() && !peer.paused) peer.pause(); });
      player.addEventListener('seeking', () => { if (syncEnabled() && Math.abs(peer.currentTime - player.currentTime) > .08) peer.currentTime = player.currentTime; });
    });
  }

  function reuseJob(job) {
    if (!job) return;
    let source = state.nodes.find((node) => node.id === job.canvasNodeId && node.type === 'prompt');
    if (!source) {
      source = promptNode(promptNodes().length, job.prompt || '');
      state.nodes.push(source);
    }
    source.prompt = job.prompt || source.prompt || '';
    const mode = job.canvasMode || job.request?.canvas_mode || ({ t2v: 'text', i2v: 'image', firstlast: 'frames', multiframe: 'multiframe', ref2v: 'reference', video_edit: 'edit', clip2v: 'continue' }[job.generateType || job.request?.generate_type] || 'reference');
    const savedSettings = { ...(job.request || {}), ...(job.settings || {}) };
    const modelId = job.modelId || savedSettings.model_id || canvasSeedanceModelId(savedSettings.provider_model || job.model) || source.settings?.modelId || H3_VIDEO_MODEL_ID;
    source.settings = normalizePromptSettings({ ...source.settings, modelId, mode,
      ...(savedSettings.duration != null ? { duration: savedSettings.duration, durationSource: 'manual' } : {}),
      ...(savedSettings.resolution ? { resolution: savedSettings.resolution, resolutionSource: 'manual' } : {}),
      ...(savedSettings.ratio ? { ratio: savedSettings.ratio, ratioSource: 'manual' } : {}),
    }, source.prompt, source.mediaRefs);
    selectNode(source.id);
    hydrateComposerFromNode(source);
    persist();
    focusNode(source.id);
    setComposerPromptText(source.prompt);
    state.composerExpanded = true;
    composer.classList.add('expanded');
    composerAdvanced.hidden = false;
    closeVersionDialog();
    showToast('已恢复这个版本的提示词和生成模式，可调整后重新生成');
  }

  async function runDialogPostprocess(action, payload = {}) {
    const job = currentDialogJob();
    if (!job) return setVideoDialogStatus('没有找到当前任务，请重新打开卡片。', 'error');
    const label = { upscale: '本地超分', remove_subtitles: '移除字幕轨', clip: '视频剪辑', extract_audio: '分离音频' }[action] || '视频处理';
    const buttons = [...videoDialog.querySelectorAll('button')];
    buttons.forEach((button) => { button.disabled = true; });
    setVideoDialogStatus(`${label}处理中，请保持页面打开。`);
    try {
      const result = await runVideoPostprocess(job, action, { ...payload, skipConfirm: true });
      if (result) openVideoDialog(result);
      setVideoDialogStatus(`${label}完成，新结果已放到画布。`, 'success');
    } catch (error) {
      setVideoDialogStatus(error.message || `${label}失败`, 'error');
    } finally {
      const active = currentDialogJob();
      const audio = active?.mediaKind === 'audio';
      for (const button of buttons) {
        const actionName = button.dataset.videoDialogAction;
        button.disabled = !active?.url || (audio && actionName && !['close', 'preview', 'download'].includes(actionName));
      }
    }
  }

  async function regenerate2K(job, options = {}) {
    const promptOverride = String(options.prompt || '').trim();
    const editMode = ['video_to_video', 'video_continue'].includes(String(options.mode || '')) ? String(options.mode) : '';
    const availability = editMode ? h3CloudEditAvailability(job) : { available: canRegenerate2K(job), reason: '' };
    if (!availability.available) {
      const message = editMode
        ? availability.reason || '该视频当前不能使用 H3 云端编辑。'
        : 'H3 2K 再生成仅支持当前账号 7 天内完成的 MiniMax-H3 768P 原始任务。';
      if (videoDialog?.open) setVideoDialogStatus(message, 'error'); else showToast(message);
      return;
    }
    const sourceJobId = String(job.localJobId || '');
    const duration = jobDuration(job) || 5;
    const estimate = videoCreditValue(duration, '2K');
    const requestMode = editMode || 'regenerate_2k';
    const actionLabel = editMode === 'video_continue' ? 'H3 云端视频续写' : editMode === 'video_to_video' ? 'H3 云端视频编辑' : 'H3 2K 再生成';
    let approved = true;
    if (typeof confirmAction === 'function') {
      approved = await confirmAction(editMode
        ? `将使用 H3 编辑当前账号服务端保存的公网成片并输出 2K，预计 ${formatCredits(estimate)} 积分。浏览器不会提交任意视频地址。`
        : `将基于这个 H3 768P 原始任务重新生成 2K 版本，预计 ${formatCredits(estimate)} 积分。该能力只接受 7 天内属于当前账号的原任务。`, { title: `确认${actionLabel}`, confirmLabel: `开始${actionLabel}` });
    }
    if (!approved) return;
    regenerating2KSources.add(sourceJobId);
    renderNodes();
    if (videoDialog?.open) setVideoDialogStatus(`正在提交${actionLabel}任务…`);
    else showToast(`正在提交${actionLabel}任务…`);
    try {
      const body = {
        project_id: projectKey,
        canvas_client_node_id: job.canvasNodeId || undefined,
        storyboard_id: job.storyboardId || job.request?.storyboard_id || undefined,
        shot_id: job.storyShotId || job.request?.shot_id || undefined,
        shot_number: jobShotNumber(job),
        episode_number: jobEpisodeNumber(job),
        shot_title: job.shotTitle || job.request?.shot_title || undefined,
      };
      if (editMode) body.source_job_id = sourceJobId;
      else body.source_task_id = sourceJobId;
      if (promptOverride) body.prompt = promptOverride;
      body.mode = requestMode;
      const data = await getJSON('/api/video/regenerate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const taskId = String(data.task_id || data.prompt_id || '').trim();
      if (!taskId) throw new Error(`${actionLabel}接口没有返回任务编号`);
      const rawStatus = String(data.status || 'queued').toLowerCase();
      const status = ['pending', 'submitted', 'processing'].includes(rawStatus) ? 'queued' : rawStatus;
      const reservedCredits = Number(data.reserved_credits ?? data.required_credits ?? estimate);
      const committed = data.reservation_status === 'committed';
      const chargedCredits = Number(data.charged_credits);
      const regenerated = {
        clientId: uid(editMode ? 'h3-edit' : 'regen-2k'),
        id: taskId,
        localJobId: String(data.local_job_id || ''),
        prompt: promptOverride || job.prompt || '',
        status,
        provider: data.provider || 'metaso',
        model: data.model || 'MiniMax-H3',
        spec: String(job.spec || `MiniMax-H3 / 768P / ${duration}s`).replace(/\b768P\b/i, '2K'),
        canvasNodeId: job.canvasNodeId || '',
        storyboardId: job.storyboardId || job.request?.storyboard_id || '',
        storyShotId: job.storyShotId || job.request?.shot_id || '',
        shotNumber: jobShotNumber(job),
        episodeNumber: jobEpisodeNumber(job),
        shotTitle: job.shotTitle || job.request?.shot_title || '',
        canvasMode: editMode === 'video_continue' ? 'continue' : editMode === 'video_to_video' ? 'edit' : job.canvasMode || job.request?.canvas_mode || '',
        generateType: editMode === 'video_continue' ? 'clip2v' : editMode === 'video_to_video' ? 'video_edit' : job.generateType || job.request?.generate_type || '',
        modelId: job.modelId || job.request?.model_id || '',
        operation: 'video_regeneration',
        sourceJobId,
        sourceTaskId: job.id || '',
        request: { ...(job.request || {}), ...body, operation: 'video_regeneration', resolution: '2K', duration },
        estimatedCredits: Number.isFinite(reservedCredits) ? reservedCredits : estimate,
        chargedCredits: committed && Number.isFinite(chargedCredits) ? chargedCredits : undefined,
        remainingCredits: data.remaining_credits,
        reservationStatus: data.reservation_status || 'reserved',
      };
      jobs = [...currentJobs(), regenerated];
      ensureIndependentOutputPosition(regenerated);
      renderJobs();
      persist();
      openUnifiedVideoJob(regenerated);
      closeVideoDialog();
      showToast(`${actionLabel}任务已创建，完成后会标注实际积分`);
      if (typeof setBusy === 'function') setBusy(true);
      if (!pollTimer) pollTimer = setInterval(pollAll, 3500);
      pollAll();
      return regenerated;
    } catch (error) {
      if (videoDialog?.open) setVideoDialogStatus(error.message || `${actionLabel}提交失败`, 'error');
      else showToast(error.message || `${actionLabel}提交失败`);
      return null;
    } finally {
      regenerating2KSources.delete(sourceJobId);
      renderNodes();
    }
  }

  async function submitWanVideoEdit(job, prompt) {
    const model = selectedWanVideoEditModel();
    const availability = wanEditAvailability(job);
    if (!model) return setVideoDialogStatus('没有找到已连接的 Wan 2.7 云端视频编辑模型。', 'error');
    if (!availability.available) return setVideoDialogStatus(availability.reason, 'error');
    const instruction = String(prompt || '').trim();
    if (!instruction || instruction.length > 5000) return setVideoDialogStatus('Wan 2.7 编辑要求不能为空且不能超过 5000 字。', 'error');
    const duration = Math.round(Number(wanEditDuration?.value || wanDurationForJob(job)));
    if (!Number.isInteger(duration) || duration < 2 || duration > 10) return setVideoDialogStatus('Wan 2.7 输出时长必须是 2–10 秒整数。', 'error');
    let referenceImages = [];
    try {
      referenceImages = parseWanReferenceJobIds(wanEditReferenceJobs?.value || '');
    } catch (error) {
      return setVideoDialogStatus(error.message || '参考图任务 ID 不正确。', 'error');
    }
    const sourceJobId = String(job.localJobId || '');
    const estimate = wanVideoCreditValue(duration);
    let approved = true;
    if (typeof confirmAction === 'function') {
      approved = await confirmAction(`将使用 Wan 2.7 编辑这个已完成的云端视频，输出 720P / ${duration} 秒${referenceImages.length ? ` / ${referenceImages.length} 张已完成图片任务` : ''}，预计 ${formatCredits(estimate)} 积分。提交后不可重复点击；失败按后端结算状态返还。`, { title: '确认 Wan 2.7 云端编辑', confirmLabel: '开始云端编辑' });
    }
    if (!approved) return null;
    editingWanSources.add(sourceJobId);
    updateVideoEditRouteUI(job);
    setVideoDialogStatus('正在安全提交 Wan 2.7 云端编辑任务…');
    try {
      const body = {
        source_job_id: sourceJobId,
        prompt: instruction,
        resolution: '720P',
        duration,
        reference_images: referenceImages,
        project_id: projectKey,
        canvas_client_node_id: job.canvasNodeId || undefined,
        storyboard_id: job.storyboardId || job.request?.storyboard_id || undefined,
        shot_id: job.storyShotId || job.request?.shot_id || undefined,
        shot_number: jobShotNumber(job),
        episode_number: jobEpisodeNumber(job),
        shot_title: job.shotTitle || job.request?.shot_title || undefined,
      };
      const data = await getJSON(WAN_VIDEO_EDIT_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const taskId = String(data.task_id || data.prompt_id || '').trim();
      if (!taskId) throw new Error('Wan 2.7 编辑接口没有返回任务编号');
      const rawStatus = String(data.status || 'pending').toLowerCase();
      const status = { pending: 'queued', submitted: 'queued', processing: 'running', completed: 'succeeded', success: 'succeeded' }[rawStatus] || rawStatus;
      const reservedCredits = Number(data.reserved_credits ?? data.required_credits ?? estimate);
      const committed = data.reservation_status === 'committed';
      const chargedCredits = Number(data.charged_credits);
      const edited = {
        clientId: uid('wan-edit'),
        id: taskId,
        localJobId: String(data.local_job_id || data.job_id || ''),
        prompt: instruction,
        status,
        provider: data.provider || model.provider || 'aliyun-bailian',
        model: data.model || model.name || model.model || 'Wan 2.7 VideoEdit',
        url: String(data.content?.url || data.output?.video_url || data.output?.url || data.video_url || data.output_url || data.result_url || ''),
        spec: `${data.model || model.name || 'Wan 2.7'} / 视频编辑 · 720P / ${duration}s`,
        canvasNodeId: job.canvasNodeId || '',
        storyboardId: job.storyboardId || job.request?.storyboard_id || '',
        storyShotId: job.storyShotId || job.request?.shot_id || '',
        shotNumber: jobShotNumber(job),
        episodeNumber: jobEpisodeNumber(job),
        shotTitle: job.shotTitle || job.request?.shot_title || '',
        canvasMode: 'edit',
        generateType: 'video_edit',
        modelId: String(model.id || ''),
        operation: data.operation || 'video_edit',
        sourceJobId,
        sourceTaskId: job.id || '',
        request: { ...body, operation: 'video_edit', mode: 'video_to_video', model_id: model.id || '' },
        estimatedCredits: Number.isFinite(reservedCredits) ? reservedCredits : estimate,
        chargedCredits: committed && Number.isFinite(chargedCredits) ? chargedCredits : undefined,
        remainingCredits: data.remaining_credits,
        reservationStatus: data.reservation_status || 'reserved',
      };
      jobs = [...currentJobs(), edited];
      ensureIndependentOutputPosition(edited);
      renderJobs();
      persist();
      openUnifiedVideoJob(edited);
      closeVideoDialog();
      showToast(`Wan 2.7 编辑任务已创建，预计 ${formatCredits(estimate)} 积分；完成后会显示实际费用`);
      if (typeof setBusy === 'function') setBusy(true);
      if (!pollTimer) pollTimer = setInterval(pollAll, 3500);
      pollAll();
      return edited;
    } catch (error) {
      setVideoDialogStatus(error.message || 'Wan 2.7 云端编辑提交失败', 'error');
      return null;
    } finally {
      editingWanSources.delete(sourceJobId);
      renderNodes();
      if (videoDialog?.open && currentDialogJob() === job) updateVideoEditRouteUI(job);
    }
  }

  async function submitAdvancedEdit({ forceComfy = false } = {}) {
    const job = currentDialogJob();
    if (!job?.url) return setVideoDialogStatus('源视频尚未生成完成。', 'error');
    const prompt = videoEditPrompt.value.trim();
    if (!prompt) return setVideoDialogStatus('请填写需要修改的内容。', 'error');
    const choice = forceComfy ? 'comfyui-local' : String(videoEditModel?.value || '');
    if (choice.startsWith('wan:')) return submitWanVideoEdit(job, prompt);
    if (choice === 'h3-cloud-edit' && h3CloudEditAvailability(job).available) {
      if (videoEditSubmit) videoEditSubmit.disabled = true;
      try {
        await regenerate2K(job, { prompt, mode: 'video_to_video' });
      } finally {
        if (videoEditSubmit) videoEditSubmit.disabled = false;
      }
      return;
    }
    if (choice !== 'comfyui-local') return setVideoDialogStatus('当前选择的视频编辑模型不可用，请切换到 H3、Wan 2.7 或本地 ComfyUI。', 'error');
    if (!hasComfyVideoEditModel()) {
      return setVideoDialogStatus('这个视频不满足 H3 云端编辑条件，而且尚未连接声明 video_to_video 能力的本地 ComfyUI 工作流。', 'error');
    }
    const submit = forceComfy ? videoEditComfySubmit : videoEditSubmit;
    if (submit) submit.disabled = true;
    setVideoDialogStatus('正在把源视频导入本地 ComfyUI…');
    try {
      const imported = await getJSON('/api/comfyui/import-video', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: job.url }) });
      const sourceInput = document.querySelector('#sourceVideo');
      sourceInput.value = '';
      sourceInput.dataset.comfyFileId = String(imported.workflow_value || '');
      document.querySelector('#generationMode').value = 'video_to_video';
      document.querySelector('#generationMode').dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#modifyStrength').value = videoEditStrength.value;
      document.querySelector('#modifyStrength').dispatchEvent(new Event('input', { bubbles: true }));
      const preserveAudio = Boolean(videoEditPreserveAudio.checked);
      document.querySelector('#preserveAudio').checked = preserveAudio;
      if (composerKeepOriginalSound) composerKeepOriginalSound.checked = preserveAudio;
      let source = state.nodes.find((node) => node.id === job.canvasNodeId && node.type === 'prompt') || selectedPromptNode();
      if (!source) {
        source = promptNode(promptNodes().length, prompt);
        state.nodes.push(source);
      }
      source.prompt = prompt;
      source.settings = normalizePromptSettings(source.settings, source.prompt, source.mediaRefs);
      source.settings.keepOriginalSound = preserveAudio;
      selectNode(source.id);
      setComposerPromptText(prompt);
      setComposerMode('edit');
      state.composerExpanded = true;
      composer.classList.add('expanded');
      persist();
      closeVideoDialog();
      generateNodes([source]);
    } catch (error) {
      setVideoDialogStatus(error.message || '源视频导入失败，请检查 ComfyUI 连接与工作流。', 'error');
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  function handleVideoDialogAction(action) {
    const job = currentDialogJob();
    if (action === 'close') return closeVideoDialog();
    if (!job) return setVideoDialogStatus('没有找到当前任务，请重新打开卡片。', 'error');
    if (action === 'preview') {
      const player = job.mediaKind === 'audio' ? audioDialogPlayer : videoDialogPlayer;
      if (player.paused) player.play().catch((error) => setVideoDialogStatus(error.message || '媒体播放失败', 'error'));
      else player.pause();
      return;
    }
    if (action === 'download') return downloadDialogJob(job);
    if (action === 'regenerate-2k') return regenerate2K(job);
    if (action === 'clip') {
      clipPanel.hidden = !clipPanel.hidden;
      advancedPanel.hidden = true;
      return;
    }
    if (action === 'advanced') {
      advancedPanel.hidden = !advancedPanel.hidden;
      clipPanel.hidden = true;
      return;
    }
    if (action === 'upscale') return runDialogPostprocess('upscale');
    if (action === 'remove-subtitles') return runDialogPostprocess('remove_subtitles');
    if (action === 'audio') return runDialogPostprocess('extract_audio');
  }

  function handleMediaAction(action, directJob = null) {
    const job = directJob || selectedOutputJob();
    if (!job) return showToast('请先选择一个视频结果');
    if (action === 'download') return downloadDialogJob(job);
    openVideoDialog(job);
    if (action !== 'preview') handleVideoDialogAction(action);
  }

  function syncComposerControl(target, source, eventName = 'change', settingKey = '') {
    if (!target || !source) return;
    let syncing = false;
    const sync = (fromComposer) => {
      if (syncing) return;
      syncing = true;
      try {
        const value = (fromComposer ? target : source).value;
        const node = selectedPromptNode();
        if (settingKey === 'modelId' && canvasWan30ModelId(value) && node) {
          const issue = wan30MediaIssue(normalizeMediaRefs([...(node.mediaRefs || []), ...pendingPromptMediaRefs(node)]), {requireImage:false});
          if (issue) { source.value = target.value = node.settings.modelId; source.dispatchEvent(new Event('change', {bubbles:true})); applyComposerModelSchema(); updateComposerCost(); showToast(issue); return; }
        }
        if (fromComposer) source.value = value;
        else target.value = value;
        if (node && settingKey) {
          const settings = { ...node.settings, [settingKey]: value };
          if (['duration', 'resolution', 'ratio'].includes(settingKey)) settings[`${settingKey}Source`] = 'manual';
          node.settings = settingKey === 'modelId' ? promptSettingsForModel({ ...node, settings }, value)
            : normalizePromptSettings(settings, node.prompt, node.mediaRefs);
        }
        if (fromComposer) source.dispatchEvent(new Event(eventName === 'input' ? 'input' : 'change', { bubbles: true }));
        if (target === composerModel) {
          if (canvasWan30ModelId(value)) setComposerMode('reference', {fromNode:true});
          applyComposerModelSchema();
          if (node) {
            setControlValue(composerResolution, node.settings.resolution);
            setControlValue(document.querySelector('#resolution'), node.settings.resolution);
            setControlValue(composerDuration, node.settings.duration);
            setControlValue(document.querySelector('#duration'), node.settings.duration);
          }
          applyComposerModelSchema();
          refreshModeAvailability();
          renderComposerAssets();
        }
        if (settingKey === 'resolution') applyComposerModelSchema();
        if (node && ['resolution', 'modelId'].includes(settingKey) && composerRatio?.value && canvasModelConfig(node.settings.modelId)?.constraints?.ratios_by_resolution) {
          node.settings.ratio = composerRatio.value;
          node.settings.ratioSource = 'manual';
        }
        if (node && settingKey) { persist(); patchPromptNodeElement(node); }
        updateComposerCost();
      } finally { syncing = false; }
    };
    target.addEventListener(eventName, () => sync(true));
    source.addEventListener(eventName === 'input' ? 'input' : 'change', () => sync(false));
  }

  function syncComposerBooleanSetting(target, settingKey, legacyTarget = null) {
    if (!target) return;
    target.addEventListener('change', () => {
      const checked = Boolean(target.checked);
      if (legacyTarget) legacyTarget.checked = checked;
      const node = selectedPromptNode();
      if (!node) return;
      node.settings = normalizePromptSettings(node.settings, node.prompt, node.mediaRefs);
      node.settings[settingKey] = checked;
      persist();
    });
  }

  studio.addEventListener('click', (event) => {
    const filmstripTarget = event.target.closest('[data-filmstrip-job]');
    if (filmstripTarget) {
      const job = currentJobs().find((item) => String(item.clientId) === String(filmstripTarget.dataset.filmstripJob || ''));
      if (job) {
        const prompt = state.nodes.find((node) => node.type === 'prompt' && String(node.id) === String(job.canvasNodeId || ''));
        if (prompt) {
          selectNode(prompt.id);
          activeCreatorJobId = String(job.clientId || '');
          syncCreatorPreview();
          focusNode(prompt.id);
        } else {
          const nodeId = `job:${job.clientId}`;
          selectNode(nodeId);
          focusNode(nodeId);
          openVideoDialog(job);
        }
      }
      return;
    }

    const minimapNode = event.target.closest('[data-minimap-node-id]');
    if (minimapNode) {
      const id = String(minimapNode.dataset.minimapNodeId || '');
      selectNode(id);
      focusNode(id);
      return;
    }

    if (event.target.closest('#canvasMinimap') && minimapMetrics) {
      const rect = minimap.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      const worldX = minimapMetrics.minX + (localX - minimapMetrics.offsetX) / minimapMetrics.scale;
      const worldY = minimapMetrics.minY + (localY - minimapMetrics.offsetY) / minimapMetrics.scale;
      focusWorldPoint(worldX, worldY);
      return;
    }

    const cardPlay = event.target.closest('[data-card-play]');
    if (cardPlay) return toggleCardVideo(cardPlay);

    const cardDownload = event.target.closest('[data-card-download]');
    if (cardDownload) {
      const job = jobFromCardControl(cardDownload);
      if (job) downloadDialogJob(job);
      return;
    }

    const downloadJobButton = event.target.closest('[data-download-job]');
    if (downloadJobButton) {
      const job = currentJobs().find((item) => String(item.clientId) === String(downloadJobButton.dataset.downloadJob || ''));
      if (job) downloadDialogJob(job);
      return;
    }

    const screenshotButton = event.target.closest('[data-card-screenshot]');
    if (screenshotButton) {
      const menu = screenshotButton.closest('.canvas-output-media')?.querySelector('.canvas-shot-menu');
      if (menu) menu.hidden = !menu.hidden;
      return;
    }

    const captureButton = event.target.closest('[data-capture-frame]');
    if (captureButton) return captureCardFrame(captureButton, captureButton.dataset.captureFrame, captureButton.dataset.captureRole);

    const versionButton = event.target.closest('[data-version-history]');
    if (versionButton) {
      const job = currentJobs().find((item) => String(item.clientId) === versionButton.dataset.versionHistory);
      if (job) openVersionDialog(job);
      return;
    }

    const reuseButton = event.target.closest('[data-reuse-job]');
    if (reuseButton) {
      const job = currentJobs().find((item) => String(item.clientId) === reuseButton.dataset.reuseJob);
      if (job) reuseJob(job);
      return;
    }

    const outputReferenceButton = event.target.closest('[data-output-use-reference]');
    if (outputReferenceButton) {
      const job = currentJobs().find((item) => String(item.clientId) === String(outputReferenceButton.dataset.outputUseReference || ''));
      if (job) pinOutputAsCanvasNode(job).catch((error) => showToast(error.message || '输出复用失败'));
      return;
    }

    const genericReferenceButton = event.target.closest('[data-node-use-reference]');
    if (genericReferenceButton) {
      const node = state.nodes.find((item) => item.id === genericReferenceButton.dataset.nodeUseReference);
      if (node) mapCanvasNodeToComposer(node);
      return;
    }

    const genericFocusButton = event.target.closest('[data-generic-node-focus]');
    if (genericFocusButton) {
      const id = String(genericFocusButton.dataset.genericNodeFocus || '');
      selectNode(id);
      focusNode(id);
      return;
    }

    const genericDeleteButton = event.target.closest('[data-generic-node-delete]');
    if (genericDeleteButton) return void requestDeleteCanvasNode(genericDeleteButton.dataset.genericNodeDelete);

    const modeButton = event.target.closest('[data-composer-mode]');
    if (modeButton) return setComposerMode(modeButton.dataset.composerMode);

    const composerActionButton = event.target.closest('[data-composer-action]');
    if (composerActionButton) return handleComposerAction(composerActionButton.dataset.composerAction, composerActionButton);

    const composerSlot = event.target.closest('[data-composer-slot]');
    if (composerSlot) return chooseComposerFile(composerSlot.dataset.composerSlot);

    const composerFrame = event.target.closest('[data-composer-frame]');
    if (composerFrame) return chooseImage(composerFrame.dataset.composerFrame);

    const composerAudioPreviewButton = event.target.closest('[data-preview-composer-audio]');
    if (composerAudioPreviewButton) return toggleComposerAudioPreview(Number(composerAudioPreviewButton.dataset.previewComposerAudio), composerAudioPreviewButton);

    const retryComposerButton = event.target.closest('[data-retry-composer-file]');
    if (retryComposerButton) return void retryComposerFile(Number(retryComposerButton.dataset.retryComposerFile));

    const removeComposerButton = event.target.closest('[data-remove-composer-file]');
    if (removeComposerButton) return removeComposerFile(Number(removeComposerButton.dataset.removeComposerFile));

    const composerMentionButton = event.target.closest('[data-composer-mention]');
    if (composerMentionButton) return insertComposerMention(composerMentionButton.dataset.composerMention);

    const composerMentionAsset = event.target.closest('[data-insert-composer-mention]');
    if (composerMentionAsset) return insertComposerMention(composerMentionAsset.dataset.insertComposerMention);

    const promptExpandButton = event.target.closest('[data-prompt-expand]');
    if (promptExpandButton) {
      const card = promptExpandButton.closest('.canvas-prompt-node');
      const text = card?.querySelector('.canvas-prompt-text');
      if (text) {
        const expanded = text.classList.toggle('is-expanded');
        promptExpandButton.setAttribute('aria-expanded', String(expanded));
        promptExpandButton.textContent = expanded ? '收起' : '展开全文';
      }
      return;
    }

    const editSourcePrompt = event.target.closest('[data-edit-source-prompt]');
    if (editSourcePrompt) {
      const promptId = String(editSourcePrompt.dataset.editSourcePrompt || '');
      const prompt = state.nodes.find((node) => node.type === 'prompt' && String(node.id) === promptId);
      if (!prompt) return;
      selectNode(prompt.id);
      activeCreatorJobId = String(replacementJobForPrompt(prompt)?.clientId || '');
      syncCreatorPreview();
      requestAnimationFrame(() => composerPrompt?.focus({ preventScroll: true }));
      return;
    }

    const creatorVersion = event.target.closest('[data-creator-version]');
    if (creatorVersion) {
      activeCreatorJobId = String(creatorVersion.dataset.creatorVersion || '');
      syncCreatorPreview();
      return;
    }

    const quickGenerate = event.target.closest('[data-quick-generate]');
    if (quickGenerate) {
      const id = String(quickGenerate.dataset.quickGenerate || '');
      selectNode(id);
      requestAnimationFrame(() => composerGenerate?.click());
      return;
    }

    const openCreator = event.target.closest('[data-open-creator]');
    if (openCreator) {
      const id = String(openCreator.dataset.openCreator || '');
      selectNode(id);
      if (openCreator.hasAttribute('data-open-creator-prompt')) requestAnimationFrame(() => composerPrompt?.focus({ preventScroll: true }));
      return;
    }

    const mediaActionButton = event.target.closest('[data-media-action]');
    if (mediaActionButton) {
      const directId = String(mediaActionButton.closest('[data-job-client-id]')?.dataset.jobClientId || '');
      const directJob = directId ? currentJobs().find((item) => String(item.clientId) === directId) : null;
      return handleMediaAction(mediaActionButton.dataset.mediaAction, directJob);
    }

    const searchTarget = event.target.closest('[data-search-node]');
    if (searchTarget) {
      const id = searchTarget.dataset.searchNode;
      closeSearch();
      selectNode(id);
      focusNode(id);
      return;
    }

    const actionButton = event.target.closest('[data-canvas-action]');
    if (actionButton) return handleAction(actionButton.dataset.canvasAction, actionButton);

    const clearButton = event.target.closest('[data-image-clear]');
    if (clearButton) return clearImage(clearButton.dataset.imageClear);

    const imageButton = event.target.closest('[data-image-role]');
    if (imageButton) return chooseImage(imageButton.dataset.imageRole);

    const generateButton = event.target.closest('[data-node-generate]');
    if (generateButton) {
      const node = state.nodes.find((item) => item.id === generateButton.dataset.nodeGenerate);
      if (node) generateNodes([node]);
      return;
    }

    const deleteButton = event.target.closest('[data-node-delete]');
    if (deleteButton) return void requestDeleteCanvasNode(deleteButton.dataset.nodeDelete);

    const retryButton = event.target.closest('[data-retry-job]');
    if (retryButton && typeof retryJob === 'function') return retryJob(event);

    const copyRequestIdButton = event.target.closest('[data-copy-request-id]');
    if (copyRequestIdButton) {
      const card = copyRequestIdButton.closest('[data-job-client-id]');
      const clientId = card ? card.getAttribute('data-job-client-id') : '';
      const job = currentJobs().find((item) => String(item.clientId) === String(clientId)) || {};
      const lines = [
        '请求编号：' + String(copyRequestIdButton.getAttribute('data-copy-request-id') || ''),
        '模型：' + String(job.model || job.request?.model_id || ''),
        '通道：' + String(job.provider || job.request?.provider || ''),
        '镜头：' + String(job.displayName || job.title || ''),
        '错误：' + String(job.error || ''),
      ].filter(Boolean);
      const text = lines.join('\n');
      const copied = navigator.clipboard && navigator.clipboard.writeText
        ? navigator.clipboard.writeText(text)
        : Promise.reject(new Error('clipboard unavailable'));
      copied.then(() => showToast('已复制请求编号与任务信息，可直接发给客服'))
        .catch(() => showToast('复制失败，请手动选择：' + text));
      return;
    }

    const diagnoseButton = event.target.closest('[data-diagnose-job]');
    if (diagnoseButton) {
      const job = currentJobs().find((item) => String(item.clientId) === String(diagnoseButton.getAttribute('data-diagnose-job')));
      if (!job) return;
      // 只打开素材面板并给出排查步骤，不自动重提、不改写内容、不绕过审核。
      if (typeof openUnifiedVideoJob === 'function') openUnifiedVideoJob(job);
      showToast('逐项排查：① 只保留文字生成一次；② 再只加场景图生成一次；③ 逐个去掉参考图定位被拒素材。每次提交前都会显示预计积分，失败不扣费。');
      return;
    }

    const cancelButton = event.target.closest('[data-cancel-job],[data-cancel-generation]');
    if (cancelButton && typeof cancelJob === 'function') return cancelJob(event);

    const deleteJobButton = event.target.closest('[data-delete-job]');
    if (deleteJobButton && typeof deleteJob === 'function') return deleteJob(event);

    const regenerate2KButton = event.target.closest('[data-regenerate-2k]');
    if (regenerate2KButton) {
      const job = currentJobs().find((item) => String(item.clientId) === String(regenerate2KButton.getAttribute('data-regenerate-2k') || ''));
      if (job) regenerate2K(job);
      return;
    }

    const openVideoButton = event.target.closest('[data-open-video-dialog]');
    if (openVideoButton) {
      const directId = String(openVideoButton.dataset.jobClientId || openVideoButton.closest('[data-job-client-id]')?.dataset.jobClientId || '');
      const node = openVideoButton.closest('.canvas-node');
      const job = directId
        ? currentJobs().find((item) => String(item.clientId) === directId)
        : node ? currentJobs().find((item) => `job:${item.clientId}` === node.dataset.nodeId) : null;
      if (job) {
        if (node?.dataset.type === 'output') selectNode(node.dataset.nodeId);
        openVideoDialog(job);
      }
      return;
    }

    const referenceButton = event.target.closest('[data-reference-id]');
    if (referenceButton) {
      let reference = null;
      try { reference = references.find((item) => item.id === referenceButton.dataset.referenceId); } catch (_) { reference = null; }
      if (reference && typeof setReferenceRole === 'function') {
        const role = referenceButton.dataset.referenceRole;
        setReferenceRole(reference, role);
        const item = addComposerDescriptor({
          ...reference,
          kind: 'image',
          referenceId: reference.id,
          assetId: reference.asset_id,
          providerFileId: reference.provider_file_id,
          role,
        });
        bindComposerItemToPrompt(item);
        syncComposerFramesForMode(state.composerMode);
        renderNodes();
        renderComposerAssets();
      }
      return;
    }

    // The embedded result player owns ordinary clicks so its native controls
    // can play/pause without selecting and re-rendering the whole task card.
    if (event.target.closest('[data-creator-video-preview]')) return;

    const node = event.target.closest('.canvas-node');
    if (node) {
      if (state.selectedId !== node.dataset.nodeId || (node.dataset.type === 'prompt' && !state.composerOpen)) selectNode(node.dataset.nodeId);
    }
  });

  nodesLayer.addEventListener('dblclick', (event) => {
    const video = event.target.closest('.canvas-output-video,[data-creator-video-preview]');
    if (!video) return;
    const clientId = String(video.closest('[data-job-client-id]')?.dataset.jobClientId || '');
    const job = currentJobs().find((item) => String(item.clientId || '') === clientId);
    if (!job?.url) return;
    event.preventDefault();
    event.stopPropagation();
    video.pause();
    openVideoDialog(job);
  });

  document.addEventListener('click', (event) => {
    const assetButton = event.target.closest('[data-asset-to-canvas]');
    if (!assetButton) return;
    event.preventDefault();
    const asset = canvasAssetFromElement(assetButton);
    addCanvasAssetNode(asset, { mapToComposer: true }).catch((error) => showToast(error.message || '素材送入画布失败'));
  });

  filmstrip?.addEventListener('keydown', (event) => {
    if (!['Enter', ' '].includes(event.key) || !event.target.closest('[data-filmstrip-job]')) return;
    event.preventDefault();
    event.target.click();
  });

  videoDialog?.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-video-dialog-action]');
    if (actionButton) handleVideoDialogAction(actionButton.dataset.videoDialogAction);
    if (event.target === videoDialog) closeVideoDialog();
  });
  videoDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeVideoDialog();
  });

  versionDialog?.addEventListener('click', (event) => {
    const action = event.target.closest('[data-version-action]')?.dataset.versionAction;
    if (action === 'close') return closeVersionDialog();
    if (action === 'close-compare') {
      versionCompareStage.hidden = true;
      versionCompareStage.innerHTML = '';
      return;
    }
    const openButton = event.target.closest('[data-version-open]');
    if (openButton) {
      const job = currentJobs().find((item) => String(item.clientId) === openButton.dataset.versionOpen);
      if (job) {
        closeVersionDialog();
        const prompt = state.nodes.find((node) => node.type === 'prompt' && String(node.id) === String(job.canvasNodeId || ''));
        if (prompt) {
          selectNode(prompt.id);
          activeCreatorJobId = String(job.clientId || '');
          syncCreatorPreview();
        } else selectNode(`job:${job.clientId}`);
        openVideoDialog(job);
      }
      return;
    }
    const reuseVersionButton = event.target.closest('[data-version-reuse]');
    if (reuseVersionButton) {
      const job = currentJobs().find((item) => String(item.clientId) === reuseVersionButton.dataset.versionReuse);
      if (job) reuseJob(job);
      return;
    }
    if (event.target === versionDialog) closeVersionDialog();
  });
  versionDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeVersionDialog();
  });

  versionDialog?.addEventListener('change', (event) => {
    const input = event.target.closest('[data-version-select]');
    if (!input) return;
    const id = String(input.dataset.versionSelect || '');
    if (input.checked && versionCompareSelection.size >= 2 && !versionCompareSelection.has(id)) {
      input.checked = false;
      showToast('一次最多选择两个视频版本进行对比');
      return;
    }
    if (input.checked) versionCompareSelection.add(id); else versionCompareSelection.delete(id);
    renderVersionDialog();
  });

  versionCompareButton?.addEventListener('click', renderVersionCompare);

  document.addEventListener('jobdeleted', (event) => {
    const clientId = String(event.detail?.clientId || '');
    if (!clientId) return;
    removeCanvasGroupMembers(['job-client:' + clientId, 'job-local:' + (event.detail?.localJobId || '')]);
    // 双保险：即使后端软删没生效，也要把这张卡片记进画布的隐藏清单，刷新后不再复活。
    const hideKeys = canvasHideJobKeys({clientId,
      localJobId: String(event.detail?.localJobId || ''), id: String(event.detail?.taskId || '')});
    if (hideKeys.length) state.hiddenCanvasJobs = normalizeHiddenCanvasJobs([...state.hiddenCanvasJobs, ...hideKeys]);
    const quotaPromptId = String(event.detail?.quotaPromptId || '');
    const prompt = quotaPromptId && promptNodes().find(node => String(node.id) === quotaPromptId);
    if (prompt) {
      const latest = Math.max(Date.parse(event.detail.createdAt) || 0, ...jobsForPrompt(prompt).map(job => Date.parse(job.createdAt || '') || 0));
      prompt.quotaHistoryHiddenThrough = Math.max(Number(prompt.quotaHistoryHiddenThrough) || 0, latest || Date.now());
    }
    delete state.outputPositions[clientId];
    delete state.outputSizes[clientId];
    for (const key of [`client:${clientId}`, event.detail?.localJobId ? `local:${event.detail.localJobId}` : '', event.detail?.taskId ? `task:${event.detail.taskId}` : ''].filter(Boolean)) delete state.outputNames[key];
    if (dialogJobClientId === clientId) closeVideoDialog();
    if (state.selectedId === `job:${clientId}`) selectNode('');
    else state.selectedIds = state.selectedIds.filter((id) => id !== `job:${clientId}`);
    renderNodes();
    persist();
  });

  document.querySelector('#canvasClipSubmit')?.addEventListener('click', () => {
    const startSeconds = Number(clipStart.value);
    const endSeconds = Number(clipEnd.value);
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds <= startSeconds) {
      setVideoDialogStatus('剪辑结束时间必须大于开始时间。', 'error');
      return;
    }
    runDialogPostprocess('clip', { start_seconds: startSeconds, end_seconds: endSeconds });
  });

  videoEditStrength?.addEventListener('input', () => { videoEditStrengthValue.textContent = Number(videoEditStrength.value).toFixed(2); });
  videoEditModel?.addEventListener('change', () => updateVideoEditRouteUI(currentDialogJob()));
  wanEditDuration?.addEventListener('input', () => updateVideoEditRouteUI(currentDialogJob()));
  videoEditSubmit?.addEventListener('click', () => submitAdvancedEdit());
  videoEditComfySubmit?.addEventListener('click', () => submitAdvancedEdit({ forceComfy: true }));

  nodesLayer.addEventListener('keydown', (event) => {
    const node = event.target.closest('.canvas-node[data-type="output"]');
    if (!node || !['Enter', ' '].includes(event.key) || event.target.closest('button,a,input,select,textarea')) return;
    event.preventDefault();
    const job = currentJobs().find((item) => `job:${item.clientId}` === node.dataset.nodeId);
    if (job) {
      selectNode(node.dataset.nodeId);
      openVideoDialog(job);
    }
  });

  searchInput?.addEventListener('input', renderSearchResults);

  nodesLayer.addEventListener('focusin', (event) => {
    const titleInput = event.target.closest('[data-node-title],[data-output-title],[data-generic-node-title]');
    if (!titleInput || typeof titleInput.select !== 'function') return;
    // Task names are short labels. Selecting the current value on entry lets
    // studio users type a replacement immediately instead of deleting it one
    // character at a time. A subsequent click can still place the caret.
    titleInput.select();
  });

  nodesLayer.addEventListener('input', (event) => {
    const genericTitleInput = event.target.closest('[data-generic-node-title]');
    if (genericTitleInput) {
      const node = state.nodes.find((item) => item.id === genericTitleInput.dataset.genericNodeTitle && item.type !== 'prompt');
      if (!node) return;
      node.title = normalizeTaskName(genericTitleInput.value, '未命名素材');
      persist();
      return;
    }
    const promptTitleInput = event.target.closest('[data-node-title]');
    if (promptTitleInput) {
      const node = state.nodes.find((item) => item.id === promptTitleInput.dataset.nodeTitle && item.type === 'prompt');
      if (!node) return;
      const fallback = `视频${String(Math.max(1, promptNodes().indexOf(node) + 1)).padStart(2, '0')}`;
      node.title = normalizeTaskName(promptTitleInput.value, fallback);
      const latestJob = latestJobForPrompt(node);
      if (latestJob) setOutputDisplayName(latestJob, node.title);
      refreshInheritedOutputNames(node.id);
      persist();
      return;
    }
    const outputTitleInput = event.target.closest('[data-output-title]');
    if (outputTitleInput) {
      const job = currentJobs().find((item) => String(item.clientId) === String(outputTitleInput.dataset.outputTitle));
      if (!job) return;
      const name = setOutputDisplayName(job, outputTitleInput.value);
      syncReplacementPromptTitle(outputTitleInput, name);
      return;
    }
    const volume = event.target.closest('[data-card-volume]');
    if (volume) {
      const card = volume.closest('.canvas-node[data-type="output"]');
      const video = card?.querySelector('.canvas-output-video');
      if (video) {
        video.volume = clamp(Number(volume.value || 0), 0, 1);
        video.muted = video.volume === 0;
      }
      return;
    }
    const textarea = event.target.closest('[data-node-prompt]');
    if (!textarea) return;
    const node = state.nodes.find((item) => item.id === textarea.dataset.nodePrompt);
    if (!node) return;
    node.prompt = textarea.value;
    refreshPromptAutoSettings(node);
    patchPromptNodeElement(node);
    if (selectedPromptNode()?.id === node.id && composerPrompt !== document.activeElement) setComposerPromptText(node.prompt);
    if (selectedPromptNode()?.id === node.id) hydrateComposerFromNode(node);
    persist();
  });

  nodesLayer.addEventListener('focusout', (event) => {
    const genericTitleInput = event.target.closest('[data-generic-node-title]');
    if (genericTitleInput) {
      const node = state.nodes.find((item) => item.id === genericTitleInput.dataset.genericNodeTitle && item.type !== 'prompt');
      if (node) {
        node.title = normalizeTaskName(genericTitleInput.value, '未命名素材');
        genericTitleInput.value = node.title;
        persist();
      }
      return;
    }
    const promptTitleInput = event.target.closest('[data-node-title]');
    if (promptTitleInput) {
      const node = state.nodes.find((item) => item.id === promptTitleInput.dataset.nodeTitle && item.type === 'prompt');
      if (node) {
        const fallback = `视频${String(Math.max(1, promptNodes().indexOf(node) + 1)).padStart(2, '0')}`;
        node.title = normalizeTaskName(promptTitleInput.value, fallback);
        promptTitleInput.value = node.title;
        const latestJob = latestJobForPrompt(node);
        if (latestJob) {
          setOutputDisplayName(latestJob, node.title);
          scheduleJobCanvasMetadataSync(latestJob, { immediate: true });
        }
        persist();
      }
      return;
    }
    const outputTitleInput = event.target.closest('[data-output-title]');
    if (outputTitleInput) {
      const job = currentJobs().find((item) => String(item.clientId) === String(outputTitleInput.dataset.outputTitle));
      if (job) {
        outputTitleInput.value = setOutputDisplayName(job, outputTitleInput.value);
        syncReplacementPromptTitle(outputTitleInput, outputTitleInput.value);
        scheduleJobCanvasMetadataSync(job, { immediate: true });
      }
    }
  });

  nodesLayer.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.closest('[data-node-title],[data-output-title],[data-generic-node-title]')) {
      event.preventDefault();
      event.target.blur();
    }
  });

  for (const mediaEvent of ['loadedmetadata', 'timeupdate', 'play', 'pause', 'ended']) {
    nodesLayer.addEventListener(mediaEvent, (event) => {
      const video = event.target.closest?.('.canvas-output-video');
      if (!video) return;
      updateCardPlayer(video.closest('.canvas-node[data-type="output"]'), video);
    }, true);
  }

  nodesLayer.addEventListener('dragenter', (event) => {
    const drop = event.target.closest('[data-image-role]');
    if (drop) {
      event.preventDefault();
      drop.classList.add('dragover');
    }
  });

  nodesLayer.addEventListener('dragover', (event) => {
    const drop = event.target.closest('[data-image-role]');
    if (drop) event.preventDefault();
  });

  nodesLayer.addEventListener('dragleave', (event) => {
    const drop = event.target.closest('[data-image-role]');
    if (drop && !drop.contains(event.relatedTarget)) drop.classList.remove('dragover');
  });

  nodesLayer.addEventListener('drop', (event) => {
    const drop = event.target.closest('[data-image-role]');
    if (!drop) return;
    event.preventDefault();
    drop.classList.remove('dragover');
    assignDroppedImage(drop.dataset.imageRole, event.dataTransfer?.files);
  });

  groupSelectionButton?.addEventListener('click', groupCanvasSelection);
  deleteSelectionButton?.addEventListener('click', () => { void removeCanvasCards(state.selectedIds); });
  batchDownloadButton?.addEventListener('click', openBatchDownload);
  batchDownloadSave?.addEventListener('click', saveBatchDownload);
  batchDownloadBrowser?.addEventListener('click', startBrowserBatchDownload);
  batchDownloadClose?.addEventListener('click', cancelOrCloseBatchDownload);
  batchDownloadDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    cancelOrCloseBatchDownload();
  });
  groupsLayer?.addEventListener('click', event => {
    const box = event.target.closest('[data-canvas-group]');
    const action = event.target.closest('[data-group-action]')?.dataset.groupAction;
    if (action === 'rename' || (event.detail === 0 && event.target.matches('.canvas-group-title'))) renameCanvasGroup(box);
    if (action === 'ungroup') changeCanvasGroup(box.dataset.canvasGroup, { nodeIds: [] });
    if (action === 'remove-cards') {
      const group = state.groups.find(item => item.id === box.dataset.canvasGroup);
      if (group) void removeCanvasCards(canvasGroupMembers(group, visualNodes()).map(node => node.id), {wholeGroup: true});
    }
  });
  groupsLayer?.addEventListener('dblclick', event => {
    const title = event.target.closest('.canvas-group-title');
    if (title) renameCanvasGroup(title.closest('[data-canvas-group]'));
  });

  function startCanvasNodeDrag(event, nodes, groupTitle = null) {
    if (!nodes.length) return;
    if (!groupTitle) remember();
    pointerState = {
      type: 'node', ids: nodes.map(node => node.id),
      origins: Object.fromEntries(nodes.map(node => [node.id, { x: node.x, y: node.y }])),
      replacementPromptIds: Object.fromEntries(nodes.filter(node => node.replacesPromptId)
        .map(node => [node.id, node.replacesPromptId])),
      startX: event.clientX, startY: event.clientY, rememberOnMove: Boolean(groupTitle),
    };
    (groupTitle || viewport).setPointerCapture(event.pointerId);
    viewport.classList.add('is-dragging-node');
  }

  viewport.addEventListener('pointerdown', (event) => {
    contextMenu.hidden = true;
    const groupNameInput = groupsLayer?.querySelector('.canvas-group-name-input');
    if (groupNameInput && event.target !== groupNameInput) groupNameInput.blur();
    const groupTitle = event.target.closest('.canvas-group-title');
    if (groupTitle && event.button === 0) {
      const id = groupTitle.closest('[data-canvas-group]').dataset.canvasGroup;
      const group = state.groups.find(item => item.id === id);
      if (!group) return;
      const members = canvasGroupMembers(group, visualNodes());
      event.preventDefault();
      state.selectedIds = members.map(node => node.id);
      state.selectedId = state.selectedIds.at(-1) || '';
      state.composerOpen = false;
      renderNodes();
      startCanvasNodeDrag(event, members, groupTitle);
      return;
    }
    const head = event.target.closest('.canvas-node-head');
    const nodeElement = event.target.closest('.canvas-node');
    const promptResizeHandle = event.target.closest('[data-resize-prompt]');
    if (promptResizeHandle && event.button === 0) {
      const id = String(promptResizeHandle.dataset.resizePrompt || '');
      const node = state.nodes.find((item) => item.id === id && item.type === 'prompt');
      if (!node) return;
      event.preventDefault();
      event.stopPropagation();
      selectNode(id);
      remember();
      const dimensions = canvasNodeDimensions(node);
      pointerState = { type: 'prompt-resize', id, edge: promptResizeHandle.dataset.resizeEdge || 'right', startX: event.clientX, originX: node.x, originWidth: dimensions.width };
      viewport.setPointerCapture(event.pointerId);
      return;
    }
    const resizeHandle = event.target.closest('[data-resize-output]');
    if (resizeHandle && event.button === 0) {
      const id = `job:${resizeHandle.dataset.resizeOutput}`;
      const node = visualNodes().find((item) => item.id === id);
      if (!node) return;
      event.preventDefault();
      selectNode(id);
      remember();
      pointerState = { type: 'resize', id, clientId: resizeHandle.dataset.resizeOutput, promptId: String(node.replacesPromptId || ''), startX: event.clientX, startY: event.clientY, originWidth: node.width, originHeight: node.height };
      viewport.setPointerCapture(event.pointerId);
      return;
    }
    const overlayControl = event.target.closest('.canvas-composer,.canvas-rail,.canvas-minimap-panel,.canvas-zoom-controls,.canvas-search-panel,.canvas-media-toolbar,.canvas-context-menu,button,a,input,textarea,select,label');
    if (overlayControl || event.button !== 0) return;
    if (!nodeElement && (state.composerOpen || state.selectedIds.length)) selectNode('');
    if ((state.tool === 'pan' || spacePressed) && event.button === 0) {
      event.preventDefault();
      pointerState = { type: 'pan', startX: event.clientX, startY: event.clientY, originX: state.view.panX, originY: state.view.panY };
      viewport.classList.add('panning');
      viewport.setPointerCapture(event.pointerId);
      return;
    }
    if (head && nodeElement) {
      event.preventDefault();
      const id = nodeElement.dataset.nodeId;
      selectNode(id, { append: event.ctrlKey || event.metaKey || event.shiftKey });
      const movingIds = state.selectedIds.includes(id) ? state.selectedIds : [id];
      startCanvasNodeDrag(event, visualNodes().filter(item => movingIds.includes(item.id)));
      return;
    }
    if (event.target.closest('.canvas-node')) return;
    if (state.composerOpen || state.selectedIds.length) selectNode('');
    if (state.tool === 'select' && !spacePressed && event.shiftKey) {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      pointerState = { type: 'box', startX: event.clientX, startY: event.clientY, viewportX: event.clientX - rect.left, viewportY: event.clientY - rect.top };
      selectionBox.hidden = false;
      selectionBox.style.left = `${pointerState.viewportX}px`;
      selectionBox.style.top = `${pointerState.viewportY}px`;
      selectionBox.style.width = '0px';
      selectionBox.style.height = '0px';
    } else {
      event.preventDefault();
      pointerState = { type: 'pan', startX: event.clientX, startY: event.clientY, originX: state.view.panX, originY: state.view.panY };
      viewport.classList.add('panning');
    }
    viewport.setPointerCapture(event.pointerId);
  });

  viewport.addEventListener('pointermove', (event) => {
    if (!pointerState) return;
    if (pointerState.type === 'pan') {
      state.view.panX = pointerState.originX + event.clientX - pointerState.startX;
      state.view.panY = pointerState.originY + event.clientY - pointerState.startY;
      updateTransform();
      return;
    }
    if (pointerState.type === 'resize') {
      const width = clamp(pointerState.originWidth + (event.clientX - pointerState.startX) / state.view.zoom, 280, pointerState.promptId ? 920 : 960);
      const height = clamp(pointerState.originHeight + (event.clientY - pointerState.startY) / state.view.zoom, 210, 720);
      const source = pointerState.promptId
        ? state.nodes.find((node) => node.type === 'prompt' && String(node.id) === String(pointerState.promptId))
        : null;
      if (source) {
        source.width = width;
        source.height = height;
      } else state.outputSizes[pointerState.clientId] = { width, height };
      renderCanvasGroups();
      const element = nodesLayer.querySelector(`[data-node-id="${CSS.escape(pointerState.id)}"]`);
      if (element) { element.style.width = `${width}px`; element.style.height = `${height}px`; }
      renderEdges();
      renderMinimap();
      return;
    }
    if (pointerState.type === 'prompt-resize') {
      const node = state.nodes.find((item) => item.id === pointerState.id && item.type === 'prompt');
      if (!node) return;
      const rawDelta = (event.clientX - pointerState.startX) / state.view.zoom;
      const signedDelta = pointerState.edge === 'left' ? -rawDelta : rawDelta;
      const width = clamp(pointerState.originWidth + signedDelta, 280, 920);
      node.width = width;
      node.height = clamp(Math.round(width * PROMPT_CARD_ASPECT), 210, 720);
      if (pointerState.edge === 'left') node.x = pointerState.originX + pointerState.originWidth - width;
      renderCanvasGroups();
      const element = nodesLayer.querySelector(`[data-node-id="${CSS.escape(pointerState.id)}"]`);
      if (element) {
        element.style.left = `${node.x}px`;
        element.style.width = `${node.width}px`;
        element.style.height = `${node.height}px`;
      }
      renderEdges();
      renderMinimap();
      positionComposerNearSelectedNode();
      return;
    }
    if (pointerState.type === 'box') {
      const rect = viewport.getBoundingClientRect();
      const currentX = event.clientX - rect.left;
      const currentY = event.clientY - rect.top;
      const left = Math.min(pointerState.viewportX, currentX);
      const top = Math.min(pointerState.viewportY, currentY);
      const right = Math.max(pointerState.viewportX, currentX);
      const bottom = Math.max(pointerState.viewportY, currentY);
      selectionBox.style.left = `${left}px`;
      selectionBox.style.top = `${top}px`;
      selectionBox.style.width = `${right - left}px`;
      selectionBox.style.height = `${bottom - top}px`;
      state.selectedIds = visualNodes().filter((node) => {
        const nodeLeft = state.view.panX + node.x * state.view.zoom;
        const nodeTop = state.view.panY + node.y * state.view.zoom;
        const nodeRight = nodeLeft + node.width * state.view.zoom;
        const nodeBottom = nodeTop + node.height * state.view.zoom;
        return nodeRight >= left && nodeLeft <= right && nodeBottom >= top && nodeTop <= bottom;
      }).map((node) => node.id);
      state.selectedId = state.selectedIds.at(-1) || '';
      for (const element of nodesLayer.querySelectorAll('.canvas-node')) element.classList.toggle('selected', state.selectedIds.includes(element.dataset.nodeId));
      renderCanvasGroups();
      renderEdges();
      return;
    }
    const dx = (event.clientX - pointerState.startX) / state.view.zoom;
    const dy = (event.clientY - pointerState.startY) / state.view.zoom;
    if (pointerState.rememberOnMove) {
      if (Math.hypot(dx, dy) * state.view.zoom < 3) return;
      remember();
      pointerState.rememberOnMove = false;
    }
    for (const movingId of pointerState.ids) {
      const origin = pointerState.origins[movingId];
      const replacementPromptId = String(pointerState.replacementPromptIds?.[movingId] || '');
      const replacementPrompt = replacementPromptId
        ? state.nodes.find((node) => node.type === 'prompt' && String(node.id) === replacementPromptId)
        : null;
      if (replacementPrompt) {
        replacementPrompt.x = origin.x + dx;
        replacementPrompt.y = origin.y + dy;
      } else if (movingId.startsWith('job:')) {
        const clientId = movingId.slice(4);
        state.outputPositions[clientId] = { x: origin.x + dx, y: origin.y + dy };
      } else {
        const node = state.nodes.find((item) => item.id === movingId);
        if (node) {
          node.x = origin.x + dx;
          node.y = origin.y + dy;
        }
      }
      const element = nodesLayer.querySelector(`[data-node-id="${CSS.escape(movingId)}"]`);
      const position = replacementPrompt || (movingId.startsWith('job:') ? state.outputPositions[movingId.slice(4)] : state.nodes.find((item) => item.id === movingId));
      if (element && position) {
        element.style.left = `${position.x}px`;
        element.style.top = `${position.y}px`;
      }
    }
    renderCanvasGroups();
    renderEdges();
    renderMinimap();
    positionComposerNearSelectedNode();
  });

  function finishPointer(event) {
    if (!pointerState) return;
    const finishedType = pointerState.type;
    pointerState = null;
    if (finishedType === 'box') {
      selectionBox.hidden = true;
      const selected = visualNodes().find((node) => node.id === state.selectedId);
      state.composerOpen = state.selectedIds.length === 1 && selected?.type === 'prompt';
      mountComposerInSelectedCard();
      if (state.composerOpen) {
        hydrateComposerFromNode(selected, { restoreMedia: true });
        syncComposerPrompt();
      }
    }
    viewport.classList.remove('panning');
    viewport.classList.remove('is-dragging-node');
    if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    persist();
  }

  viewport.addEventListener('pointerup', finishPointer);
  viewport.addEventListener('pointercancel', finishPointer);

  function normalizeCanvasWheelDelta(event, value) {
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? Math.max(1, viewport.clientHeight) : 1;
    return Number(value || 0) * scale;
  }

  function canvasControlOwnsWheel(event) {
    const target = event.target?.closest ? event.target : null;
    if (!target) return false;
    if (target.closest('.canvas-composer')) return true;
    if (target.closest('select,option,input[type="range"],input[type="number"]')) return true;
    for (let surface = target; surface && surface !== viewport; surface = surface.parentElement) {
      const style = getComputedStyle(surface);
      const scrollsY = /auto|scroll/.test(style.overflowY) && surface.scrollHeight > surface.clientHeight + 1;
      const scrollsX = /auto|scroll/.test(style.overflowX) && surface.scrollWidth > surface.clientWidth + 1;
      if (scrollsX || scrollsY) return true;
    }
    return false;
  }

  viewport.addEventListener('wheel', (event) => {
    if (event.target.closest('.canvas-mention-menu,.canvas-asset-strip') || canvasControlOwnsWheel(event)) return;
    event.preventDefault();
    const deltaX = normalizeCanvasWheelDelta(event, event.deltaX);
    const deltaY = normalizeCanvasWheelDelta(event, event.deltaY);
    if (event.ctrlKey) {
      const factor = Math.exp(-clamp(deltaY, -240, 240) * .0015);
      zoomAt(state.view.zoom * factor, event.clientX, event.clientY);
      return;
    }
    state.view.panX -= deltaX;
    state.view.panY -= deltaY;
    updateTransform();
    persist();
  }, { passive: false });

  // 支持把本地图片/视频直接拖入画布：落到空白处即上传并生成素材节点；
  // 落在首尾帧槽位或创作面板里的，交给已有逻辑处理。
  viewport.addEventListener('dragover', (event) => {
    const types = event.dataTransfer?.types;
    if (!types || !Array.from(types).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  viewport.addEventListener('drop', (event) => {
    const files = event.dataTransfer?.files;
    if (!files || !files.length) return;
    if (event.target.closest?.('[data-image-role],.canvas-composer,.canvas-asset-strip,.canvas-mention-menu')) return;
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const point = {
      x: (event.clientX - rect.left - state.view.panX) / state.view.zoom,
      y: (event.clientY - rect.top - state.view.panY) / state.view.zoom,
    };
    void uploadCanvasMediaFiles(files, point);
  });

  viewport.addEventListener('contextmenu', (event) => {
    if (event.target.matches('.canvas-group-name-input')) return;
    event.preventDefault();
    const nodeElement = event.target.closest('.canvas-node');
    contextTargetId = nodeElement?.dataset.nodeId || '';
    if (contextTargetId && !state.selectedIds.includes(contextTargetId)) selectNode(contextTargetId);
    const rect = viewport.getBoundingClientRect();
    contextWorldPoint = {
      x: (event.clientX - rect.left - state.view.panX) / state.view.zoom,
      y: (event.clientY - rect.top - state.view.panY) / state.view.zoom,
    };
    renderContextMenu(visualNodes().find((node) => node.id === contextTargetId));
    contextMenu.style.left = `${event.clientX}px`;
    contextMenu.style.top = `${event.clientY}px`;
    contextMenu.hidden = false;
  });

  document.addEventListener('click', (event) => {
    if (!event.target.closest('#canvasContextMenu')) contextMenu.hidden = true;
  });

  document.addEventListener('keydown', (event) => {
    if (batchDownloadDialog?.open) return;
    if (event.key === 'Escape') {
      closeSearch();
      selectNode('');
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
      return;
    }
    const editing = event.target.matches('input,textarea,select,[contenteditable="true"]');
    if (editing) return;
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey &&
        event.key.toLowerCase() === 'g' && state.selectedIds.length >= 2) {
      event.preventDefault();
      if (!event.repeat) groupCanvasSelection();
      return;
    }
    if (event.code === 'Space') {
      if (event.target.closest('#canvasGroupsLayer, #canvasGroupSelection, #canvasDeleteSelectionButton, #canvasBatchDownload')) return;
      event.preventDefault();
      spacePressed = true;
      viewport.classList.add('pan-mode');
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    const editingText = Boolean(event.target?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable=""]'));
    if (event.key === 'Delete' && !event.repeat && !editingText && state.selectedIds.length > 1) {
      event.preventDefault();
      void removeCanvasCards(state.selectedIds);
      return;
    }
    if (event.key === 'Delete' && !event.repeat && !editingText && state.selectedId && !state.selectedId.startsWith('job:')) {
      const selected = state.nodes.find((node) => node.id === state.selectedId);
      if (selected) {
        event.preventDefault();
        void requestDeleteCanvasNode(selected.id);
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key === '0') {
      event.preventDefault();
      fitView();
    }
    if ((event.ctrlKey || event.metaKey) && ['+', '='].includes(event.key)) {
      event.preventDefault();
      zoomAt(state.view.zoom * 1.15);
    }
    if ((event.ctrlKey || event.metaKey) && event.key === '-') {
      event.preventDefault();
      zoomAt(state.view.zoom / 1.15);
    }
  });

  document.addEventListener('keyup', (event) => {
    if (event.code !== 'Space') return;
    spacePressed = false;
    if (state.tool !== 'pan') viewport.classList.remove('pan-mode');
  });

  composerPrompt?.addEventListener('input', () => {
    const node = selectedPromptNode();
    if (!node) return;
    node.prompt = window.DreammanStoryboardHandoff.stripIdentityDirection(composerPrompt.value);
    refreshPromptAutoSettings(node);
    const index = promptNodes().indexOf(node);
    const legacyInput = document.querySelectorAll('#promptTasks .task-prompt')[index];
    if (legacyInput) {
      legacyInput.value = node.prompt;
      legacyInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    hydrateComposerFromNode(node);
    patchPromptNodeElement(node, { syncPrompt: true });
    persist();
    renderComposerMentionMenu();
  });

  composerPrompt?.addEventListener('paste', (event) => {
    const pastedText = String(event.clipboardData?.getData('text/plain') || '');
    if (pastedText.length < 160 && !pastedText.includes('\n')) return;
    requestAnimationFrame(() => resetComposerPromptViewport({ moveCaret: true }));
  });

  composerPrompt?.addEventListener('keydown', (event) => {
    if (!composerMentionMenu || composerMentionMenu.hidden) return;
    const candidates = composerMentionCandidates(composerMentionContext()?.query || '');
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      composerMentionIndex = (composerMentionIndex + direction + candidates.length) % candidates.length;
      renderComposerMentionMenu();
      return;
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && candidates[composerMentionIndex]) {
      event.preventDefault();
      insertComposerMention(candidates[composerMentionIndex]);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      hideComposerMentionMenu();
    }
  });

  composerPrompt?.addEventListener('click', renderComposerMentionMenu);
  window.addEventListener('resize', () => {
    if (composerMentionMenu && !composerMentionMenu.hidden) sizeComposerMentionMenu();
  });
  composerPrompt?.addEventListener('blur', () => setTimeout(() => {
    if (!composerMentionMenu?.contains(document.activeElement)) hideComposerMentionMenu();
  }, 120));

  composerFile?.addEventListener('change', () => acceptComposerFiles(composerFile.files));
  assetStrip?.addEventListener('error', recoverComposerImagePreview, true);
  assetStrip?.addEventListener('keydown', (event) => {
    if (event.target.closest('[data-preview-composer-audio],[data-remove-composer-file]')) return;
    const target = event.target.closest('[data-insert-composer-mention]');
    if (!target || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    insertComposerMention(target.dataset.insertComposerMention);
  });
  function consumeComposerWheel(event, axis) {
    const surface = event.currentTarget;
    const scrollRange = axis === 'x'
      ? surface.scrollWidth - surface.clientWidth
      : surface.scrollHeight - surface.clientHeight;
    if (scrollRange <= 1) return;
    event.preventDefault();
    event.stopPropagation();
    const primaryDelta = axis === 'x'
      ? (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY)
      : (Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX);
    if (axis === 'x') surface.scrollLeft += primaryDelta;
    else surface.scrollTop += primaryDelta;
  }
  assetStrip?.addEventListener('wheel', (event) => consumeComposerWheel(event, 'x'), { passive: false });
  composerMentionMenu?.addEventListener('wheel', (event) => consumeComposerWheel(event, 'y'), { passive: false });
  composerAssets?.addEventListener('dragover', (event) => {
    event.preventDefault();
    composerAssets.classList.add('dragover');
  });
  composerAssets?.addEventListener('dragleave', () => composerAssets.classList.remove('dragover'));
  composerAssets?.addEventListener('drop', (event) => {
    event.preventDefault();
    composerAssets.classList.remove('dragover');
    acceptComposerFiles(event.dataTransfer?.files);
  });

  syncComposerControl(composerModel, document.querySelector('#videoModel'), 'change', 'modelId');
  syncComposerControl(composerSkill, document.querySelector('#skillSelect'), 'change', 'skillId');
  syncComposerControl(composerRatio, document.querySelector('#ratio'), 'change', 'ratio');
  syncComposerControl(composerDuration, document.querySelector('#duration'), 'change', 'duration');
  syncComposerControl(composerResolution, document.querySelector('#resolution'), 'change', 'resolution');
  syncComposerBooleanSetting(composerSound, 'sound');
  syncComposerBooleanSetting(composerAmbienceAudio, 'ambienceAudio');
  syncComposerBooleanSetting(composerKeepOriginalSound, 'keepOriginalSound', document.querySelector('#preserveAudio'));
  composerGenerateCount?.addEventListener('input', updateComposerCost);
  composerCfgScale?.addEventListener('input', () => {
    if (composerCfgScaleValue) composerCfgScaleValue.textContent = Number(composerCfgScale.value).toFixed(2);
  });
  composerGenerate?.addEventListener('click', () => {
    const node = selectedPromptNode();
    if (!node) return showToast('请先新建一个视频任务');
    if (!node.prompt.trim()) return showToast('请先填写视频提示词');
    activeCreatorJobId = '';
    generateNodes([node]);
    requestAnimationFrame(() => {
      if (composerAssets) composerAssets.scrollLeft = 0;
    });
  });

  generateAllButton.addEventListener('click', async () => {
    if (generateAllButton.disabled || canvasSubmissionBusy()) return;
    const pending = unsubmittedPromptNodes();
    if (!pending.length) { syncGenerateState(); return showToast('镜头已有任务，请在失败卡片单独重试'); }
    const batchModelId = batchModelSelect?.value || '';
    // 批量提交前明确总时长与总积分，避免按各卡默认时长意外扣费
    const rows = pending.map((node) => {
      const settings = batchModelId
        ? promptSettingsForModel({ ...node, settings: { ...node.settings } }, batchModelId, { preserveParameters: true })
        : node.settings;
      const duration = Math.max(1, Math.round(Number(settings?.duration) || Number(node.settings?.duration) || 5));
      const resolution = settings?.resolution || node.settings?.resolution || '768P';
      const modelId = settings?.modelId || batchModelId || '';
      return { title: node.title || '镜头', duration, credits: Number(videoCreditValue(duration, resolution, modelId)) || 0 };
    });
    const totalCredits = Math.round(rows.reduce((sum, row) => sum + row.credits, 0) * 10) / 10;
    const totalSeconds = rows.reduce((sum, row) => sum + row.duration, 0);
    if (rows.length > 1) {
      const detail = rows.slice(0, 8).map((row) => `${row.title} ${row.duration}s`).join('、') + (rows.length > 8 ? ` 等 ${rows.length} 个镜头` : '');
      const message = `本次将提交 ${rows.length} 个镜头，合计 ${totalSeconds} 秒，预计消耗 ${formatCredits(totalCredits)} 积分。各镜头时长：${detail}。批量生成不会自动统一时长，如需统一请先取消并调整卡片。`;
      const approved = typeof confirmAction === 'function'
        ? await confirmAction(message, { title: '确认批量生成', confirmLabel: `确认生成（${formatCredits(totalCredits)} 积分）` })
        : window.confirm(message);
      if (!approved) return;
    }
    generateNodes(pending, { modelId: batchModelId, onlyUnsubmitted: true });
  });
  batchModelSelect?.addEventListener('change', syncGenerateState);
  projectName?.addEventListener('click', beginProjectNameEdit);
  projectName?.addEventListener('keydown', (event) => {
    if (!projectNameEditing && (event.key === 'Enter' || event.key === 'F2')) {
      event.preventDefault();
      beginProjectNameEdit();
      return;
    }
    if (!projectNameEditing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void commitProjectNameEdit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelProjectNameEdit();
    }
  });
  projectName?.addEventListener('blur', () => {
    if (projectNameEditing) void commitProjectNameEdit();
  });

  document.querySelector('#clearStartFrame')?.addEventListener('click', () => removeFrameBinding('start'));
  document.querySelector('#clearEndFrame')?.addEventListener('click', () => removeFrameBinding('end'));

  for (const role of ['start', 'end']) {
    const input = document.querySelector(role === 'start' ? '#startFrame' : '#endFrame');
    input?.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file && input.dataset.canvasMediaSync !== '1') {
        const targetNode = selectedPromptNode();
        if (targetNode) void acceptComposerFiles([file], { targetNode, source: { role } });
      }
      setTimeout(() => {
        renderNodes();
        renderComposerAssets();
        persist();
      }, 0);
    });
  }

  function syncConnection() {
    const source = document.querySelector('#connection');
    const label = connectionState.querySelector('span');
    if (label) label.textContent = source?.textContent?.trim() || '模型状态未知';
    connectionState.style.color = source?.classList.contains('off') ? 'var(--canvas-danger)' : 'var(--canvas-success)';
  }

  function syncGenerateState() {
    const transportDisabled = Boolean(hiddenGenerate.disabled);
    const selectedNode = selectedPromptNode();
    const selectedUploading = Boolean(selectedNode && composerFileQueues.has(String(selectedNode.id || 'active-prompt')));
    const pending = unsubmittedPromptNodes();
    const hasExisting = promptNodes().some(node => jobsForPrompt(node).length > 0);
    const batchOverrideReady = Boolean(batchModelSelect?.value && canvasModelConfig(batchModelSelect.value)
      && (typeof providerConnected === 'undefined' || providerConnected));
    generateAllButton.disabled = preparingNodeGeneration || canvasSubmissionBusy() || transportDisabled && !batchOverrideReady || composerFileQueues.size > 0 || !pending.length;
    if (batchModelSelect) batchModelSelect.disabled = preparingNodeGeneration || canvasSubmissionBusy();
    generateAllButton.textContent = document.body.dataset.generationPreparing === 'true' ? (hiddenGenerate.textContent || '正在准备任务…') : composerFileQueues.size > 0 ? '素材保存中…' : !pending.length ? (hasExisting ? '已有任务，请勿重复提交' : '暂无待生成镜头') : hasExisting ? `生成剩余 ${pending.length} 个镜头` : '生成全部';
    generateAllButton.title = !pending.length && hasExisting ? '已创建任务的镜头不会重复提交；失败任务请在对应卡片重试' : generateAllButton.textContent;
    if (composerGenerate) {
      composerGenerate.disabled = transportDisabled || selectedUploading;
      const disabledReason = selectedUploading ? '参考素材正在保存，完成后即可生成。'
        : transportDisabled ? document.body.dataset.generationPreparing === 'true' ? `${hiddenGenerate.textContent || '正在准备任务'}，请稍候。`
          : typeof providerConnected !== 'undefined' && !providerConnected ? '视频模型暂不可用，请刷新页面检查连接。'
          : typeof modeReady === 'function' && !modeReady() ? '所选视频模型当前不可用，请重新选择模型。'
          : '当前任务暂不可提交，请等待任务准备完成或刷新页面。'
        : '';
      composerGenerate.dataset.disabledReason = disabledReason;
      const label = composerGenerate.querySelector('span');
      if (label) label.textContent = selectedUploading ? '素材保存中…' : '生成视频';
      composerGenerate.title = disabledReason || '生成当前镜头';
    }
    syncComposerGenerationFeedback();
  }

  const connectionSource = document.querySelector('#connection');
  if (connectionSource) new MutationObserver(syncConnection).observe(connectionSource, { childList: true, subtree: true, attributes: true });
  if (hiddenGenerate) new MutationObserver(syncGenerateState).observe(hiddenGenerate, { childList: true, subtree: true, attributes: true });
  for (const id of ['#videoModel', '#skillSelect', '#ratio', '#resolution']) {
    const source = document.querySelector(id);
    if (source) new MutationObserver(() => {
      renderComposerOptions();
    }).observe(source, { childList: true });
  }

  const hiddenError = document.querySelector('#error');
  if (hiddenError) new MutationObserver(() => {
    if (hiddenError.classList.contains('show') && hiddenError.textContent.trim()) showToast(hiddenError.textContent);
  }).observe(hiddenError, { childList: true, subtree: true, attributes: true });

  function normalizePersistedJob(item) {
    const request = item?.request && typeof item.request === 'object' ? item.request : {};
    const response = item?.response && typeof item.response === 'object' ? item.response : {};
    const task = response.task && typeof response.task === 'object' ? response.task : response;
    const url = String(item?.result_url || task?.content?.url || task?.output?.video_url || task?.output?.url || task?.video_url || task?.url || response?.url || '');
    const duration = Number(request.duration || 0);
    const requestedOperation = String(request.requested_operation || '').trim();
    const storedOperation = String(request.operation || '').trim();
    const operation = requestedOperation || (storedOperation === 'video_generate' ? '' : storedOperation);
    const isWanEdit = String(item.provider || '').toLowerCase() === 'aliyun-bailian' || operation === 'video_edit';
    const seedanceModelId = [request.model_id, request.provider_model, item.modelId, item.model]
      .map(canvasSeedanceModelId).find(Boolean) || '';
    const isSeedance = Boolean(seedanceModelId);
    const hasFrozenPrice = isSeedance || canvasWan30ModelId(request.model_id || item.modelId) || Boolean(request.channel_id || item.channel_id || item.provider === 'configured-channel' || canvasConfiguredModel(request.model_id || item.modelId));
    const savedCredits = (...values) => {
      for (const value of values) {
        if (value === undefined || value === null || value === '') continue;
        const number = Number(value);
        if (Number.isFinite(number) && number >= 0) return number;
      }
      return undefined;
    };
    const frozenMillis = savedCredits(request.charge_millis);
    const storedEstimate = hasFrozenPrice
      ? savedCredits(frozenMillis === undefined ? undefined : frozenMillis / 1000, response.billing?.reserved_credits, response.reserved_credits, task.reserved_credits, item.estimatedCredits)
      : Number(request.charge_millis) > 0 ? Number(request.charge_millis) / 1000 : undefined;
    const storedCharged = hasFrozenPrice
      ? savedCredits(response.billing?.charged_credits, response.charged_credits, task.charged_credits, item.chargedCredits)
      : Number(response.charged_credits ?? task.charged_credits);
    // A historical job must retain its recorded price, including zero. When
    // no billing amount survived, leave it unknown rather than reprice history.
    const estimatedCredits = hasFrozenPrice ? storedEstimate ?? storedCharged
      : duration ? (storedEstimate ?? (isWanEdit ? wanVideoCreditValue(duration) : videoCreditValue(duration, request.resolution || '768P', request.model_id))) : undefined;
    const rawStatus = String(item.status || 'succeeded').toLowerCase();
    const status = {
      pending: 'queued', submitted: 'queued', submitting: 'queued', queueing: 'queued', preparing: 'queued',
      processing: 'running', completed: 'succeeded', success: 'succeeded', fail: 'failed', expired: 'failed',
      submission_unknown: 'queued', read_attention: 'running', canceled: 'cancelled',
    }[rawStatus] || rawStatus;
    const confirmedTerminal = ['failed', 'cancelled'].includes(status) || (status === 'succeeded' && Boolean(url));
    const backendStates = [response, task];
    const submissionUncertain = !confirmedTerminal && (rawStatus === 'submission_unknown'
      || backendStates.some(value => value.submission_uncertain === true || value.provider_submission_unknown === true
        || value.submission_state === 'unknown' || value.status === 'submission_unknown'));
    const pollingUncertain = !confirmedTerminal && !submissionUncertain && (rawStatus === 'read_attention'
      || backendStates.some(value => value.polling_uncertain === true || value.status === 'read_attention'
        || value.read_state === 'attention' || value.error_code === 'provider_read_attention'));
    const persistedProgress = normalizeJobProgress(task.progress ?? task.progress_percent ?? response.progress ?? response.progress_percent ?? item.progress);
    const progress = status === 'succeeded' ? 100 : persistedProgress;
    const spec = [canvasResolutionLabel(request.resolution), duration ? `${duration}s` : '', request.ratio].filter(Boolean).join(' / ');
    const publicModelId = seedanceModelId || String(request.model_id || item.modelId || '');
    const quotaFailure = videoDailyQuotaFailure({status, modelId: publicModelId}, item, response);
    const requestedCanvasNodeId = String(request.canvas_client_node_id || '');
    const legacyNodeId = String(request.node_id || '');
    const isRetired = retiredStoryboardJob({canvasNodeId: requestedCanvasNodeId, request,
      storyboardId: item.storyboard_id, storyShotId: item.shot_id, createdAt: item.created_at});
    let canvasNodeId = isRetired ? requestedCanvasNodeId || legacyNodeId : requestedCanvasNodeId || (state.nodes.some((node) => node.type === 'prompt' && String(node.id) === legacyNodeId) ? legacyNodeId : '');
    if (!isRetired && !state.nodes.some((node) => node.type === 'prompt' && String(node.id) === canvasNodeId)) {
      const storyboardId = String(item.storyboard_id || request.storyboard_id || '');
      const shotId = String(item.shot_id || request.shot_id || '');
      const matches = storyboardId && shotId ? state.nodes.filter((node) => node.type === 'prompt'
        && String(node.canonicalStoryboardId || '') === storyboardId
        && String(node.canonicalStoryboardShotId || '') === shotId) : [];
      if (matches.length === 1) canvasNodeId = String(matches[0].id);
    }
    const persistedJob = {
      clientId: `local:${item.id}`,
      localJobId: String(item.id || ''),
      id: String(item.upstream_id || item.id || ''),
      upstreamTaskId: String(item.upstream_id || ''),
      prompt: String(request.prompt || ''),
      status,
      submissionUncertain,
      pollingUncertain,
      provider: String(item.provider || ''),
      model: String(item.model || '视频输出'),
      url,
      spec,
      canvasNodeId,
      storyboardId: String(item.storyboard_id || request.storyboard_id || ''),
      storyShotId: String(item.shot_id || request.shot_id || ''),
      shotNumber: normalizeShotNumber(request.shot_number),
      episodeNumber: normalizeShotNumber(request.episode_number),
      shotTitle: String(request.shot_title || ''),
      customName: normalizeTaskName(request.output_name, ''),
      canvasMode: String(request.canvas_mode || ''),
      generateType: String(request.generate_type || ''),
      modelId: publicModelId,
      quotaFailure,
      operation,
      sourceJobId: String(request.source_job_id || ''),
      createdAt: String(item.created_at || ''),
      request,
      mediaKind: /^audio\//i.test(String(item.kind || '')) ? 'audio' : 'video',
      mediaProbe: normalizeMediaProbe(item?.media_probe || response?.media_probe || task?.media_probe),
      progress,
      upscaleStage: String(task.upscale_stage || response.upscale_stage || ''),
      upscaleOutputResolution: String(task.output_resolution || response.output_resolution || ''),
      upscaleRetryable: (task.upscale_retryable ?? response.upscale_retryable) === true,
      progressSource: status === 'succeeded' ? 'final' : progress === null ? '' : 'provider',
      eta: Number(task.estimated_remaining_seconds ?? response.estimated_remaining_seconds ?? 0),
      estimatedCredits,
      chargedCredits: status === 'succeeded' ? (Number.isFinite(storedCharged) ? storedCharged : estimatedCredits) : undefined,
      // 上游失败原因有时是 {message} 对象，直接 String() 会变成「[object Object]」，
      // 画布卡片就只剩「生成失败」看不出原因（402 余额不足等）。这里统一取可读文本。
      error: status === 'succeeded' && Boolean(item.status) && Boolean(url) ? ''
        : quotaFailure || (() => {
          const raw = item.error;
          const text = raw && typeof raw === 'object' ? String(raw.message || raw.error || '') : String(raw || '');
          return text || String(item.error_message || response.upstream?.error?.message || task.error?.message || '');
        })(),
      persisted: true,
    };
    return Object.assign(persistedJob, dreaminaPlaybackPatch(persistedJob, item));
  }

  let restoringCanvasJobs = false;
  let initialCanvasJobs = null;
  let startupCanvasViewPending = true;
  async function restoreCanvasJobs() {
    if (restoringCanvasJobs) return;
    restoringCanvasJobs = true;
    let loadedPage = false;
    try {
      const knownStatuses = new Set(['pending', 'submitted', 'submitting', 'queued', 'queueing', 'preparing', 'running', 'processing', 'succeeded', 'success', 'completed', 'failed', 'fail', 'cancelled', 'canceled', 'expired', 'submission_unknown', 'read_attention']);
      let offset = 0;
      for (;;) {
        const data = await getJSON(`/api/jobs?kind=video&project_id=${encodeURIComponent(projectKey)}&limit=200&offset=${offset}`);
        if (!Array.isArray(data.jobs)) throw new Error('历史视频响应不完整，请稍后重试');
        loadedPage = true;
        const page = data.jobs;
        const restorable = page.filter((item) => knownStatuses.has(String(item.status || '').toLowerCase()));
        let historyChanged = false;
        const matched = new Set();
        const fresh = [];
        for (const item of restorable) {
          const incoming = normalizePersistedJob(item);
          const identity = String(incoming.request?.node_id || '');
          const previous = [...currentJobs(), ...fresh].find(job =>
            (incoming.localJobId && String(job.localJobId || '') === incoming.localJobId)
            || (incoming.id && String(job.id || '') === incoming.id)
            || (identity.startsWith('submit:') && identity === String(job.clientRequestId || `submit:${job.submissionItemId || job.clientId || ''}`)));
          if (!previous) { fresh.push(incoming); continue; }
          if (matched.has(previous)) continue;
          matched.add(previous);
          if (cancelledVideoGeneration(previous) && videoGenerationJobId(incoming) === videoGenerationJobId(previous) && incoming.status !== 'cancelled') continue;
          if (previous.quotaFailure && incoming.localJobId === previous.localJobId && incoming.status !== 'failed') continue;
          const previousPhase = previous.dreaminaUpscaleStatus;
          const incomingPhase = incoming.dreaminaUpscaleStatus;
          if ((previousPhase && !incomingPhase) || (previousPhase === 'succeeded' && incomingPhase !== 'succeeded') ||
              (previousPhase === 'failed' && incomingPhase === 'pending')) continue;
          const update = {localJobId: incoming.localJobId, id: incoming.id,
            quotaFailure: incoming.quotaFailure || previous.quotaFailure,
            status: incoming.status, progress: incoming.progress, progressSource: incoming.progressSource,
            url: incoming.url || previous.url || '', error: incoming.error || '',
            queueMessage: '', submissionUncertain: incoming.submissionUncertain, pollingUncertain: incoming.pollingUncertain};
          if (incomingPhase) Object.assign(update, {
            dreaminaUpscaleStatus: incomingPhase, dreaminaOriginalUrl: incoming.dreaminaOriginalUrl || previous.dreaminaOriginalUrl,
            dreaminaMediaVersion: incoming.dreaminaMediaVersion || (incomingPhase === previousPhase ? previous.dreaminaMediaVersion : ''),
            canCancelGeneration: false,
          });
          historyChanged = historyChanged || Object.keys(update).some(key => previous[key] !== update[key]);
          Object.assign(previous, update);
        }
        const restored = fresh;
        if (restored.length || historyChanged) {
          jobs = [...currentJobs(), ...restored];
          const independentJobs = currentJobs().filter((item) => jobVisibleOnCanvas(item) && !state.nodes.some((node) => node.type === 'prompt' && String(node.id) === String(item.canvasNodeId || '')));
          restored.forEach((job) => {
            if (!jobVisibleOnCanvas(job)) return;
            const legacyKey = `persisted-${job.localJobId}`;
            if (!state.outputPositions[job.clientId] && state.outputPositions[legacyKey]) state.outputPositions[job.clientId] = state.outputPositions[legacyKey];
            if (!state.outputSizes[job.clientId] && state.outputSizes[legacyKey]) state.outputSizes[job.clientId] = state.outputSizes[legacyKey];
            if (!state.outputNames[job.clientId] && state.outputNames[legacyKey]) state.outputNames[job.clientId] = state.outputNames[legacyKey];
            const independentIndex = independentJobs.indexOf(job);
            if (independentIndex >= 0 && !state.outputPositions[job.clientId]) outputPosition(job, independentIndex, independentJobs);
            syncOutputNameAliases(job);
            scheduleJobCanvasMetadataSync(job);
          });
          renderJobs();
          if (restored.length) persist();
          if (currentJobs().some((job) => (job.id && !['succeeded', 'failed', 'cancelled'].includes(job.status)) || (job.submissionUncertain && videoGenerationJobId(job)))) {
            if (!pollTimer) pollTimer = setInterval(pollAll, 3500);
            pollAll();
          }
        }
        if (!data.has_more || !page.length) break;
        offset += page.length;
      }
      return true;
    } catch (error) {
      showToast(`历史视频读取失败：${error.message}`);
      return false;
    } finally {
      restoringCanvasJobs = false;
      if (startupCanvasViewPending && loadedPage) {
        startupCanvasViewPending = false;
        if (!storyboardEpisodeImport) setTimeout(restoreCanvasStartupView, 50);
      }
    }
  }
  setInterval(() => { if (!document.hidden) restoreCanvasJobs(); }, 60000);

  try {
    const originalRenderJobs = renderJobs;
    renderJobs = function renderJobsWithCanvas() {
      const list = currentJobs();
      let namesChanged = false;
      for (const job of list) {
        if (!jobVisibleOnCanvas(job)) continue;
        if (!job.createdAt && (!job.persisted || !state.canvasHistoryClearedAt)) job.createdAt = new Date().toISOString();
        namesChanged = syncOutputNameAliases(job) || namesChanged;
        job.displayName = outputDisplayName(job);
        scheduleJobCanvasMetadataSync(job);
        refreshOpenDreaminaVideoDialog(job);
      }
      announceCanvasJobFailures(list);
      if(!window.DreammanCanvas)originalRenderJobs();else for(const job of list)if(!job.clientId)job.clientId=localJobKey();
      renderNodes();
      if (namesChanged) persist();
    };
  } catch (_) {}

  try {
    const originalRenderReferences = renderReferences;
    renderReferences = function renderReferencesWithCanvas() {
      originalRenderReferences();
    };
  } catch (_) {}

  const CANVAS_CLOUD_PROXY_RE = /^https?:\/\/imageproxy\.zhongzhuan\.chat\/api\/proxy\/image\//i;
  async function cloudifyCanvasImageRefs(refs, label = '参考图') {
    const pairs = [];
    (Array.isArray(refs) ? refs : []).forEach((ref) => {
      if (!ref || ref.kind !== 'image') return;
      const url = String(ref.url || '').trim();
      if (!url && !ref.assetId) return;
      if (CANVAS_CLOUD_PROXY_RE.test(url)) return;
      pairs.push({ ref, index: pairs.length });
    });
    if (!pairs.length) return 0;
    try {
      const data = await getJSON('/api/media/cloudify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: pairs.map(({ ref, index }) => ({
          index, url: ref.url || '', assetId: ref.assetId || '',
          referenceId: ref.referenceId || '', name: ref.name || '',
        })) }),
      });
      let changed = 0;
      (Array.isArray(data?.results) ? data.results : []).forEach((entry) => {
        const pair = pairs.find((p) => p.index === Number(entry?.index));
        if (!pair || !entry?.url) return;
        pair.ref.url = entry.url;
        pair.ref.thumbnailUrl = entry.url;
        pair.ref.cloudified = true;
        changed += 1;
      });
      if (changed) showToast(`已将 ${changed} 个${label}预上传到云端`);
      return changed;
    } catch (error) {
      console.warn('[canvas] 素材预上传失败，保留原地址：', error);
      return 0;
    }
  }
  async function cloudifyCanvasNodes(nodes) {
    for (const node of (Array.isArray(nodes) ? nodes : [])) {
      const refs = Array.isArray(node?.mediaRefs) ? node.mediaRefs : [];
      if (!refs.length) continue;
      const changed = await cloudifyCanvasImageRefs(refs);
      if (changed && typeof node.importedRefsBaseline === 'string') {
        node.importedRefsBaseline = referenceSyncFingerprint(refs);
      }
    }
  }

  function referenceSyncFingerprint(refs) {
    return JSON.stringify((refs || []).map(item => [item.referenceId || '', item.assetId || '', item.url || '', item.kind || 'image']));
  }

  let lateStationRefresh = null;
  function refreshLateStationReferences(targets = promptNodes(), { modelId = '', settingsSnapshot = null } = {}) {
    if (lateStationRefresh) return lateStationRefresh.then(() => refreshLateStationReferences(targets, { modelId, settingsSnapshot }));
    const candidates = targets.filter(node => node.canonicalStoryboardId && node.canonicalStoryboardShotId
      && node.referenceSelectionReview?.required !== true
      && !(node.mediaRefs || []).some(ref => ref.isPositioning || ref.role === 'positioning')
      && !jobsForPrompt(node).length);
    if (!candidates.length) return Promise.resolve();
    lateStationRefresh = (async () => {
      const handoff = window.DreammanStoryboardHandoff;
      const data = await getJSON(`/api/extracted-assets?projectId=${encodeURIComponent(projectKey)}`);
      const assets = Array.isArray(data) ? data : data.assets || data.data;
      if (!Array.isArray(assets)) throw new Error('项目素材列表不完整');
      // /api/extracted-assets 下发的主键是 id（老数据个别带 asset_id），只认 asset_id
      // 会让自动补站位图永远匹配 0 条，这里用 id 兜底。
      const stations = assets.filter(asset => asset.type === '人物站位' && (asset.station_signature || asset.source_shot_ids?.length)
        && (asset.asset_id || asset.id) && asset.image_url && !['queued','running','generating','failed'].includes(asset.status))
        .map(asset => ({name:asset.name, kind:'image', assetId:asset.asset_id || asset.id, url:asset.image_url,
          isPositioning:true, stationSignature:asset.station_signature,
          sceneName:String(asset.ref_scene_name || asset.scene_name || asset.source_heading || '').trim(),
          sourceShotIds:asset.source_shot_ids || asset.sourceShotIds || [], episodes:asset.episodes || []}));
      if (!stations.length) return;
      const boards = new Map();
      for (const id of new Set(candidates.map(node => node.canonicalStoryboardId))) {
        const result = await getJSON(`/api/storyboards/${encodeURIComponent(id)}`);
        if (String(result.storyboard?.project_id || '') !== projectKey) throw new Error('分镜项目不匹配');
        boards.set(id,result.storyboard);
      }
      let changed = false;
      for (const node of candidates) {
        if (!state.nodes.includes(node) || jobsForPrompt(node).length || composerFileQueues.has(node.id)
          || pendingComposerFiles.has(node.id)) continue;
        const shot = boards.get(node.canonicalStoryboardId)?.shots?.find(shot => shot.id === node.canonicalStoryboardShotId);
        if (!shot || shot.metadata?.previs || shot.metadata?.reference_selection_review?.required === true) continue;
        const task = handoff.taskFromStoryboardShot(shot,0);
        // Auto-fill only untouched imported prompts. A manual edit always wins.
        const baseline = node.importedPromptBaseline ?? handoff.composeTaskPrompt(task,node.mediaRefs || []);
        if (node.prompt !== baseline || (node.importedRefsBaseline
          && node.importedRefsBaseline !== referenceSyncFingerprint(node.mediaRefs))) continue;
        // 镜头与站位对应关系：签名/镜头号精确命中优先；没有签名时按「集 + 场景头」匹配。
        // 场景头比较只取标题部分（镜头里的场景常带一长串括号描述），并取最长的命中，
        // 避免「山神庙」把「山神庙檐下」的站位吃掉；命中不唯一就不补，宁缺勿错。
        const normScene = value => String(value || '').replace(/[（(].*$/u, '')
          .replace(/[\s，,。；;：:、|｜/\\【】\[\]{}<>《》“”"'·—_-]+/gu, '').toLowerCase();
        const epNum = value => { const m = String(value || '').match(/\d+/); return m ? Number(m[0]) : null; };
        const shotIds = new Set((task.details?.source_shot_ids || []).map(String));
        const signature = String(task.details?.station_signature || '');
        const shotEp = epNum(task.details?.episode ?? task.metadata?.source_episode);
        const sceneKey = normScene(task.details?.scene || shot.title || '');
        const exact = stations.filter(ref => {
          const refEps = (ref.episodes || []).map(epNum).filter(v => v != null);
          if (shotEp != null && refEps.length && !refEps.includes(shotEp)) return false;
          return (ref.sourceShotIds || []).some(id => shotIds.has(String(id)))
            || (signature && ref.stationSignature === signature);
        });
        let matched = exact;
        if (!matched.length && sceneKey) {
          const sceneHits = stations.filter(ref => {
            const refEps = (ref.episodes || []).map(epNum).filter(v => v != null);
            if (shotEp != null && refEps.length && !refEps.includes(shotEp)) return false;
            const key = normScene(ref.sceneName);
            return !!key && (sceneKey === key || sceneKey.startsWith(key) || sceneKey.includes(key));
          });
          if (sceneHits.length) {
            const maxLen = Math.max(...sceneHits.map(ref => normScene(ref.sceneName).length));
            matched = sceneHits.filter(ref => normScene(ref.sceneName).length === maxLen);
          }
        }
        if (matched.length !== 1) continue;
        if ((node.mediaRefs || []).some(ref => ref.assetId === matched[0].assetId && ref.url === matched[0].url)) continue;
        const selected = handoff.selectCurrentShotImageRefs(task,matched,shot,1);
        const station = selected.find(ref => ref.isPositioning);
        if (!station) continue;
        const issue = videoReferenceLimitIssue([station,...(node.mediaRefs || [])], modelId || settingsSnapshot?.get(node.id)?.modelId || node.settings?.modelId,
            {requireImage:false,mode:'reference'});
        if (issue) {
          if (settingsSnapshot) throw new Error(`“${node.title}”补入站位图后：${issue}`);
          continue;
        }
        const refs = [station,...(node.mediaRefs || [])].map((ref,index) => ({...ref,order:index,primary:index===0,fileAlias:`文件${index+1}`}));
        await cloudifyCanvasImageRefs(refs, '站位图');
        node.mediaRefs = normalizeMediaRefs(refs);
        node.prompt = handoff.composeTaskPrompt(task,node.mediaRefs);
        node.importedPromptBaseline = node.prompt;
        node.importedRefsBaseline = referenceSyncFingerprint(node.mediaRefs);
        node.settings = normalizePromptSettings({...node.settings,mode:'reference'},node.prompt,node.mediaRefs);
        if (settingsSnapshot?.has(node.id)) settingsSnapshot.set(node.id, { ...settingsSnapshot.get(node.id), mode: 'reference' });
        changed = true;
      }
      if (changed) {
        syncLegacyPrompts(); renderNodes();
        if (selectedPromptNode()) { hydrateComposerFromNode(selectedPromptNode(),{restoreMedia:true}); syncComposerPrompt(); }
        persist(true);
      }
    })().finally(() => {lateStationRefresh = null;});
    return lateStationRefresh;
  }
  setInterval(() => {
    if (!document.hidden && remoteWorkbenchReady && !remoteWorkbenchConflict && !storyboardReplacementPreviewPending)
      refreshLateStationReferences([selectedPromptNode()].filter(Boolean)).catch(error => console.warn('站位素材同步稍后重试',error.message));
  },60000);

  function isEmptyAutoStarter(node) {
    return node.autoStarter === true && node.type === 'prompt'
      && /^视频\d+$/.test(node.title || '') && !String(node.prompt || '').trim()
      && !(node.mediaRefs || []).length && !node.canonicalStoryboardId
      && !pendingComposerFiles.has(node.id) && !composerFileQueues.has(node.id)
      && !jobsForPrompt(node).length;
  }

  function isUnusedStarter(node) {
    return /^视频0?1$/.test(node.title || '') && isEmptyAutoStarter(node);
  }

  function canonicalStoryboardImportKey(board = {}) {
    const storyboardId = String(board.id || board.storyboard_id || '').trim();
    const revision = Math.max(0, Math.floor(Number(board.revision) || 0));
    return storyboardId ? `storyboard:${storyboardId}:revision:${revision}` : '';
  }

  // 历史故事板可能没有 shot.id，必须有一套统一的镜头身份规则，
  // 否则单集导入会把已有镜头当成新镜头、覆盖时又找不到旧卡片。
  function canonicalSceneKey(shot) {
    return String(shot?.metadata?.source_scene_key || '').trim();
  }

  function canonicalShotEpisode(shot) {
    const source = 'workflow-compat-storyboard';
    if (shot?.metadata?.source && shot.metadata.source !== source) return null;
    const raw = shot?.metadata?.source_episode ?? shot?.details?.episode ?? canonicalSceneKey(shot).split(':')[0];
    const episode = String(raw ?? '');
    return /^(0|[1-9]\d*)$/.test(episode) && Number.isSafeInteger(Number(episode)) ? Number(episode) : null;
  }

  function canonicalShotId(shot, index = 0) {
    const explicit = String(shot?.id || shot?.shot_id || '').trim();
    if (explicit) return explicit;
    const sceneKey = canonicalSceneKey(shot);
    if (sceneKey) return sceneKey;
    const legacy = String(shot?.metadata?.legacy_shot_id || '').trim();
    if (legacy) return legacy;
    const episode = canonicalShotEpisode(shot);
    const position = Number.isFinite(Number(shot?.position)) ? Number(shot.position) + 1 : index + 1;
    return episode === null ? `position-${position}` : `${episode}-${position}`;
  }

  function canonicalShotAliases(shot, index = 0) {
    const aliases = new Set();
    const add = value => { const text = String(value ?? '').trim(); if (text) aliases.add(text); };
    add(shot?.id);
    add(shot?.shot_id);
    add(canonicalSceneKey(shot));
    add(shot?.metadata?.legacy_shot_id);
    add(canonicalShotId(shot, index));
    const episode = canonicalShotEpisode(shot);
    const position = Number.isFinite(Number(shot?.position)) ? Number(shot.position) + 1 : index + 1;
    if (episode !== null) {
      add(`${episode}-${position}`);
      add(`${episode}-${index + 1}`);
    }
    add(`position-${position}`);
    return [...aliases];
  }

  function canonicalShotMatches(shot, target, index = 0) {
    const id = String(target ?? '').trim();
    return Boolean(id) && canonicalShotAliases(shot, index).includes(id);
  }

  function confirmedShotMediaRefs(shot = {}) {
    const metadata = shot.metadata && typeof shot.metadata === 'object' ? shot.metadata : {};
    const stored = Array.isArray(metadata.media_refs)
      ? metadata.media_refs
      : (Array.isArray(metadata.mediaRefs) ? metadata.mediaRefs : []);
    return normalizeMediaRefs(stored.map(item => ({ ...item, kind: item?.kind || 'image' }))).map((item, index) => ({
      ...item,
      confirmed: true,
      primary: Boolean(stored[index]?.primary || (!stored.some(value => value?.primary) && index === 0)),
      order: Number.isFinite(Number(stored[index]?.order)) ? Number(stored[index].order) : index,
    }));
  }

  function scopedStoryboardShots(board, {storyboardId, revision, episodes}) {
    const source = 'workflow-compat-storyboard';
    if (String(board.id || '') !== storyboardId || Number(board.revision) !== revision ||
        String(board.project_id || '') !== projectKey || String(board.settings?.source_project_id || '') !== projectKey ||
        board.settings?.source !== source) throw new Error('分镜版本已变化，请返回分镜页重新选择');
    const allShots = Array.isArray(board.shots) ? board.shots : [];
    const sceneKeys = Array.isArray(board.settings?.workflow_import_scene_keys)
      ? new Set(board.settings.workflow_import_scene_keys.map(String)) : null;
    const selected = new Set(episodes);
    const shotEpisode = canonicalShotEpisode;
    const selectedShots = allShots.filter(shot => sceneKeys?.has(canonicalSceneKey(shot)));
    const selectedIds = selectedShots.map((shot, index) => canonicalShotId(shot, index));
    if (!selectedShots.length || !sceneKeys || selectedShots.length !== sceneKeys.size || selectedIds.some(id => !id) ||
        new Set(selectedIds).size !== selectedIds.length ||
        selectedShots.some(shot => !selected.has(shotEpisode(shot))) ||
        episodes.some(episode => !selectedShots.some(shot => shotEpisode(shot) === episode))) {
      throw new Error('故事板镜头与所选集数不一致，请返回分镜页重试');
    }
    return {allShots, selectedShots, selectedIds, shotEpisode, selected};
  }

  function storyboardReplacementPlan(board, scope) {
    const {storyboardId, episodes} = scope;
    const {allShots, selectedShots, selectedIds, shotEpisode, selected} = scopedStoryboardShots(board, scope);
    const shotByAlias = new Map();
    allShots.forEach((shot, index) => canonicalShotAliases(shot, index).forEach(alias => {
      if (!shotByAlias.has(alias)) shotByAlias.set(alias, shot);
    }));
    const nodeEpisode = node => {
      if (node.type !== 'prompt' || String(node.canonicalStoryboardId || '') !== storyboardId ||
          !String(node.canonicalStoryboardShotId || '')) return null;
      const shot = shotByAlias.get(String(node.canonicalStoryboardShotId));
      if (shot) return shotEpisode(shot);
      const savedEpisode = node.canonicalStoryboardEpisode ?? (Number(node.sourceEpisodeNumber) > 0 ? Number(node.sourceEpisodeNumber) : null);
      return Number.isSafeInteger(savedEpisode) ? savedEpisode : null;
    };
    const key = canonicalStoryboardImportKey(board);
    const oldNodes = state.nodes.filter(node => selected.has(nodeEpisode(node)));
    const counts = episodes.map(episode => ({episode,
      oldCount: oldNodes.filter(node => nodeEpisode(node) === episode).length,
      newCount: selectedShots.filter(shot => shotEpisode(shot) === episode).length}));
    const duplicate = oldNodes.length === selectedShots.length && oldNodes.every(node =>
      node.storyboardReplacementKey === key && selectedShots.some((shot, index) =>
        canonicalShotMatches(shot, node.canonicalStoryboardShotId, index))) &&
      new Set(oldNodes.map(node => String(node.canonicalStoryboardShotId))).size === selectedIds.length;
    if (!duplicate && counts.some(row => row.oldCount === 0)) {
      const absent = counts.filter(row => !row.oldCount).map(row => '第' + row.episode + '集');
      throw new Error(absent.join('、') + '尚未关联画布卡片，请先使用“导入视频画布”');
    }
    return {oldNodes, selectedShots, selectedIds, shotEpisode, duplicate, counts, key};
  }

  async function scopedCanvasStoryboardBaseline(action) {
    if (storyboardReplacementSaving || !remoteWorkbenchReady || remoteWorkbenchConflict || !canvasAccountIsActive()) {
      throw new Error('请先完成当前项目的画布同步，再' + action);
    }
    if (!await initialCanvasJobs) throw new Error('历史视频尚未读取完成，请刷新后再' + action);
    if (remoteWorkbenchSavePromise) await remoteWorkbenchSavePromise;
    if (remoteWorkbenchConflict || !remoteWorkbenchReady) throw new Error('请先处理画布保存冲突，再' + action);
    return {fingerprint: remoteWorkbenchFingerprint(), revision: remoteWorkbenchRevision};
  }

  async function assertScopedCanvasStoryboardCurrent(scope, baseline) {
    const latest = await getJSON(`/api/storyboards/${encodeURIComponent(scope.storyboardId)}`);
    if (String(latest.storyboard?.id || '') !== scope.storyboardId ||
        String(latest.storyboard?.project_id || '') !== projectKey ||
        Number(latest.storyboard?.revision) !== scope.revision) {
      throw new Error('分镜版本已变化，请返回分镜页重新选择');
    }
    if (remoteWorkbenchRevision !== baseline.revision || baseline.fingerprint !== remoteWorkbenchFingerprint() ||
        remoteWorkbenchSavePromise || storyboardReplacementSaving || !canvasAccountIsActive()) {
      throw new Error('画布已变化，请刷新后重试');
    }
  }

  async function importStoryboardEpisode(board, scope) {
    if (scope?.episodes?.length !== 1) throw new Error('请选择一集分镜后重试');
    const baseline = await scopedCanvasStoryboardBaseline('导入本集');
    if (episodeWorkbenchDirty || (previousEpisodeWorkbench && episodeWorkbenchNodes !== JSON.stringify([state.nodes, state.groups]))) {
      throw new Error('画布有未同步的修改，请完成同步后重新导入本集');
    }
    const {selectedShots, shotEpisode} = scopedStoryboardShots(board, scope);
    const linked = new Set();
    for (const node of state.nodes) {
      if (node.type === 'prompt' && String(node.canonicalStoryboardId || '') === scope.storyboardId) {
        linked.add(String(node.canonicalStoryboardShotId || ''));
      }
    }
    for (const job of currentJobs()) {
      if (String(job.storyboardId || job.request?.storyboard_id || '') === scope.storyboardId && jobVisibleOnCanvas(job)) {
        linked.add(String(job.storyShotId || job.request?.shot_id || ''));
      }
    }
    const missing = selectedShots.filter((shot, index) => !canonicalShotAliases(shot, index).some(id => linked.has(id)));
    await assertScopedCanvasStoryboardCurrent(scope, baseline);
    if (!missing.length) {
      // Completing a no-op must not trigger a workbench write for derived view data.
      lastRemoteWorkbenchFingerprint = remoteWorkbenchFingerprint();
      persist(true);
      showToast('本集分镜已在画布中');
      return {imported: false, duplicate: true, nodeCount: 0, skippedNodeCount: selectedShots.length};
    }

    const prepared = await importCanonicalStoryboard(board, {selectedShots: missing, oldNodes: [], shotEpisode, appendOnly: true});
    const right = visualNodes().reduce((edge, node) => Math.max(edge, node.x + node.width), 0);
    const firstX = Math.min(...prepared.importedNodes.map(node => node.x));
    const offsetX = Math.max(0, right + 80 - firstX);
    const newNodes = prepared.importedNodes.map(node => ({...node, x: node.x + offsetX}));
    // Existing saved records can carry legacy fields and independently grouped
    // outputs. Copy those records verbatim, then append only the new cards.
    const savedWorkbench = previousEpisodeWorkbench || remoteWorkbenchState();
    const snapshot = {...savedWorkbench,
      nodes: [...savedWorkbench.nodes, ...portableWorkbenchValue(newNodes)],
      shotNumberCursor: normalizeShotNumber(prepared.next.shotNumberCursor)};
    await saveScopedStoryboardSnapshot(snapshot, baseline.revision, '导入本集', canonical => {
      const savedNodes = canonical.nodes;
      if (savedNodes.length !== snapshot.nodes.length || savedNodes.some((node, i) => node.id !== snapshot.nodes[i].id) ||
          Object.keys(savedWorkbench).some(key => key !== 'nodes' && key !== 'shotNumberCursor' &&
            JSON.stringify(savedWorkbench[key]) !== JSON.stringify(canonical[key])) ||
          savedWorkbench.nodes.some((node, i) => JSON.stringify(node) !== JSON.stringify(savedNodes[i]))) {
        throw new Error('画布返回的保存内容有变化，请刷新后核对本集导入结果');
      }
      remember();
      state.nodes = [...state.nodes, ...savedNodes.slice(savedWorkbench.nodes.length)];
      state.shotNumberCursor = snapshot.shotNumberCursor;
    });
    syncLegacyPrompts();
    renderNodes();
    const skippedNodeCount = selectedShots.length - newNodes.length;
    showToast('已导入第' + scope.episodes[0] + '集的 ' + newNodes.length + ' 张分镜卡片' +
      (skippedNodeCount ? '，跳过 ' + skippedNodeCount + ' 张已在画布中的卡片' : ''));
    return {imported: true, duplicate: false, storyboardId: scope.storyboardId, revision: scope.revision,
      nodeCount: newNodes.length, skippedNodeCount};
  }

  async function replaceCanonicalStoryboard(board, scope, options = {}) {
    const baseline = await scopedCanvasStoryboardBaseline('替换分镜');
    const plan = storyboardReplacementPlan(board, scope);
    // 旧版本这里遇到“同一 revision 已替换过”会直接短路返回，用户再点一次替换
    // 就什么都不发生。替换本来就是显式覆盖操作，确认后应允许重新替换刷新卡片。
    const rows = plan.counts.map(({episode, oldCount, newCount}) => '第' + episode + '集 ' + oldCount + ' 张 → ' + newCount + ' 张');
    // 导入入口已经弹过“覆盖/追加/取消”，这里不再重复询问。
    const approved = options.skipConfirm || await confirmAction(rows.join('；') + '。旧卡片会移出画布，已有任务和视频保留。替换完成后可撤销。', {
      title: '替换相应画布内容', confirmLabel: '确认替换',
    });
    if (!approved) return {imported: false, cancelled: true};
    await assertScopedCanvasStoryboardCurrent(scope, baseline);
    if (plan.oldNodes.some(node => pendingComposerFiles.has(node.id) || composerFileQueues.has(node.id))) {
      throw new Error('所选集数有素材正在上传，请处理完再替换');
    }
    const prepared = await importCanonicalStoryboard(board, plan);
    const replacedAt = Date.now();
    const retired = {...state.retiredStoryboardPrompts};
    const removeKeys = new Set();
    for (const node of plan.oldNodes) {
      retired[node.id] = {storyboardId: scope.storyboardId, shotId: node.canonicalStoryboardShotId, replacedAt};
      removeKeys.add(node.id);
    }
    for (const job of currentJobs()) {
      if (!retiredStoryboardJob(job, retired)) continue;
      if (job.localJobId) removeKeys.add('job-local:' + job.localJobId);
      if (job.clientId) removeKeys.add('job-client:' + job.clientId);
    }
    const snapshot = portableWorkbenchValue({
      ...remoteWorkbenchState(),
      nodes: [...prepared.preservedNodes, ...prepared.importedNodes],
      groups: removeReplacedGroupKeys(state.groups, removeKeys),
      retiredStoryboardPrompts: retired,
      shotNumberCursor: normalizeShotNumber(prepared.next.shotNumberCursor),
    });
    await saveScopedStoryboardSnapshot(snapshot, baseline.revision, '替换', canonical => {
      if (!canonical.retiredStoryboardPrompts) throw new Error('未能确认替换结果，请刷新核对画布');
      remember();
      applyRemoteWorkbenchState(canonical);
    });
    syncLegacyPrompts();
    renderNodes();
    updateTransform();
    syncCanvasControls();
    const focus = prepared.importedNodes[0];
    if (focus) focusNode(focus.id);
    showToast('已替换 ' + plan.oldNodes.length + ' 张旧卡片，导入 ' + prepared.importedNodes.length + ' 张新版分镜');
    return {imported: true, duplicate: false, storyboardId: scope.storyboardId, revision: scope.revision,
      nodeCount: prepared.importedNodes.length, replacedNodeCount: plan.oldNodes.length};
  }

  async function importStoryboardEpisodeOverwrite(board, scope) {
    if (scope?.episodes?.length !== 1) throw new Error('请选择一集分镜后重试');
    return replaceCanonicalStoryboard(board, scope, {skipConfirm: true});
  }

  async function saveScopedStoryboardSnapshot(snapshot, expectedRevision, action, apply) {
    const serialized = JSON.stringify({state: snapshot, expected_revision: expectedRevision});
    if (new TextEncoder().encode(serialized).length > 16 * 1024 * 1024) {
      throw new Error('画布保存超过 16MB，请减少本次' + action + '的分镜');
    }
    clearTimeout(remoteWorkbenchSaveTimer);
    storyboardReplacementSaving = true;
    // Prevent interaction until the single revisioned write returns. Local
    // state is applied only after the server accepts the complete snapshot.
    const previouslyInert = document.body.inert;
    document.body.inert = true;
    try {
      const data = await getJSON(`/api/projects/${encodeURIComponent(projectKey)}/video-workbench-state`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: serialized,
      });
      if (!data?.saved || Number(data.revision) !== expectedRevision + 1 || !canvasAccountIsActive()) {
        throw new Error('未能确认' + action + '结果，请刷新核对画布');
      }
      const canonical = data.state_normalized ? data.state : snapshot;
      if (!Array.isArray(canonical?.nodes)) throw new Error('未能确认' + action + '结果，请刷新核对画布');
      apply(canonical);
      remoteWorkbenchRevision = Number(data.revision);
      lastRemoteWorkbenchFingerprint = remoteWorkbenchFingerprint();
      resetWorkbenchSyncRetry();
      persist(true);
    } catch (error) {
      if (Number(error?.status) === 409 || error?.data?.conflict) {
        throw new Error('另一设备已修改画布。请刷新后重试' + action);
      }
      throw error;
    } finally {
      storyboardReplacementSaving = false;
      document.body.inert = previouslyInert;
    }
  }

  async function importCanonicalStoryboard(board = {}, replacement = null, options = {}) {
    const handoff = window.DreammanStoryboardHandoff;
    if (!handoff?.taskFromStoryboardShot || !handoff?.buildCanvasState) {
      throw new Error('标准故事板转换模块尚未加载');
    }
    const append = options.append === true && !replacement;
    // 覆盖模式：用户明确选择“以本次导入为准”，必须绕过同版本重复导入的短路返回。
    const overwrite = options.overwrite === true && !replacement && !append;
    const storyboardId = String(board.id || board.storyboard_id || '').trim();
    const revision = Math.max(0, Math.floor(Number(board.revision) || 0));
    const allBoardShots = Array.isArray(board.shots) ? board.shots.filter(item => item && typeof item === 'object') : [];
    const importedSceneKeys = Array.isArray(board.settings?.workflow_import_scene_keys)
      ? new Set(board.settings.workflow_import_scene_keys.map(String)) : null;
    let shots = replacement?.selectedShots || (importedSceneKeys
      ? allBoardShots.filter(shot => importedSceneKeys.has(String(shot.metadata?.source_scene_key || '')))
      : allBoardShots);
    if (append) {
      // 追加模式：画布上已经存在的镜头（含已经生成视频的镜头）一律跳过，只补新镜头。
      const linked = new Set();
      for (const node of state.nodes) {
        if (node.type === 'prompt' && String(node.canonicalStoryboardId || '') === storyboardId) {
          linked.add(String(node.canonicalStoryboardShotId || ''));
        }
      }
      for (const job of currentJobs()) {
        if (String(job.storyboardId || job.request?.storyboard_id || '') === storyboardId && jobVisibleOnCanvas(job)) {
          linked.add(String(job.storyShotId || job.request?.shot_id || ''));
        }
      }
      shots = shots.filter((shot, index) => !canonicalShotAliases(shot, index).some(id => linked.has(id)));
    }
    const importedShotIds = new Set(shots.map((shot, index) => canonicalShotId(shot, index)));
    const importedShotAliases = new Set(shots.flatMap((shot, index) => canonicalShotAliases(shot, index)));
    const replacesNode = node => String(node.canonicalStoryboardId || '') === storyboardId &&
      (!importedSceneKeys || importedShotAliases.has(String(node.canonicalStoryboardShotId || '')));
    const importKey = canonicalStoryboardImportKey({ id: storyboardId, revision });
    if (!storyboardId) throw new Error('标准故事板缺少 storyboard_id');
    if (!shots.length) {
      if (append) {
        showToast('这些分镜已经在画布中，没有新增内容');
        return { imported: false, duplicate: true, importKey, storyboardId, revision, nodeCount: 0 };
      }
      throw new Error('标准故事板没有可导入的视频镜头');
    }

    const priorNodes = state.nodes.filter(node => String(node.storyboardImportKey || '') === importKey);
    if (!replacement && !append && !overwrite && priorNodes.length) {
      const focus = priorNodes.find(node => node.type === 'prompt') || priorNodes[0];
      if (focus) focusNode(focus.id);
      showToast(`“${board.name || '故事板'}”当前版本已经在画布中`);
      return { imported: false, duplicate: true, importKey, storyboardId, revision, nodeCount: priorNodes.length };
    }

    const replacedNodes = append ? [] : (replacement?.oldNodes || (overwrite
      ? state.nodes.filter(node => String(node.storyboardImportKey || '') === importKey || replacesNode(node))
      : state.nodes.filter(replacesNode)));
    const protectPrior = node => jobsForPrompt(node).length > 0 ||
      (node.importedPromptBaseline !== undefined && node.prompt !== node.importedPromptBaseline) ||
      (node.importedRefsBaseline !== undefined && referenceSyncFingerprint(node.mediaRefs) !== node.importedRefsBaseline);
    const priorShots = new Map();
    allBoardShots.forEach((shot, index) => canonicalShotAliases(shot, index).forEach(alias => {
      if (!priorShots.has(alias)) priorShots.set(alias, shot);
    }));
    const episodeNumber = value => /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
    const workflowImport = !replacement && importedSceneKeys?.size && board.settings?.source === 'workflow-compat-storyboard'
      && String(board.project_id || '') === projectKey && String(board.settings?.source_project_id || '') === projectKey
      && importedSceneKeys.size === shots.length && importedShotIds.size === shots.length && shots.every(shot => {
        const episode = episodeNumber(shot.metadata?.source_episode ?? shot.details?.episode);
        return episode !== null && episodeNumber(String(shot.metadata?.source_scene_key || '').split(':')[0]) === episode &&
          (!shot.metadata?.source || shot.metadata.source === 'workflow-compat-storyboard') &&
          (shot.details?.episode === undefined || episodeNumber(shot.details.episode) === episode);
      });
    const importedEpisodes = new Set(workflowImport ? shots.map(shot => episodeNumber(shot.metadata?.source_episode ?? shot.details?.episode)) : []);
    const staleNodes = workflowImport && !overwrite && !importedEpisodes.has(null) ? state.nodes.filter(node => {
      if (node.type !== 'prompt' || String(node.canonicalStoryboardId || '') !== storyboardId ||
          !node.canonicalStoryboardShotId || importedShotAliases.has(String(node.canonicalStoryboardShotId)) ||
          typeof node.importedPromptBaseline !== 'string' || node.prompt !== node.importedPromptBaseline ||
          typeof node.importedRefsBaseline !== 'string' || referenceSyncFingerprint(node.mediaRefs) !== node.importedRefsBaseline ||
          pendingComposerFiles.has(node.id) || composerFileQueues.has(node.id)) return false;
      const prior = priorShots.get(String(node.canonicalStoryboardShotId));
      // Missing canonical evidence cannot prove that a title or model setting was untouched.
      if (!prior) return false;
      const episodes = [node.canonicalStoryboardEpisode, prior.details?.episode, prior.metadata?.source_episode,
        ...(Number(node.sourceEpisodeNumber) > 0 ? [node.sourceEpisodeNumber] : [])]
        .filter(value => value !== undefined && value !== null).map(episodeNumber);
      if (!episodes.length || episodes.some(value => value === null || value !== episodes[0]) || !importedEpisodes.has(episodes[0])) return false;
      if (currentJobs().some(job => [job.canvasNodeId,job.request?.canvas_client_node_id,job.request?.node_id].some(id => String(id || '') === String(node.id)) ||
          ([job.storyboardId,job.storyboard_id,job.request?.storyboard_id].some(id => String(id || '') === storyboardId) &&
           [job.storyShotId,job.shot_id,job.request?.shot_id].some(id => String(id || '') === String(node.canonicalStoryboardShotId))))) return false;
      const priorTask = handoff.taskFromStoryboardShot({...prior, metadata:{...(prior.metadata || {}),
        model_id:prior.metadata?.model_id || prior.metadata?.modelId || board.settings?.routing || board.settings?.model_id || H3_VIDEO_MODEL_ID}}, 0);
      const expectedSettings = normalizePromptSettings({modelId:priorTask.modelId, skillId:'', mode:'reference',
        sound:true, keepOriginalSound:true, duration:priorTask.duration, durationSource:'content', resolution:priorTask.resolution,
        resolutionSource:'manual', ratio:priorTask.ratio, ratioSource:priorTask.ratioSource || 'default'}, node.prompt, node.mediaRefs);
      return node.title === normalizeTaskName(String(priorTask.title || '').slice(0,48)) && node.settings &&
        Object.keys({...expectedSettings, ...node.settings}).every(key => node.settings[key] === expectedSettings[key]);
    }) : [];
    const protectedOrphans = replacedNodes.filter(node => !importedShotAliases.has(String(node.canonicalStoryboardShotId || '')) && protectPrior(node));
    const preservedNodes = replacement ? state.nodes.filter(node => !replacedNodes.includes(node))
      : append ? state.nodes.filter(node => !isUnusedStarter(node))
      : overwrite ? state.nodes.filter(node => (!replacedNodes.includes(node) || protectedOrphans.includes(node)) && !isUnusedStarter(node))
      : state.nodes.filter(node => !staleNodes.includes(node) && (!replacesNode(node) || protectedOrphans.includes(node)) && !isUnusedStarter(node));
    const tasks = shots.map((shot, index) => handoff.taskFromStoryboardShot({ ...shot, metadata: { ...(shot.metadata || {}), model_id: shot.metadata?.model_id || shot.metadata?.modelId || board.settings?.routing || board.settings?.model_id || H3_VIDEO_MODEL_ID } }, index));
    const handoffBatchCursor = Math.max(0, ...state.nodes.map(node => Math.floor(Number(node.handoffBatch) || 0)));
    const next = handoff.buildCanvasState(tasks, {
      existing: {
        nodes: preservedNodes,
        view: state.view,
        outputPositions: state.outputPositions,
        outputSizes: state.outputSizes,
        outputNames: state.outputNames,
        projectName: committedProjectName,
        shotNumberCursor: state.shotNumberCursor,
        handoffBatchCursor,
      },
      // 引用项目资产图：按每个镜头涉及的人物/场景/道具名精确匹配。
      // selectCurrentShotImageRefs 会用 task.details 的实体名做匹配，只会选本镜头相关的资产。
      referenceAssets: Array.isArray(window.__DREAMMAN_PROJECT_ASSETS__)
        ? window.__DREAMMAN_PROJECT_ASSETS__
        : [],
      voiceAssets: Array.isArray(window.__DREAMMAN_PROJECT_VOICES__)
        ? window.__DREAMMAN_PROJECT_VOICES__
        : [],
      shots,
      allowReferenceSelectionReview: true,
      projectName: committedProjectName || board.name || '未命名视频项目',
    });
    const priorByShot = new Map(replacedNodes.map(node => [String(node.canonicalStoryboardShotId || ''), node]));
    const preservedCount = preservedNodes.length;
    const usedImportedNodeIds = new Set(next.nodes.slice(0, preservedCount).map(item => String(item.id || '')));
    const importedNodes = next.nodes.slice(preservedCount).map((node, index) => {
      const shot = shots[index] || {};
      const shotKey = canonicalShotId(shot, index);
      // shotKey 为空时不能去查 priorByShot：历史数据里空 key 会让所有分镜都命中同一个
      // prior，进而把 35 个节点写成同一个 id，任务/成片全部错位。
      const prior = replacement || !shotKey ? null : priorByShot.get(shotKey) ||
        canonicalShotAliases(shot, index).map(alias => priorByShot.get(alias)).find(Boolean) || null;
      const task = tasks[index] || {};
      if (prior && protectPrior(prior)) return {...prior, storyboardImportKey: importKey};
      const hasPrevis = Boolean(shot.metadata?.previs?.job_id);
      const referenceReview = shot.metadata?.reference_selection_review;
      const preservesReviewedRefs = referenceReview?.required === true;
      const confirmedImages = confirmedShotMediaRefs(shot);
      const imageLimit = handoff.taskReferenceImageLimit?.(task) ?? (canvasWan30ModelId(task.modelId) ? 10 : 9);
      // 分镜自带已确认素材时，过去会把整个项目资产池丢掉，导致本场次涉及的
      // 站位图、场景图、道具图根本进不了候选（历史故事板保存时可能漏掉场景）。
      // 这里始终保留资产池，把站位/场景/道具补进候选，再由 handoff 按 details
      // 里的场次名/道具名精确筛选，人物仍以分镜已确认的人名为准。
      const projectAssets = Array.isArray(window.__DREAMMAN_PROJECT_ASSETS__) ? window.__DREAMMAN_PROJECT_ASSETS__ : [];
      const normalizedProjectAssets = handoff.normalizeReferenceAssets ? handoff.normalizeReferenceAssets(projectAssets) : projectAssets;
      const candidateKey = asset => String(asset?.url || asset?.assetId || asset?.referenceId || asset?.name || '').trim();
      const confirmedKeys = new Set(confirmedImages.map(candidateKey).filter(Boolean));
      const supplementalAssets = normalizedProjectAssets.filter(asset =>
        (asset?.isPositioning || asset?.category === 'props' || asset?.category === 'scenes') && !confirmedKeys.has(candidateKey(asset)));
      const imageCandidates = confirmedImages.length
        ? [...confirmedImages, ...supplementalAssets]
        : normalizedProjectAssets;
      const currentShotImages = preservesReviewedRefs || hasPrevis ? confirmedImages : handoff.selectCurrentShotImageRefs
        ? handoff.selectCurrentShotImageRefs(task, imageCandidates, shot, imageLimit, {allowReferenceSelectionReview:true})
        : imageCandidates;
      const automaticVoices = !preservesReviewedRefs && !hasPrevis && handoff.selectTaskVoiceRefs
        ? (handoff.selectTaskVoiceRefs([task], window.__DREAMMAN_PROJECT_VOICES__ || [])[0] || [])
        : [];
      const mediaRefs = !preservesReviewedRefs && !hasPrevis && handoff.mergeTaskReferenceMedia
        ? handoff.mergeTaskReferenceMedia(currentShotImages, automaticVoices, imageLimit,
            {modelId:task.modelId,allowReferenceSelectionReview:true})
        : currentShotImages;
      const prompt = hasPrevis ? String(shot.prompt || '') : handoff.composeTaskPrompt
        ? handoff.composeTaskPrompt(task, mediaRefs)
        : String(task.prompt || '').trim().slice(0, 7000);
      const importedNode = {
        ...node,
        ...(replacement ? {id: uid('video'), canonicalStoryboardEpisode: replacement.shotEpisode(shot)} : {}),
        ...(replacement && !replacement.appendOnly ? {storyboardReplacementKey: importKey} : {}),
        ...(preservesReviewedRefs ? {referenceSelectionReview: {...referenceReview}, sourceDetails: {...(shot.details || {})}} : {}),
        ...(prior ? { x: prior.x, y: prior.y, width: prior.width, height: prior.height, handoffBatch: prior.handoffBatch } : {}),
        prompt,
        settings: normalizePromptSettings({
          ...(node.settings || {}),
          // 默认全能参考：把人物/场景/道具/站位图都带进生成，而不是只吃首帧一张图。
          mode: 'reference',
          duration: task.duration,
          durationSource: 'content',
          resolution: task.resolution,
          resolutionSource: 'manual',
          ratio: prior?.settings?.ratioSource === 'manual' ? prior.settings.ratio : task.ratio,
          ratioSource: prior?.settings?.ratioSource === 'manual' ? 'manual' : task.ratioSource || 'default',
        }, prompt, mediaRefs),
        mediaRefs,
        importedPromptBaseline: prompt,
        importedRefsBaseline: referenceSyncFingerprint(mediaRefs),
        storyboardImportKey: replacement?.appendOnly ? importKey + ':episode:' + replacement.shotEpisode(shot) : importKey,
        canonicalStoryboardId: storyboardId,
        canonicalStoryboardRevision: revision,
        // 分镜没有 id 时用集数+镜号兜底，保证每个节点都有稳定的分镜身份，任务才能对上卡片。
        canonicalStoryboardShotId: shotKey || `${node.sourceEpisodeNumber || ''}-${node.shotNumber || index}`,
      };
      // 只有在 prior 的 id 未被占用时才复用它（保留原有位置/编组），否则分配新 id，
      // 避免多个分镜共用一个节点 id。
      let finalId = prior ? String(prior.id || '') : String(importedNode.id || '');
      if (!finalId || usedImportedNodeIds.has(finalId)) finalId = uid('video');
      usedImportedNodeIds.add(finalId);
      importedNode.id = finalId;
      return importedNode;
    });

    await cloudifyCanvasNodes(importedNodes);

    if (replacement) return {preservedNodes, importedNodes, next};

    remember();
    if (staleNodes.length) {
      const replacedAt = Date.now();
      state.retiredStoryboardPrompts = {...state.retiredStoryboardPrompts, ...Object.fromEntries(staleNodes.map(node =>
        [node.id, {storyboardId, shotId:node.canonicalStoryboardShotId, replacedAt, keepOutputs:true}]))};
    }
    const importedIds = new Set([...preservedNodes, ...importedNodes].map(node => node.id));
    removeCanvasGroupMembers(state.nodes.filter(node => !importedIds.has(node.id)).map(node => node.id));
    state.nodes = [...preservedNodes, ...importedNodes];
    state.view = next.view || state.view;
    state.outputPositions = next.outputPositions || state.outputPositions;
    state.outputSizes = next.outputSizes || state.outputSizes;
    state.outputNames = next.outputNames || state.outputNames;
    state.shotNumberCursor = normalizeShotNumber(next.shotNumberCursor);
    const focus = importedNodes[0] || null;
    state.selectedId = focus?.id || '';
    state.selectedIds = focus ? [focus.id] : [];
    state.composerOpen = Boolean(focus);
    activePromptId = focus?.id || activePromptId;
    activeCreatorJobId = '';
    syncLegacyPrompts();
    renderNodes();
    updateTransform();
    syncCanvasControls();
    if (focus) {
      hydrateComposerFromNode(focus, { restoreMedia: true });
      syncComposerPrompt();
      syncCreatorPreview();
    }
    persist(true);
    const protectedCount = replacedNodes.filter(protectPrior).length;
    const replacedText = replacedNodes.length ? `，更新 ${replacedNodes.length - protectedCount} 个旧镜头，保留 ${protectedCount} 个已有编辑或视频的镜头` : '';
    showToast(`已把“${board.name || '故事板'}”的 ${importedNodes.length} 个镜头导入视频画布${replacedText}`);
    return { imported: true, duplicate: false, importKey, storyboardId, revision, nodeCount: importedNodes.length, replacedNodeCount: replacedNodes.length };
  }

  async function importStoryboard(board = {}) {
    if (!await initialCanvasJobs) throw new Error('历史视频尚未读取完成，请刷新后再导入分镜');
    if (!canvasAccountIsActive()) throw new Error('当前账号已变化，请刷新后重新导入分镜');
    return importCanonicalStoryboard(board);
  }

  async function importStoryboardAppend(board = {}) {
    if (!await initialCanvasJobs) throw new Error('历史视频尚未读取完成，请刷新后再导入分镜');
    if (!canvasAccountIsActive()) throw new Error('当前账号已变化，请刷新后重新导入分镜');
    return importCanonicalStoryboard(board, null, {append: true});
  }

  async function importStoryboardOverwrite(board = {}) {
    if (!await initialCanvasJobs) throw new Error('历史视频尚未读取完成，请刷新后再导入分镜');
    if (!canvasAccountIsActive()) throw new Error('当前账号已变化，请刷新后重新导入分镜');
    return importCanonicalStoryboard(board, null, {overwrite: true});
  }

  // 供导入入口判断画布里是否已有分镜卡片（用于覆盖/追加确认）。
  function storyboardCardCount() {
    return state.nodes.filter(node => node.type === 'prompt' && (String(node.canonicalStoryboardId || '') ||
      String(node.storyboardImportKey || '') || Number(node.sourceEpisodeNumber) > 0)).length;
  }

  function storyboardEpisodeCardCount(board, scope) {
    const episode = Number(scope?.episodes?.[0]);
    if (!Number.isSafeInteger(episode) || String(scope?.storyboardId || '') !== String(board?.id || board?.storyboard_id || '')) return 0;
    const shots = Array.isArray(board?.shots) ? board.shots : [];
    const shotByAlias = new Map();
    shots.forEach((shot, index) => canonicalShotAliases(shot, index).forEach(alias => {
      if (!shotByAlias.has(alias)) shotByAlias.set(alias, shot);
    }));
    return state.nodes.filter(node => {
      if (node.type !== 'prompt' || String(node.canonicalStoryboardId || '') !== scope.storyboardId) return false;
      const shot = shotByAlias.get(String(node.canonicalStoryboardShotId || ''));
      const nodeEpisode = shot ? canonicalShotEpisode(shot)
        : (Number.isSafeInteger(Number(node.canonicalStoryboardEpisode)) ? Number(node.canonicalStoryboardEpisode) : null);
      return nodeEpisode === episode || Number(node.sourceEpisodeNumber) === episode;
    }).length;
  }

  window.DreammanCanvas = {
    addTask,
    addAsset: addCanvasAssetNode,
    addText: addCanvasTextNode,
    addDocument: addCanvasDocumentNode,
    addOutput: pinOutputAsCanvasNode,
    // External integrations must use the same confirmation/undo path as every
    // visible delete control.  The raw mutator stays private to this module.
    deleteNode: requestDeleteCanvasNode,
    useAsReference(nodeOrId) {
      const node = typeof nodeOrId === 'string' ? state.nodes.find((item) => item.id === nodeOrId) : nodeOrId;
      return mapCanvasNodeToComposer(node);
    },
    attachReference: attachAccountReference,
    detachReference: detachAccountReference,
    notifyReferenceSelection(selection = {}) {
      const total = Math.max(0, Number(selection.total || 0));
      const submitted = Math.max(0, Number(selection.submitted || 0));
      const aliases = Array.isArray(selection.submittedAliases) ? selection.submittedAliases.filter(Boolean).join('、') : '';
      if (total > submitted) showToast(`本任务保留 ${total} 个图片/音色参考，本次已按镜头关系自动提交最相关的 ${submitted} 个${aliases ? `（${aliases}）` : ''}；其余参考仍保留在任务中`);
    },
    importStoryboard,
    importStoryboardAppend,
    importStoryboardOverwrite,
    storyboardCardCount,
    storyboardEpisodeCardCount,
    importStoryboardEpisode,
    importStoryboardEpisodeOverwrite,
    replaceStoryboard: replaceCanonicalStoryboard,
    finishStoryboardReplacementPreview() { storyboardReplacementPreviewPending = false; },
    refreshStationReferences: refreshLateStationReferences,
    listAccountAssets: fetchAccountCanvasAssets,
    supportedNodeTypes: [...CANVAS_NODE_TYPES],
    accountId: String(videoContext.accountId),
    projectId: projectKey,
    autoLayout,
    fitView,
    focusNode,
    render: renderNodes,
    syncJobs: renderNodes,
    snapshot() { return JSON.parse(snapshotState()); },
    state,
  };

  await loadProjectName();
  await restoreRemoteWorkbenchState();
  syncLegacyPrompts();
  renderNodes();
  if (didMigrateLargeCards || didAlignGenericPromptTitles) persist(true);
  updateTransform();
  syncCanvasControls();
  updateHistoryButtons();
  syncConnection();
  syncGenerateState();
  renderComposerOptions();
  if (!storyboardEpisodeImport) setComposerMode(state.composerMode);
  composer.classList.toggle('expanded', state.composerExpanded);
  composer.hidden = !state.composerOpen;
  if (composerAdvanced) composerAdvanced.hidden = !state.composerExpanded;
  if (state.selectedId) state.selectedIds = [state.selectedId];
  syncComposerPrompt();
  if (!storyboardEpisodeImport) hydrateComposerFromNode(selectedPromptNode(), { restoreMedia: true });
  positionComposerNearSelectedNode();
  document.body.classList.add('canvas-ready');
  initialCanvasJobs = restoreCanvasJobs();
  window.__DREAMMAN_CANVAS_INITIALIZED__ = true;
  document.dispatchEvent(new CustomEvent('dreammancanvasready', { detail: { accountId: String(videoContext.accountId), projectId: projectKey, supportedNodeTypes: [...CANVAS_NODE_TYPES] } }));
  window.addEventListener('resize', () => {
    updateTransform();
    renderMinimap();
  });
  window.addEventListener('beforeunload', (event) => {
    persist(true);
    if (!localWorkbenchSaved && (isLocalWorkspaceProject || remoteWorkbenchFingerprint() !== lastRemoteWorkbenchFingerprint)) { event.preventDefault(); event.returnValue = ''; }
    scheduleRemoteWorkbenchSave({ immediate: true, keepalive: true });
    for (const url of sessionMediaObjectUrls.values()) {
      if (String(url).startsWith('blob:')) URL.revokeObjectURL(url);
    }
    sessionMediaObjectUrls.clear();
  });
})().catch(error => {
  window.__DREAMMAN_CANVAS_INITIALIZED__ = false;
  window.__DREAMMAN_CANVAS_INITIALIZATION_ERROR__ = String(error?.message || '未知错误');
  delete window.DreammanCanvas;
  document.dispatchEvent(new CustomEvent('dreammancanvasfailed', { detail: { message: window.__DREAMMAN_CANVAS_INITIALIZATION_ERROR__ } }));
  document.body.classList.remove('canvas-ready');
  window.DreammanAccountScope?.reportFailure(error);
  const fallback = document.querySelector('#error');
  if (fallback) {
    fallback.textContent = `画布初始化失败：${error?.message || '未知错误'}，请刷新页面重试。`;
    fallback.classList.add('show');
  }
});
