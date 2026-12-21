// 分镜导演规范（storyboard-director-1.0.0）单元测试：零模型调用、零生成费用
// 运行：node tests/unit/storyboard_director_r11.cjs
'use strict';
const path = require('path');
const svc = require(path.resolve(__dirname, '../../src/services/storyboardDirectorService.js'));

const PASS = [];
const FAIL = [];
function ok(name, cond, detail) {
  (cond ? PASS : FAIL).push(name + (detail ? ' :: ' + detail : ''));
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
}

// 1. 规范正文：九节齐全、带版本号、不含任何具体剧本内容
const spec = svc.buildSpec({
  config: svc.resolveConfig({}),
  aspectRatio: '9:16',
  styleName: '真人电影',
  styleHint: '写实',
  background: '现代都市',
  scriptText: '第1集\n林浩：这单跑完就回家。',
});
const sections = ['一、本片设定', '二、整体视听规划', '三、镜头叙事', '四、摄影与运镜', '五、动作设计与跨镜接续',
  '六、表演、对白与声音', '七、光影、风格与连续性', '八、时长与制作适配', '九、输出前自检'];
sections.forEach((s) => ok('规范包含 ' + s, spec.includes(s)));
ok('规范带版本号', spec.includes(svc.VERSION), svc.VERSION);
ok('规范注入画幅', spec.includes('9:16'));
ok('规范包含项目补充位', spec.includes('项目补充要求') === false); // 未配置时不追加空段

// 不许出现写死的剧情/人名（规范本身只描述方法）
const HARD_CODED = ['林浩', '青云宗', '苏晚', '山神庙', '艾薇'];
const leaked = HARD_CODED.filter((w) => spec.includes(w));
ok('规范不含写死的人名/场景', leaked.length === 0, leaked.join(','));

// 2. 配置：项目级覆盖全站级，非法值被夹紧，开关决定字段
const cfg = svc.resolveConfig({
  globalText: JSON.stringify({ lighting: false, zhCharsPerSecond: 3.5, actionChain: true, stateLink: true }),
  creativeState: { storyboard_director: { shotPurpose: false, extraNotes: '本片禁用手持' } },
});
ok('项目级覆盖全站级', cfg.shotPurpose === false && cfg.lighting === false, JSON.stringify(cfg));
ok('语速取全站配置', cfg.zhCharsPerSecond === 3.5);
ok('项目补充要求生效', cfg.extraNotes === '本片禁用手持' && cfg.source === 'project');
ok('字段随开关变化', svc.enabledDirectorFields(cfg).join(',') === 'action_chain,state_link', svc.enabledDirectorFields(cfg).join(','));
const specOff = svc.buildSpec({ config: cfg, scriptText: 'x' });
ok('关闭的字段不进规范', !specOff.includes('shot_purpose（本镜主要作用'));
// 默认口径：分镜文本精简，不要求单列导演字段
const specDefault = svc.buildSpec({ config: svc.resolveConfig({}), scriptText: 'x' });
ok('默认不要求单列导演字段', !specDefault.includes('shot_purpose（'), '');
ok('默认要求画面描述写全运镜光影', specDefault.includes('画面描述（description）要让人只看文字就能看到画面'));
ok('默认提示不要单列多余字段', specDefault.includes('不要额外单列镜头作用/光影/动作接续/末态/场次规划'));
ok('默认仍要求站位字段写全', specDefault.includes('station_num、camera_position、axis、blocking 一个都不能空'));
const bad = svc.resolveConfig({ globalText: JSON.stringify({ zhCharsPerSecond: 99, enWordsPerSecond: -3 }) });
ok('非法语速被夹紧', bad.zhCharsPerSecond === 6 && bad.enWordsPerSecond === 1, `${bad.zhCharsPerSecond}/${bad.enWordsPerSecond}`);

// 3. 语言判定：只决定语速口径，不改写原文
ok('中文剧本判为 zh', svc.detectLanguage('他坐下，说：这单跑完就回家。') === 'zh');
ok('英文剧本判为 en', svc.detectLanguage('INT. CAR - NIGHT\nDriver: Where to?') === 'en');

