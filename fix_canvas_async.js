'use strict';
const fs = require('fs');
const p = '/opt/northaigc/app/src/public/video-canvas.js';
let s = fs.readFileSync(p, 'utf8');
const pairs = [
  ['  function importCanonicalStoryboard(board = {}, replacement = null, options = {}) {',
   '  async function importCanonicalStoryboard(board = {}, replacement = null, options = {}) {'],
  ['    const prepared = importCanonicalStoryboard(board, {selectedShots: missing, oldNodes: [], shotEpisode, appendOnly: true});',
   '    const prepared = await importCanonicalStoryboard(board, {selectedShots: missing, oldNodes: [], shotEpisode, appendOnly: true});'],
  ['    const prepared = importCanonicalStoryboard(board, plan);',
   '    const prepared = await importCanonicalStoryboard(board, plan);'],
];
for (const [o, n] of pairs) {
  const c = s.split(o).length - 1;
  if (c !== 1) throw new Error('marker count ' + c + ' for ' + o.slice(0, 60));
  s = s.replace(o, n);
}
fs.writeFileSync(p, s);
console.log('FIXED');
