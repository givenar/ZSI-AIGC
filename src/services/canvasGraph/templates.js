// 内置画布模板库（原创，不含任何第三方模板内容）
// 说明：OpenTV 的 194 套模板与示例素材明确「不随 Apache-2.0 开源」，
// 因此这里只借鉴其「模板=可实例化的节点图」这一设计，模板内容全部自建。
// 字段与 model.normalizeDocument 对齐；连线关系必须是 freeCanvas/document 允许的组合。

const TEMPLATE_VERSION = '1.0.0';

function node(id, type, x, y, data, extra = {}) {
  return { id, type, position: { x, y }, status: 'idle', error: null, lock: extra.lock === true, data };
}

const TEMPLATES = [
  {
    id: 'tpl-vertical-hook',
    version: TEMPLATE_VERSION,
    name: '竖屏短剧 · 3 镜开场钩子',
    description: '一句话梗概 → 风格 → 锁定主角 → 3 个分镜 → 3 张关键帧 → 3 段 5 秒视频 → 合成节点。整条链路可批量执行，主角外貌全程用实体锁保持一致。',
    category: 'short-drama',
    aspect_ratio: '9:16',
    tags: ['竖屏', '钩子', '实体锁'],
    nodes: [
      node('t-premise', 'text', 80, 220, {
        text: '雨夜，外卖员在电梯里发现客户已经死了三天，而订单正是他送的那一单。',
        model: '',
      }),
      node('t-style', 'style', 80, 460, { text: '冷调霓虹，高对比，真实电影质感，浅景深' }),
      node('t-hero', 'character', 80, 700, {
        name: '主角',
        prompt: '二十七八岁的男性外卖员，黑色冲锋衣，雨水打湿的短发，疲惫但警觉的眼神',
      }, { lock: true }),
      node('s-1', 'storyboard', 520, 120, {
        shot_number: 1, duration: 5,
        action: '电梯门打开，主角低头看手机，抬头时瞳孔收缩',
        dialogue: '',
        prompt: '竖屏中景，电梯内冷白灯，主角站在门口低头看手机',
      }),
      node('s-2', 'storyboard', 520, 380, {
        shot_number: 2, duration: 5,
        action: '门缝里露出倒在地上的身影与散落的餐盒',
        dialogue: '',
        prompt: '竖屏低角度，门缝透光，地面散落外卖餐盒',
      }),
      node('s-3', 'storyboard', 520, 640, {
        shot_number: 3, duration: 5,
        action: '主角后退半步，手抖着拨电话，电梯门在身后合上',
        dialogue: '喂，我要报警。',
        prompt: '竖屏特写，主角侧脸与手机屏幕冷光',
      }),
      node('i-1', 'image', 960, 120, { prompt: '竖屏电影感静帧，电梯内冷白顶光，主角低头看手机，雨水反光', model: '' }),
      node('i-2', 'image', 960, 380, { prompt: '竖屏电影感静帧，电梯门缝透光，地面散落外卖餐盒与倒地身影', model: '' }),
      node('i-3', 'image', 960, 640, { prompt: '竖屏电影感特写，主角侧脸被手机冷光照亮，神情惊恐', model: '' }),
      node('v-1', 'video', 1400, 120, { prompt: '缓慢推近，主角抬头，瞳孔收缩', duration: 5, model: '' }),
      node('v-2', 'video', 1400, 380, { prompt: '镜头下摇，从门缝扫到地面散落的餐盒', duration: 5, model: '' }),
      node('v-3', 'video', 1400, 640, { prompt: '手持轻微晃动，主角后退，电梯门缓缓合上', duration: 5, model: '' }),
      node('cmp', 'compose', 1840, 380, {})
    ],
    edges: [
      { id: 'e1', source: 't-premise', target: 's-1', relation: 'prompt_for' },
      { id: 'e2', source: 't-premise', target: 's-2', relation: 'prompt_for' },
      { id: 'e3', source: 't-premise', target: 's-3', relation: 'prompt_for' },
      { id: 'e4', source: 't-style', target: 'i-1', relation: 'prompt_for' },
      { id: 'e5', source: 't-style', target: 'i-2', relation: 'prompt_for' },
      { id: 'e6', source: 't-style', target: 'i-3', relation: 'prompt_for' },
      { id: 'e7', source: 't-hero', target: 'i-1', relation: 'context_for' },
      { id: 'e8', source: 't-hero', target: 'i-2', relation: 'context_for' },
      { id: 'e9', source: 't-hero', target: 'i-3', relation: 'context_for' },
      { id: 'e10', source: 's-1', target: 'i-1', relation: 'prompt_for' },
      { id: 'e11', source: 's-2', target: 'i-2', relation: 'prompt_for' },
      { id: 'e12', source: 's-3', target: 'i-3', relation: 'prompt_for' },
      { id: 'e13', source: 'i-1', target: 'v-1', relation: 'media_input_for' },
      { id: 'e14', source: 'i-2', target: 'v-2', relation: 'media_input_for' },
      { id: 'e15', source: 'i-3', target: 'v-3', relation: 'media_input_for' },
      { id: 'e16', source: 'v-1', target: 'cmp', relation: 'composition_input_for' },
      { id: 'e17', source: 'v-2', target: 'cmp', relation: 'composition_input_for' },
      { id: 'e18', source: 'v-3', target: 'cmp', relation: 'composition_input_for' }
    ],
    entity_locks: {
      't-hero': { prompt: '二十七八岁的男性外卖员，黑色冲锋衣，雨水打湿的短发，疲惫但警觉的眼神' }
    }
  },
  {
    id: 'tpl-asset-sheet',
    version: TEMPLATE_VERSION,
    name: '角色资产 · 锁定版定妆图',
    description: '角色描述 → 风格 + 角色上下文 → 一张定妆图。适合先锁人物外观，再复用实体锁到整部剧。',
    category: 'asset',
    aspect_ratio: '16:9',
    tags: ['资产', '一致性'],
    nodes: [
      node('a-char', 'character', 80, 220, {
        name: '女主',
        prompt: '二十四岁女性，齐肩短发，米色风衣，眉眼冷静',
      }, { lock: true }),
      node('a-style', 'style', 80, 460, { text: '写实摄影，柔光棚拍，浅灰背景' }),
      node('a-image', 'image', 560, 300, { prompt: '正面半身定妆照，平视机位，柔和轮廓光', model: '' })
    ],
    edges: [
      { id: 'ea1', source: 'a-style', target: 'a-image', relation: 'prompt_for' },
      { id: 'ea2', source: 'a-char', target: 'a-image', relation: 'context_for' }
    ],
    entity_locks: {
      'a-char': { prompt: '二十四岁女性，齐肩短发，米色风衣，眉眼冷静' }
    }
  },
  {
    id: 'tpl-comic-panels',
    version: TEMPLATE_VERSION,
    name: '漫改 · 四格分镜转动态',
    description: '小说片段 → 剧本节点 → 4 个分镜 → 4 张漫格 → 配音 → 合成。用于小说改漫剧的最小闭环。',
    category: 'motion-comic',
    aspect_ratio: '16:9',
    tags: ['漫剧', '小说改编'],
    nodes: [
      node('c-src', 'text', 80, 240, { text: '（把小说片段贴到这里）少年推开门，屋里只有一台还在转的留声机。', model: '' }),
      node('c-script', 'script', 460, 240, { title: '第一场 · 空屋', premise: '少年回到旧宅，发现有人来过', text: '', model: '' }),
      node('c-sb1', 'storyboard', 860, 60, { shot_number: 1, duration: 3, action: '手推开门', dialogue: '', prompt: '俯拍，一只手推开老木门' }),
      node('c-sb2', 'storyboard', 860, 300, { shot_number: 2, duration: 3, action: '空屋全景，留声机在转', dialogue: '', prompt: '广角全景，空屋中央一台转动的留声机' }),
      node('c-sb3', 'storyboard', 860, 540, { shot_number: 3, duration: 3, action: '少年走近，影子落在唱片上', dialogue: '', prompt: '低角度，少年的影子投在唱片上' }),
      node('c-sb4', 'storyboard', 860, 780, { shot_number: 4, duration: 3, action: '唱针突然抬起', dialogue: '', prompt: '特写，唱针跳起' }),
      node('c-i1', 'image', 1260, 60, { prompt: '漫格，俯拍木门被推开，尘埃浮动', model: '' }),
      node('c-i2', 'image', 1260, 300, { prompt: '漫格，空屋全景，老式留声机逆光', model: '' }),
      node('c-i3', 'image', 1260, 540, { prompt: '漫格，少年剪影与唱片特写', model: '' }),
      node('c-i4', 'image', 1260, 780, { prompt: '漫格，唱针跳起的瞬间特写', model: '' }),
      node('c-audio', 'audio', 1660, 420, { text: '（旁白）屋子里没有人，可留声机还在转。', voice_id: '', model: '' }),
      node('c-cmp', 'compose', 2020, 420, {})
    ],
    edges: [
      { id: 'ec1', source: 'c-src', target: 'c-script', relation: 'prompt_for' },
      { id: 'ec2', source: 'c-script', target: 'c-sb1', relation: 'prompt_for' },
      { id: 'ec3', source: 'c-script', target: 'c-sb2', relation: 'prompt_for' },
      { id: 'ec4', source: 'c-script', target: 'c-sb3', relation: 'prompt_for' },
      { id: 'ec5', source: 'c-script', target: 'c-sb4', relation: 'prompt_for' },
      { id: 'ec6', source: 'c-sb1', target: 'c-i1', relation: 'prompt_for' },
      { id: 'ec7', source: 'c-sb2', target: 'c-i2', relation: 'prompt_for' },
      { id: 'ec8', source: 'c-sb3', target: 'c-i3', relation: 'prompt_for' },
      { id: 'ec9', source: 'c-sb4', target: 'c-i4', relation: 'prompt_for' },
      { id: 'ec10', source: 'c-i1', target: 'c-cmp', relation: 'composition_input_for' },
      { id: 'ec11', source: 'c-i2', target: 'c-cmp', relation: 'composition_input_for' },
      { id: 'ec12', source: 'c-i3', target: 'c-cmp', relation: 'composition_input_for' },
      { id: 'ec13', source: 'c-i4', target: 'c-cmp', relation: 'composition_input_for' },
      { id: 'ec14', source: 'c-audio', target: 'c-cmp', relation: 'composition_input_for' }
    ],
    entity_locks: {}
  }
];

function listTemplates() {
  return TEMPLATES.map((template) => ({
    id: template.id,
    version: template.version,
    name: template.name,
    description: template.description,
    category: template.category,
    aspect_ratio: template.aspect_ratio,
    tags: template.tags,
    node_count: template.nodes.length,
    edge_count: template.edges.length,
    executable_nodes: template.nodes.filter((item) => ['text', 'image', 'video', 'audio'].includes(item.type)).length
  }));
}

function getTemplate(id) {
  return TEMPLATES.find((template) => template.id === String(id || '')) || null;
}

module.exports = { listTemplates, getTemplate, TEMPLATE_VERSION };
