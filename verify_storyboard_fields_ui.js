const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.goto('https://northaigc.cn/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.setCookie({ name: 'na_site_token', value: 'site_ce25ac646c0aee119af6322dd0c89057d1d2be83273d442b90e5a3de', domain: 'northaigc.cn', path: '/', httpOnly: true, secure: true });
  await page.goto('https://northaigc.cn/page_storyboard.html', { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise(r => setTimeout(r, 2500));

  const result = await page.evaluate(() => {
    const src = typeof sceneToText === 'function'
      ? sceneToText({
          scene_name: '测试场景', characters: ['甲'],
          shots: [
            { shot_type: '近景', scene_location: '室内', time_of_day: '日', action: '甲坐下。', sound: '安静', duration: 3 },
            { shot_type: '中景', scene_location: '室内', time_of_day: '日', action: '乙进门。', sound: '脚步声', duration: 4 },
            { shot_type: '特写', scene_location: '室内', time_of_day: '日', action: '手部特写。', sound: '无', duration: 2 },
          ],
        })
      : 'sceneToText NOT FOUND';
    return {
      src,
      hasAngle: /镜头角度/.test(src),
      hasMovement: /镜头运动/.test(src),
      hasComposition: /构图/.test(src),
      nearMarked: /景别：近景（固定镜头）/.test(src),
      midPlain: /景别：中景\n/.test(src),
      closePlain: /景别：特写\n/.test(src),
      hasFormatter: typeof formatShotTypeLabel === 'function',
    };
  });
  console.log(JSON.stringify({ errors, result }, null, 2));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
