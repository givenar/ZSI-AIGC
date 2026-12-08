const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
// 找参考图齐全的站位项目：项目里同时有带图的人物/场景资产
const assets = db.prepare("select id,project_id,type,data from na_extracted_assets_v2").all();
const byProj = {};
for (const a of assets) {
  let d={}; try{d=JSON.parse(a.data);}catch(_){}
  const p = a.project_id; (byProj[p] = byProj[p] || {scene:0,char:0,station:[]});
  if (a.type === '场景' && d.image_url) byProj[p].scene++;
  if (a.type === '人物' && d.image_url) byProj[p].char++;
  if (a.type === '人物站位') byProj[p].station.push(a.id);
}
const cand = Object.entries(byProj).filter(([p,v]) => v.scene>0 && v.char>0 && v.station.length)
  .sort((a,b)=> (b[1].scene+b[1].char)-(a[1].scene+a[1].char));
if (!cand.length) { console.log('NONE'); process.exit(0); }
const [proj,v] = cand[0];
console.log('PROJECT', proj, 'scenes', v.scene, 'chars', v.char, 'stations', v.station.length);
console.log('STATION_ID', v.station[0]);
