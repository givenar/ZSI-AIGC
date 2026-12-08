const fs = require('fs');
const path = require('path');

const p = 'src/public/page_storyboard.html';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const bak = `/opt/northaigc/backups/storyboard-fields-${stamp}`;
fs.mkdirSync(bak, { recursive: true });
fs.copyFileSync(p, path.join(bak, 'page_storyboard.html'));
console.log('BACKUP', bak);

let s = fs.readFileSync(p, 'utf8');
const crlf = s.includes('\r\n');
let t = s.replace(/\r\n/g, '\n');
const count = (str, sub) => str.split(sub).length - 1;

// 1) 统一景别标注函数
const anchor = '  function sceneToText(sc) {';
const helper = '  function formatShotTypeLabel(shotType) {\n'
  + "    const t = String(shotType || '中景').trim();\n"
  + "    if (/近景/.test(t) && !/固定镜头/.test(t)) return t + '（固定镜头）';\n"
  + '    return t;\n'
  + '  }\n\n';
if (!t.includes('function formatShotTypeLabel')) {
  if (count(t, anchor) !== 1) throw new Error('anchor count=' + count(t, anchor));
  t = t.replace(anchor, helper + anchor);
  console.log('PATCHED helper');
} else {
  console.log('SKIP helper already exists');
}

// 2) sceneToText()：去掉三行，景别加标注
const old1 = "      parts.push('景别：' + (shot.shot_type || '中景'));\n"
  + "      parts.push('镜头角度：' + (shot.camera_angle || '平视'));\n"
  + "      parts.push('镜头运动：' + (shot.camera_movement || '固定'));\n"
  + "      parts.push('构图：' + (shot.composition || '主体居中，前景清晰，背景虚化'));";
const new1 = "      parts.push('景别：' + formatShotTypeLabel(shot.shot_type || '中景'));";
if (count(t, old1) === 1) {
  t = t.replace(old1, new1);
  console.log('PATCHED sceneToText');
} else if (t.includes(new1)) {
  console.log('SKIP sceneToText already done');
} else {
  throw new Error('old1 count=' + count(t, old1));
}

// 3) sbSend()：去掉三行，景别加标注
const old2 = "        '景别：' + (shot.shot_type || '中景'),\n"
  + "        '镜头角度：' + (shot.camera_angle || '平视'),\n"
  + "        '镜头运动：' + (shot.camera_movement || '固定'),\n"
  + "        '构图：' + (shot.composition || '主体居中，前景清晰，背景虚化'),";
const new2 = "        '景别：' + formatShotTypeLabel(shot.shot_type || '中景'),";
if (count(t, old2) === 1) {
  t = t.replace(old2, new2);
  console.log('PATCHED sbSend');
} else if (t.includes(new2)) {
  console.log('SKIP sbSend already done');
} else {
  throw new Error('old2 count=' + count(t, old2));
}

// 4) 解析用户编辑文本时去掉旧标注，避免回灌污染 shot_type
const anchor3 = '      if (f.__action) f.actionParts.unshift(f.__action);';
const cleanupLine = "      if (f.shot_type) f.shot_type = String(f.shot_type).replace(/[（(]固定镜头[)）]\\s*$/, '').trim();\n";
if (count(t, anchor3) === 1 && !t.includes("replace(/[（(]固定镜头")) {
  t = t.replace(anchor3, cleanupLine + anchor3);
  console.log('PATCHED parse cleanup');
}

fs.writeFileSync(p, crlf ? t.replace(/\n/g, '\r\n') : t);
console.log('DONE crlf=' + crlf);
