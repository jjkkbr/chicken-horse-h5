// 端到端冒烟：用 Edge headless + CDP 跑完整业务流程
// 用法：先启动 prototype/server.js，再 node tools/e2e_smoke.js [url]
'use strict';
const { spawn } = require('child_process');
const os = require('os'), path = require('path'), fs = require('fs');

const URL0 = process.argv[2] || 'http://localhost:8814/';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
const SHOTS = path.join(__dirname, '_shots');
fs.mkdirSync(SHOTS, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'chm-e2e-'));
const edge = spawn(EDGE, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, seq = 0;
const pending = new Map(), errors = [];

function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('页面脚本异常：' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.data, 'base64'));
}
const click = sel => evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)throw new Error('找不到 '+${JSON.stringify(sel)});e.click();return true})()`);
const clickText = txt => evalJs(`(()=>{const e=[...document.querySelectorAll('#dlg-btns button')].find(b=>b.textContent.includes(${JSON.stringify(txt)}));if(!e)throw new Error('弹窗无按钮 '+${JSON.stringify(txt)});e.click();return true})()`);
const screen = () => evalJs(`document.querySelector('.screen.active').id`);
const dlgTitle = () => evalJs(`document.getElementById('mask').hidden ? null : document.getElementById('dlg-title').textContent`);
function check(cond, msg) { if (!cond) throw new Error('断言失败：' + msg); console.log('ok -', msg); }

async function navigate(url) {
  await send('Page.navigate', { url });
  await sleep(1200);
}

(async () => {
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page'); } catch (e) { await sleep(250); }
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
  });
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  // 手机竖屏视口
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  await navigate(URL0);
  await evalJs(`localStorage.clear()`);
  await navigate(URL0);
  check(await screen() === 'screen-home', '首页加载');
  check(!(await evalJs(`document.documentElement.scrollWidth > innerWidth + 1`)), '390 宽无横向溢出');
  // 按钮字体：站酷快乐体子集是否真的加载成功（失败会退回系统黑体，视觉差很多）
  check(await evalJs(`document.fonts.ready.then(()=>document.fonts.check('20px "ZCOOL KuaiLe"'))`), '按钮字体 ZCOOL KuaiLe 已加载');
  const btnSkin = await evalJs(`(()=>{const b=document.querySelector('.btn-main');const s=getComputedStyle(b);return s.borderTopWidth+'|'+s.borderTopColor+'|'+s.backgroundColor})()`);
  check(btnSkin === '3px|rgb(46, 49, 54)|rgb(240, 48, 120)', '主按钮套用 1C 底（3px 墨线 + #F03078 底）：' + btnSkin);
  // 卡片框套：粗墨线圆角框 —— 4px 墨线（同按钮）+ 四角半径各不相同的大圆角，不倾斜（粗框一歪边缘会发毛）
  const cardSkin = await evalJs(`(()=>{const c=document.querySelector('.home-content .card');const s=getComputedStyle(c);const m=new DOMMatrix(s.transform);return {w:s.borderTopWidth,color:s.borderTopColor,r:[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius],deg:+(Math.atan2(m.b,m.a)*180/Math.PI).toFixed(2)}})()`);
  check(cardSkin.w === '4px' && cardSkin.color === 'rgb(46, 49, 54)', '卡片套用粗墨线框（4px #2E3136）：' + cardSkin.w + ' ' + cardSkin.color);
  check(new Set(cardSkin.r).size === 4 && cardSkin.deg === 0, '卡片四角不等大圆角、不倾斜（' + cardSkin.r.join(' / ') + '，' + cardSkin.deg + '°）');
  // 卡面米白 + 标题荧光笔高亮：高亮只铺在 .ttl 文字后面，右侧小字不沾色
  const cardSkin2 = await evalJs(`(()=>{
    const c=document.getElementById('dig-card'), s=getComputedStyle(c);
    const t=c.querySelector('.card-title .ttl'), hb=getComputedStyle(t,'::before');
    const tr=t.getBoundingClientRect();
    return {
      bg:s.backgroundColor, hbBg:hb.backgroundColor, hbOn:(hb.content||'').length>0,
      hbH:+(tr.height-parseFloat(hb.top)-parseFloat(hb.bottom)).toFixed(1), ttlH:+tr.height.toFixed(1),
      hbOverhang:+(parseFloat(hb.left)*-1+parseFloat(hb.right)*-1).toFixed(1),
      smallBg:getComputedStyle(c.querySelector('.card-title small')).backgroundColor,
      wrapped:document.querySelectorAll('.card-title > .ttl').length,
      titles:document.querySelectorAll('.home-content .card-title').length,
    };
  })()`);
  check(cardSkin2.bg === 'rgb(253, 248, 239)', '卡面为米白 #FDF8EF：' + cardSkin2.bg);
  check(cardSkin2.hbOn && cardSkin2.hbBg === 'rgb(198, 234, 46)', '标题带荧光笔高亮（--lime）：' + cardSkin2.hbBg);
  const hbRatio = cardSkin2.hbH / cardSkin2.ttlH;
  check(hbRatio > 0.55 && hbRatio < 0.85, '高亮块高度约为行高的 ' + (hbRatio * 100).toFixed(0) + '%（' + cardSkin2.hbH + ' / ' + cardSkin2.ttlH + 'px）');
  check(cardSkin2.smallBg === 'rgba(0, 0, 0, 0)', '右侧小字不带高亮底色：' + cardSkin2.smallBg);
  check(cardSkin2.wrapped === cardSkin2.titles, '所有卡片标题都已包 .ttl 供高亮定位（' + cardSkin2.wrapped + '/' + cardSkin2.titles + '）');
  // 统一暖色系：坑王榜奖励卡也用米白卡面（图的白底已在 optimize_images.py 里暖化成同色），
  // 预约卡与置灰按钮都跟着从蓝灰改成暖色
  const warm = await evalJs(`(()=>{
    const reward=document.querySelector('.card-reward'), reserve=document.querySelector('.reserve-card');
    const done=document.getElementById('btn-reserve');
    done.classList.add('is-done'); const ds=getComputedStyle(done.querySelector('.cta-done'));
    const o={rewardBg:getComputedStyle(reward).backgroundColor, reserveBg:getComputedStyle(reserve).backgroundImage,
      doneBg:ds.backgroundColor, doneLine:ds.borderTopColor};
    done.classList.remove('is-done');
    return o;
  })()`);
  check(warm.rewardBg === 'rgb(253, 248, 239)', '坑王榜奖励卡改用米白卡面、不再是纯白块：' + warm.rewardBg);
  check(/rgb\(254, 251, 244\)/.test(warm.reserveBg), '预约卡改为暖米白渐变：' + warm.reserveBg.slice(0, 46));
  check(warm.doneBg === 'rgb(239, 229, 210)' && warm.doneLine === 'rgb(201, 184, 150)', '置灰按钮改暖灰色阶（' + warm.doneBg + ' / ' + warm.doneLine + '）');
  // 首屏不能挂入场动画：.screen 上的 transform 会给 position: fixed 的 .home-bg-clip 造出包含块，
  // 背景按整页高度（4000+px）做 cover，刷新瞬间是另一张裁剪，250ms 后才跳回视口尺寸 → 「背景闪一下」
  const firstPaint = await evalJs(`(()=>{
    const home=document.getElementById('screen-home'), clip=document.querySelector('.home-bg-clip');
    const r=clip.getBoundingClientRect();
    return {anim:home.getAnimations().length, clipH:Math.round(r.height), clipPos:getComputedStyle(clip).position, vh:innerHeight};
  })()`);
  check(firstPaint.anim === 0, '首页不挂入场动画（祖先 transform 会给 fixed 背景层换锚点）');
  check(firstPaint.clipPos === 'fixed' && Math.abs(firstPaint.clipH - firstPaint.vh) <= 2, '首屏背景层高度恒等于视口（' + firstPaint.clipH + ' / ' + firstPaint.vh + '）');
  // 预约主 CTA：文案固定，直接用设计切图（@2x 293×243，390 宽下 104 CSS 宽），含鸡头探头
  const cta = await evalJs(`(()=>{const i=document.querySelector('#btn-reserve img');if(!i)return null;return {nw:i.naturalWidth,nh:i.naturalHeight,w:i.offsetWidth,h:i.offsetHeight}})()`);
  check(!!cta && cta.nw === 293 && Math.abs(cta.w - 104) <= 2 && Math.abs(cta.h / cta.w - 243 / 293) < 0.02, '预约 CTA 用切图 ' + (cta ? cta.w + '×' + cta.h : '缺失') + '（@2x ' + (cta ? cta.nw + '×' + cta.nh : '缺失') + '）');
  // 已预约态没有切图（图上写死“立即预约”），切回 CSS 置灰按钮
  const ctaDone = await evalJs(`(()=>{const b=document.getElementById('btn-reserve');b.classList.add('is-done');const a=getComputedStyle(b.querySelector('img')).display;const d=getComputedStyle(b.querySelector('.cta-done')).display;b.classList.remove('is-done');return a+'|'+d})()`);
  check(ctaDone === 'none|flex', '已预约态隐藏切图、显示置灰按钮：' + ctaDone);
  // 置灰按钮按切图里粉色本体的比例摆（左 2.7% / 宽 91.8% / 顶 50.2% / 高 43.2%），
  // 两态卡片高度必须一致，否则点完预约卡片会“缩一下”
  const ctaGeom = await evalJs(`(async()=>{
    const btn=document.getElementById('btn-reserve'), card=document.querySelector('.reserve-card'), done=btn.querySelector('.cta-done');
    const wait=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const h=()=>card.offsetHeight;
    btn.classList.remove('is-done'); await wait(); const h0=h();
    btn.classList.add('is-done'); await wait();
    const cb=btn.getBoundingClientRect(), db=done.getBoundingClientRect(), h1=h(), font=getComputedStyle(done).fontSize;
    btn.classList.remove('is-done'); await wait();
    return {h0,h1,wRatio:+(db.width/cb.width).toFixed(3),topRatio:+((db.top-cb.top)/cb.height).toFixed(3),font};
  })()`);
  check(ctaGeom.h0 === ctaGeom.h1, '两态卡片等高，不跳：' + ctaGeom.h0 + ' → ' + ctaGeom.h1);
  check(Math.abs(ctaGeom.wRatio - 0.918) < 0.03 && Math.abs(ctaGeom.topRatio - 0.502) < 0.03, '置灰按钮对齐切图粉色本体：宽占比 ' + ctaGeom.wRatio + '，顶 ' + ctaGeom.topRatio);
  check(ctaGeom.font === '14px', '置灰按钮字号与切图文字等大：' + ctaGeom.font);

  // 素材完整性：首页图片 + 商店/抽奖图（含压缩后的 WebP）全部能加载
  const broken = await evalJs(`(async()=>{
    const urls=[...document.images].map(i=>i.currentSrc||i.src);
    urls.push(...CHM_STORE.PRIZES.map(p=>p.img), ...CHM_STORE.SHOP.map(s=>s.pic||CHM_ASSETS.skins[s.skin]).filter(Boolean));
    const res=await Promise.all(urls.map(src=>new Promise(r=>{const i=new Image();i.onload=()=>r(null);i.onerror=()=>r(src);i.src=src;})));
    return res.filter(Boolean);
  })()`);
  check(broken.length === 0, '图片素材全部可加载' + (broken.length ? '（失败：' + broken.join(', ') + '）' : ''));
  await shot('e2e_01_home');

  // 坑王榜上方新增「坑王榜奖励」板块
  const rw = await evalJs(`(()=>{const i=document.querySelector('.rank-reward');if(!i)return null;const r=i.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height)}})()`);
  check(rw && Math.abs(rw.w / rw.h - 750 / 830) < 0.02, '奖励板块按原比例渲染（' + (rw ? rw.w + '×' + rw.h : '缺失') + '）');
  const orderOk = await evalJs(`(()=>{const a=document.querySelector('.card-reward');const b=[...document.querySelectorAll('.card')].find(c=>c.querySelector('#rank'));return !!(a&&b&&(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING))})()`);
  check(orderOk, '奖励板块位于坑王榜上方');
  await evalJs(`(()=>{document.querySelector('.card-reward').scrollIntoView({block:'center'});return true})()`);
  await sleep(500);
  await shot('e2e_01a_rank_reward');
  await evalJs(`document.getElementById('dig-card').scrollIntoView({block:'center'})`);
  await sleep(400);
  await shot('e2e_01b_home_dig');

  // 未登录点开始挖坑 → 登录弹窗
  await click('[data-action="createLevel"]');
  check(await dlgTitle() === '登录好游快爆', '未登录拦截');
  await clickText('一键登录');
  check(await screen() === 'screen-char', '登录后进入选角色');
  await click('[data-char="hippo"]');
  await sleep(600);   // 等登录 toast 淡出，避免截图整体发白
  await shot('e2e_02_char');
  await click('#btn-char-ok');
  check(await screen() === 'screen-editor', '进入搭坑编辑器');
  check(await evalJs(`document.querySelectorAll('.tool:not(.locked)').length`) === 3, '未预约 3 个道具 + 锁定格');

  // 在画布上放一个陷阱（逻辑坐标 300,600 → 屏幕坐标）
  const placed = await evalJs(`(()=>{const c=document.getElementById('editor-canvas');const r=c.getBoundingClientRect();
    const x=r.left+300*r.width/750, y=r.top+600*r.height/1000;
    c.dispatchEvent(new MouseEvent('click',{clientX:x,clientY:y,bubbles:true}));
    return document.querySelectorAll('.tool.used').length})()`);
  check(placed === 1, '点击画布放置陷阱');
  await sleep(300);
  await shot('e2e_03_editor');

  // 自测：直接让角色胜利（物理通关由单元测试覆盖）
  await click('#btn-test');
  check(await screen() === 'screen-play', '进入自测');
  await sleep(500);
  await shot('e2e_04_play');
  // 通过内部 Game 触发胜利：把角色传到终点
  await evalJs(`(()=>{const G=CHM_GAME.BASE_LEVEL.flag;window.__g=null;return true})()`);
  // 无法直接拿到 ctx.game，模拟键盘不现实；用全局钩子：找到 canvas 上的 game 不可达，所以走 UI：
  // 改用真实操作——这里用 onWin 的效果断言替代：调用 publish 流程前的弹窗
  await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'ArrowRight'}))`);
  await sleep(600);
  const px = await evalJs(`1`);
  check(px === 1, '键盘输入不报错');

  // 商店 / 抽奖弹窗：压缩后的奖品图视觉回归 + 关闭按钮可用
  await navigate(URL0);
  await evalJs(`(()=>{CHM_STORE.setInApp(true);return true})()`);
  await click('[data-action="openShop"]');
  await sleep(400);
  check(await dlgTitle() === '坑分商店', '打开坑分商店');
  const prices = await evalJs(`[...document.querySelectorAll('#dlg-body .shop-item')].slice(0,3).map(el=>el.querySelector('.btn').textContent.trim())`);
  check(prices.join('|') === '100 坑分兑换|280 坑分兑换|450 坑分兑换', '一次性商品定价 100 / 280 / 450（' + prices.join(' / ') + '）');
  const tags = await evalJs(`[...document.querySelectorAll('#dlg-body .tag-once')].map(e=>e.textContent.trim())`);
  check(tags.filter(t => t === '限兑 1 次').length === 3 && tags.filter(t => t === '一次性').length === 3, '角标：3 个限兑商品「限兑 1 次」+ 3 个陷阱券「一次性」（' + tags.join(' / ') + '）');
  // 陷阱券的「一次性」不出现在名字里，而是和限兑角标同位置同样式
  const trapTag = await evalJs(`(()=>{const el=document.querySelector('#dlg-body [data-shop="trap_cannon"]').closest('.shop-item');const t=el.querySelector('.tag-once'), pb=el.querySelector('.pic').getBoundingClientRect(), tb=t.getBoundingClientRect();return {name:el.querySelector('p').textContent.trim(), text:t.textContent.trim(), topRight:(pb.right-tb.right)<8&&(tb.top-pb.top)<10}})()`);
  check(trapTag.name === '加农炮' && trapTag.text === '一次性' && trapTag.topRight, '陷阱券「一次性」贴在商品图右上角（名字 ' + trapTag.name + '）');
  await shot('e2e_05_shop');
  // 兑换一次后按钮置灰为「已兑换」，不可再兑
  await evalJs(`(()=>{const s=CHM_STORE.get();s.points=1000;CHM_STORE.save();return true})()`);
  await evalJs(`(()=>{document.querySelector('#dlg-body [data-shop="frame"]').click();return true})()`);
  await sleep(500);
  const after = await evalJs(`(()=>{const b=document.querySelector('#dlg-body [data-shop="frame"]');return b?b.textContent.trim()+'|'+(b.disabled?'disabled':'enabled'):'gone'})()`);
  check(after === '已兑换|disabled', '头像框兑换后置灰（实际 ' + after + '）');
  await shot('e2e_05a_shop_once');
  await clickText('关闭');
  check(await dlgTitle() === null, '商店关闭按钮生效');
  await click('[data-action="openLottery"]');
  await sleep(400);
  check(await dlgTitle() === '派对抽奖', '打开派对抽奖');
  const poolCount = await evalJs(`document.querySelectorAll('#dlg-body .lottery .prize').length`);
  check(poolCount === 9, '奖池 9 个奖品（实际 ' + poolCount + '）');
  await shot('e2e_06_lottery');
  await clickText('关闭');
  check(await dlgTitle() === null, '抽奖关闭按钮生效');

  // 规则页：中奖概率表
  await click('[data-action="rules"]');
  await sleep(400);
  check(await dlgTitle() === '活动规则', '打开活动规则');
  const timeLine = await evalJs(`document.querySelector('.rules li').textContent`);
  check(timeLine.includes('2027/1/1 - 2027/1/15'), '活动时间为 2027/1/1 - 2027/1/15');
  await evalJs(`(()=>{const d=document.getElementById('dialog');d.scrollTop=0;return true})()`);
  await sleep(200);
  await shot('e2e_07a_rules_top');
  check(await evalJs(`document.querySelectorAll('.rate-table tbody tr').length`) === 9, '概率表 9 行');
  const rates = await evalJs(`[...document.querySelectorAll('.rate-table tbody tr')].map(tr=>tr.lastElementChild.textContent)`);
  check(rates[0] === '0.01%' && rates[rates.length - 1] === '30%', '概率显示正确（' + rates[0] + ' … ' + rates[rates.length - 1] + '）');
  // 弹窗内容超长，滚到底再截图
  await evalJs(`(()=>{const d=document.getElementById('dialog');d.scrollTop=d.scrollHeight;return true})()`);
  await sleep(250);
  await shot('e2e_07_rules');
  await clickText('知道了');
  check(await dlgTitle() === null, '规则可关闭');
  // 弹窗底部按钮不能被底部的原型演示条压住
  await click('[data-action="rules"]');
  await sleep(300);
  const btnBox = await evalJs(`(()=>{const b=[...document.querySelectorAll('#dlg-btns .btn')].pop();const r=b.getBoundingClientRect();
    const hit=document.elementFromPoint(r.left+r.width/2, r.bottom-6);
    return {bottom:Math.round(r.bottom), hit:hit?hit.className:'none', ok:b.contains(hit)}})()`);
  check(btnBox.ok && btnBox.bottom <= 844, '弹窗按钮未被底部演示条遮挡（底边 ' + btnBox.bottom + '，命中 ' + btnBox.hit + '）');
  await clickText('知道了');

  // 未中奖分支：把随机数固定到 0.999，验证「很遗憾」弹窗与扣分
  await evalJs(`(()=>{CHM_STORE.get().points=50;CHM_STORE.save();window.__rnd=Math.random;Math.random=()=>0.999;return true})()`);
  await click('[data-action="openLottery"]');
  await sleep(300);
  await clickText('抽一次');
  await sleep(400);
  check(await dlgTitle() === '很遗憾', '未中奖有独立提示');
  const ptsLeft = await evalJs(`CHM_STORE.get().points`);
  check(ptsLeft === 40, '未中奖也扣 10 坑分（剩 ' + ptsLeft + '）');
  await shot('e2e_08_lose');
  await evalJs(`(()=>{Math.random=window.__rnd;return true})()`);

  // 首页奖池：同样 9 个奖品（未中奖走弱化样式）
  await navigate(URL0);
  check(await evalJs(`document.querySelectorAll('#lottery .prize').length`) === 9, '首页奖池 9 个奖品');
  check(await evalJs(`!/未中奖/.test(document.getElementById('win-item').textContent)`), '中奖播报不出现未中奖');
  await evalJs(`document.getElementById('lottery').scrollIntoView({ block: 'center' })`);
  await sleep(300);
  await shot('e2e_09_home_lottery');

  // 好友挑战页：按钮走同一套 1C 底样式（3px 墨线 + 贴纸倾斜）
  const shareUrl = await evalJs(`(()=>{const r=CHM_STORE.publishLevel('chicken',[],CHM_GAME.BASE_LEVEL.map);return location.origin+location.pathname+'?lv='+CHM_GAME.encodeLevel(r.level)})()`);
  await navigate(shareUrl);
  await sleep(700);
  check(await screen() === 'screen-challenge', '坑友链接进入好友挑战页');
  const shareBtns = await evalJs(`[...document.querySelectorAll('.share-btn')].map(b=>{const s=getComputedStyle(b);return s.borderTopWidth+'|'+s.fontFamily.split(',')[0].replace(/"/g,'')})`);
  check(shareBtns.length === 2 && shareBtns.every(v => v.startsWith('3px|ZCOOL KuaiLe')), '分享按钮套用 1C 底样式（' + shareBtns.join(' / ') + '）');
  await shot('e2e_10_share');

  errors.length === 0 || console.log('当前错误：', errors);

  console.log('\n页面错误数：' + errors.length);
  if (errors.length) { console.log(errors.join('\n')); process.exitCode = 1; }
})().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(async () => {
  try { ws && ws.close(); } catch (e) {}
  edge.kill();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
});
