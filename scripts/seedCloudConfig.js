'use strict';
/**
 * 把主站现有的默认提示词/风格导出成 CloudBase 配置中心的初始数据。
 * 运行：node scripts/seedCloudConfig.js
 * 已存在的 code/key 会被覆盖（也可用于恢复默认）。
 */
const P = require('../src/services/promptContracts');
const S = require('../src/constants/generationStylePresets');

const API = process.env.NA_CONFIG_API ||
  'https://old-woodpecker-d8g621cus47459bea-1324792354.ap-shanghai.app.tcloudbase.com/config';
const KEY = process.env.NA_CONFIG_KEY || '169c0f307014235522c98ea24a8bc09e3c276d4d83101c99';

const prompts = [
  ['script', 'script_write_system', '小说转剧本·系统提示词', P.SCRIPT_WRITE_SYSTEM],
  ['script', 'episode_naming_system', '分集命名·系统提示词', P.EPISODE_NAMING_SYSTEM],
  ['asset', 'asset_extract_system', '资产提取·系统提示词', P.ASSET_EXTRACT_SYSTEM],
  ['asset', 'asset_dialogue_filter', '资产提取·对白过滤规则', P.ASSET_DIALOGUE_FILTER_RULE],
  ['asset_image', 'asset_image_character', '人物资产图·三段模板', P.ASSET_IMAGE_TEMPLATES.character || ''],
  ['asset_image', 'asset_image_scene', '场景资产图·四格模板', P.ASSET_IMAGE_TEMPLATES.scene || ''],
  ['asset_image', 'asset_image_prop', '道具资产图·三视图模板', P.ASSET_IMAGE_TEMPLATES.prop || ''],
  ['storyboard', 'storyboard_block_spec', '分镜块语法规范', P.STORYBOARD_BLOCK_SPEC],
  ['viral', 'viral_asset_image', '爆款资产图·风格模板',
    '爆款短剧视觉风格，强钩子首帧，主体居中且面部清晰，高饱和对比，干净背景突出人物，竖屏9:16构图，电影级布光，细节锐利，适合短视频封面与信息流投放；禁止水印、字幕、多余文字、低清、畸形手部。'],
  ['video', 'video_prompt_framework', '视频生成·底层框架结构',
    '【主体】明确人物/物体的外貌、服装、身份与数量，全片保持一致\n' +
    '【环境】地点、时间、天气、前景与背景层次\n' +
    '【动作】单一清晰动作转折，按时间顺序描述，不堆叠多件事\n' +
    '【镜头】景别（远景/中景/近景/特写）、运镜（推/拉/摇/移/跟）、时长\n' +
    '【光线】光源方向、色温、明暗对比与氛围\n' +
    '【风格】画面风格、色调、质感、参考素材使用方式\n' +
    '【负向】水印、字幕、多余文字、变形手部、闪烁、低清、多人脸漂移'],
];

const styleList = (S.PRESET_VALUES || []).slice(0, 24).map((value, i) => {
  const p = S.resolveStylePreset(value) || {};
  return { value, name: value, zh: p.zh || value, en: p.en || '', enabled: true, sort_order: i + 1 };
});

const theme = {
  bg: '#f5f7fc', panel: '#ffffff', panel2: '#f1f4fb', line: '#dfe4f0',
  text: '#1b2240', muted: '#68729a', accent: '#5b5bd6', accent2: '#8b5cf6',
  canvasWorkspace: '#171a2b',
  font: '"Segoe UI Variable", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif',
  radius: '10px',
};

const logic = {
  image: {
    aspect_ratio: '9:16',
    negative_prompt: '低清, 模糊, 水印, 文字, 字幕, 畸形手, 多余肢体',
    prompt_order: ['风格', '主体描述', '资产模板', '负向'],
    reference_policy: '人物/场景资产图优先作为参考图，保持身份与风格一致',
  },
  video: {
    default_mode: 'image',
    clip_seconds: 5,
    prompt_order: ['主体', '环境', '动作', '镜头', '光线', '风格', '负向'],
    reference_policy: '图生视频默认引用当前分镜关联的人物与场景资产图',
  },
};

async function post(path, body) {
  const r = await fetch(API + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-config-key': KEY },
    body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

(async () => {
  let n = 0;
  for (let i = 0; i < prompts.length; i++) {
    const [category, code, name, content] = prompts[i];
    await post('/admin/prompt', {
      id: 'cfg_' + code.replace(/[^a-zA-Z0-9_-]/g, '_'),
      category, code, name, content, variables: [], enabled: 1, sort_order: i + 1, updated_by: 'seed',
    });
    n++;
  }
  for (const [key, value, description] of [
    ['styles', styleList, '画面风格预设（前端下拉与提示词展开）'],
    ['theme', theme, '界面主题：字体、背景、色调'],
    ['logic', logic, '生图/生视频底层逻辑框架'],
  ]) {
    await post('/admin/kv', { key, value, description, updated_by: 'seed' });
    n++;
  }
  console.log('seeded ' + n + ' config rows to ' + API);
})().catch((e) => { console.error('seed failed:', e.message); process.exitCode = 1; });