// 4. 台词朗读时长
const c4 = svc.resolveConfig({});
ok('中文 8 字 ≈ 2 秒', Math.abs(svc.dialogueSeconds('这单跑完就回家吧', c4) - 2) < 0.05, String(svc.dialogueSeconds('这单跑完就回家吧', c4)));
ok('空台词 0 秒', svc.dialogueSeconds('', c4) === 0);
// 带说话人前缀与括号说明时只按台词本体计时（否则会把「角色名（声线，情感）：」也算进朗读时长）
ok('台词只算引号内本体', Math.abs(svc.dialogueSeconds('老周（疲惫，低声）："这单跑完就回家。"', c4) - 1.75) < 0.05,
  String(svc.dialogueSeconds('老周（疲惫，低声）："这单跑完就回家。"', c4)));

// 5. 自检：默认口径（精简）合格；打开单列字段后才检查这些字段
const goodShot = {
  shot_type: '中景', action: '他把车停在路边', sound: '夜风，发动机怠速', duration: 2,
  station_num: 1, shot_purpose: '交代主角处境', action_chain: '初态：握方向盘→触发：手机响→动作：低头看→末态：皱眉',
  state_link: '末态皱眉，下镜接车内特写', lighting: '路灯从左侧车窗打入',
  dialogue: '', voice_lines: [],
};
const plainShot = { shot_type: '中景', action: '他把车停在路边', sound: '夜风，发动机怠速', duration: 2, station_num: 1 };
const goodScenes = [{ scene_name: '车内', scene_brief: '本场目标：交代主角犹豫；信息揭示：第一镜；情绪曲线：平→紧；结尾变化：决定回家；空间基准：驾驶位在左；声音计划：夜风底声', shots: [goodShot] }];
const passCheck = svc.validate({ scenes: goodScenes, config: c4 });
ok('默认口径（不单列导演字段）自检通过', passCheck.passed === true, JSON.stringify(passCheck).slice(0, 200));
ok('默认口径不因缺场次规划误报', passCheck.sceneBriefMissing === 0);
const allOn = svc.resolveConfig({ globalText: JSON.stringify({ shotPurpose: true, actionChain: true, stateLink: true, lighting: true, sceneBrief: true }) });
ok('打开开关后检查单列字段', svc.validate({ scenes: [{ scene_name: '车内', shots: [plainShot] }], config: allOn }).fieldsMissing === 1);

// 同一场拆成多个分镜块时，场次规划只要该场有一处就算合格（不误报）
const multiBlock = [
  { scene_name: '车内', scene_brief: '本场目标：交代犹豫', shots: [goodShot, goodShot] },
  { scene_name: '车内', shots: [goodShot, goodShot] },
];
ok('同场多块不误报场次规划', svc.validate({ scenes: multiBlock, config: allOn }).sceneBriefMissing === 0);

// 6. 字段缺失 / 台词读不完 / 场次规划缺失 / 站位缺失 都要被抓到
const badShot = { shot_type: '', action: '', sound: '', duration: 1, shot_purpose: '', action_chain: '', state_link: '', lighting: '', dialogue: '这单跑完就回家，回家就能睡个整觉了' };
const badCheck = svc.validate({ scenes: [{ scene_name: '车内', shots: [badShot] }], config: allOn });
ok('缺字段被计数', badCheck.fieldsMissing === 1 && badCheck.fieldsMissingDetail.length === 1, JSON.stringify(badCheck.fieldsMissingDetail));
ok('台词语速超长被计数', badCheck.dialogueTooLong === 1, String(badCheck.dialogueTooLong));
ok('场次规划缺失被计数', badCheck.sceneBriefMissing === 1);
ok('站位号缺失被计数', badCheck.stationMissing === 1);
ok('缺失时整体不通过', badCheck.passed === false);

// 7. 平台契约与代码执行口径一致（防止规范写一套、代码钳另一套）
ok('平台契约 1~3 秒、4~15 秒、每块≥2 镜',
  svc.PLATFORM.minShotSeconds === 1 && svc.PLATFORM.maxShotSeconds === 3
  && svc.PLATFORM.blockMinSeconds === 4 && svc.PLATFORM.blockMaxSeconds === 15
  && svc.PLATFORM.minShotsPerBlock === 2);

console.log(`\n== storyboard-director unit: ${PASS.length} pass / ${FAIL.length} fail ==`);
if (FAIL.length) process.exitCode = 1;
