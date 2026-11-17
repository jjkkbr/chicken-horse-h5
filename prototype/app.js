// app.js — 页面路由、弹窗与业务流程
(function () {
  'use strict';

  const A = window.CHM_ASSETS || { chars: {}, bgs: {}, skins: {} };
  const G = window.CHM_GAME;
  const S = window.CHM_STORE;
  const $ = sel => document.querySelector(sel);
  const CHAR_IDS = Object.keys(A.chars).length ? Object.keys(A.chars) : ['chicken'];
  const esc = str => String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const charName = id => (A.chars[id] && A.chars[id].name) || id;

  // 当前流程上下文
  const ctx = {
    mode: null,          // 'dig' | 'test' | 'challenge'
    charId: 'chicken',
    traps: [],
    toolbox: [],
    slot4Unlocked: false,   // 本次创建关卡是否已解锁第 4 格
    voucherType: null,      // 本次创建关卡第 4 格使用的一次性陷阱
    selected: -1,
    flipDir: 1,
    challenge: null,     // 解码后的好友关卡
    friendNick: null,
    revengeTo: null,     // 反坑对象昵称
    fromLibrary: false,  // 是否从地图库直接开玩
    game: null,
    nudged: false,
    afterChar: null,
  };

  // ───────────────────── 基础 UI ─────────────────────
  const homeKvMask = $('#kv-mask');
  const heroKvBg = $('#screen-home .kv-bg');
  // 头图随滚动变暗：0 → 0.5，保持可见并作为内容层背景
  function updateHomeKv() {
    if (!homeKvMask) return;
    const y = $('#screen-home').classList.contains('active') ? window.scrollY : 0;
    const dark = Math.min(0.5, y / 1000);
    homeKvMask.style.background = 'rgba(0,0,0,' + dark.toFixed(3) + ')';
    if (heroKvBg) heroKvBg.style.filter = 'brightness(' + (1 - dark).toFixed(3) + ')';
    // 滚过首屏后收起悬浮的「规则 / 我的奖励」：白底贴纸压在正文上会挡住文案
    document.body.classList.toggle('kv-tools-away', y > 420);
  }

  function show(id) {
    document.querySelectorAll('.screen').forEach(el => el.classList.toggle('active', el.id === 'screen-' + id));
    window.scrollTo(0, 0);
    if (id !== 'play') stopGame();
    if (id === 'home') { renderHome(); updateHomeKv(); }
  }

  // 回首页并平滑下滑到「给好友挖个坑」卡片：弹窗里的“去挖坑 / 换张地图”等入口统一走这里
  function goHomeToDig() {
    closeDialog();
    stopGame();
    if ($('#screen-home').classList.contains('active')) renderHome();
    else show('home');
    const card = $('#dig-card');
    if (!card) return;
    // 等首页布局稳定后再滚动，避免被 show() 的回到顶部覆盖
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const top = Math.max(0, card.getBoundingClientRect().top + window.scrollY - 12);
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
      card.classList.remove('dig-flash');
      void card.offsetWidth;
      card.classList.add('dig-flash');
      setTimeout(() => card.classList.remove('dig-flash'), 1400);
    }));
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
  }

  // 通用弹窗：buttons = [{text, cls, onClick, keep}]
  let lastFocus = null;
  function dialog(title, html, buttons, opts) {
    lastFocus = document.activeElement;
    $('#dlg-title').textContent = title;
    $('#dlg-body').innerHTML = html;
    const box = $('#dlg-btns');
    box.innerHTML = '';
    (buttons || [{ text: '知道了' }]).forEach(b => {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || 'btn-main');
      el.textContent = b.text;
      el.addEventListener('click', () => { if (!b.keep) closeDialog(); if (b.onClick) b.onClick(); });
      box.appendChild(el);
    });
    $('#dialog').classList.toggle('bottom', !!(opts && opts.bottom));
    $('#mask').hidden = false;
    const first = box.querySelector('button') || $('.dlg-close');
    first.focus();
  }
  function closeDialog() {
    $('#mask').hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  // 登录前置判断：信息展示外的操作都要先登录
  function needLogin(next) {
    if (S.get().loggedIn) return next();
    dialog('登录好游快爆', '<p>参与活动需要先登录快爆账号。</p><p class="muted">原型演示：点击下方按钮模拟登录成功。</p>', [
      { text: '一键登录', onClick: () => { S.login(); updateDemoBar(); toast('登录成功：' + S.get().nick); next(); } },
      { text: '取消', cls: 'btn-ghost' },
    ]);
  }

  // 站外打开：领奖类操作引导到快爆
  function needApp(next) {
    if (S.get().inApp) return next();
    dialog('打开好游快爆参与', '<p>当前在浏览器中打开，奖励需在快爆 APP 内领取。</p><p class="muted">原型演示：点击“打开快爆”模拟唤起 APP。</p>', [
      { text: '打开快爆', onClick: () => { S.setInApp(true); updateDemoBar(); toast('已在快爆中打开'); next(); } },
      { text: '下载快爆', cls: 'btn-ghost', onClick: () => toast('跳转应用商店下载（模拟）') },
    ]);
  }

  // 外部任务：弹窗模拟前往，点击领取坑分
  function externalTask(id, title, body, cta) {
    needLogin(() => {
      dialog(title, `<p>${body}</p><p class="muted">原型演示：点击下方按钮模拟完成任务。</p>`, [
        { text: cta, onClick: () => {
          const pts = S.complete(id);
          renderHome();
          toast(pts ? `任务完成，+${pts} 坑分` : '今天已经完成过啦');
        } },
        { text: '取消', cls: 'btn-ghost' },
      ]);
    });
  }

  // ───────────────────── 首页 ─────────────────────
  function renderHome() {
    const s = S.get();
    $('#join-count').textContent = S.joinCount().toLocaleString();
    $('#global-reserve').textContent = S.globalReserve().toLocaleString();
    const rb = $('#btn-reserve');
    // 未预约用切图（文字烘焙在图里），已预约切成 CSS 置灰态
    rb.classList.toggle('is-done', s.reserved);
    rb.disabled = s.reserved;
    $('#stat-levels').textContent = s.levels.length;
    $('#stat-victims').textContent = S.totalVictims();
    $('#stat-points').textContent = s.points;

    // 里程碑
    const g = S.globalReserve(), max = S.MILESTONES[S.MILESTONES.length - 1].n;
    $('#milestone').innerHTML =
      `<div class="ms-bar"><i style="width:${Math.min(100, (g / max) * 100)}%"></i></div>` +
      S.MILESTONES.map(m => `<div class="ms-node ${g >= m.n ? 'done' : ''}" style="left:${(m.n / max) * 100}%">
        <span class="dot"></span><b>${m.label}</b><em>${m.reward}</em></div>`).join('');

    // 任务
    $('#task-list').innerHTML = S.TASKS.map(t => {
      const n = S.taskProgress(t.id), done = n >= t.limit;
      return `<li><div><b>${t.name}</b><span>+${t.points} 坑分 · ${n}/${t.limit}${t.daily ? '（每日）' : ''}</span></div>
        <button class="btn btn-sm ${done ? 'btn-done' : 'btn-main'}" data-task="${t.id}" ${done ? 'disabled' : ''}>${done ? '已完成' : '去完成'}</button></li>`;
    }).join('');

    // 商店
    $('#shop').innerHTML = S.SHOP.map(shopCard).join('');

    // 抽奖奖池
    $('#lottery').innerHTML = S.PRIZES.map(p => {
      const pic = p.img ? `<img src="${p.img}" alt="${p.name}">` : `<span>${p.icon}</span>`;
      return `<div class="prize${p.lose ? ' lose' : ''}">${pic}<p>${p.name}</p></div>`;
    }).join('');
    renderWinCarousel();

    renderTeam();

    const medal = (A.medal || 'assets/img/medal.webp');
    $('#rank').innerHTML = S.rankList().map(r =>
      `<li class="${r.me ? 'me' : ''}"><span class="no">${r.rank === 1 ? `<img class="crown" src="${medal}" alt="冠军勋章">` : r.rank}</span><span class="nick">${esc(r.nick)}</span><span class="n">坑死 ${r.n} 人</span></li>`).join('');
  }

  function renderTeam() {
    const t = S.get().team;
    const slots = [0, 1, 2].map(i => {
      const m = t && t.members[i];
      return m ? `<div class="mate"><span class="ava">${esc(m.nick.slice(0, 1))}</span><p>${esc(m.nick)}${m.me ? '（我）' : ''}</p></div>`
               : `<div class="mate empty"><span class="ava">+</span><p>待加入</p></div>`;
    }).join('');
    let btns;
    if (!t) btns = `<button class="btn btn-main" data-action="teamCreate">组队玩鸡马</button>`;
    else if (t.members.length < 3) btns = `<button class="btn btn-ghost" data-action="teamLeave">退出队伍</button><button class="btn btn-main" data-action="teamInvite">邀请好友（${t.members.length}/3）</button>`;
    else btns = `<button class="btn btn-ghost" disabled>已满员，自动参与锦鲤抽奖</button>`;
    $('#team').innerHTML = `<div class="team-prize">🎁 锦鲤奖励：小鸡与小马开服全家桶皮肤 ×3 队 · 上线日开奖</div><div class="mates">${slots}</div><div class="row">${btns}</div>`;
  }

  // ───────────────────── 中奖轮播 ─────────────────────
  let winTimer = null, winSwap = null, winIdx = 0, winList = [];
  function buildWinList() {
    const me = S.get().nick;
    let names = S.rankList().map(r => r.nick.replace('（我）', '')).filter(n => n && n !== me);
    if (!names.length) names = ['坑神本神', '弹簧侠', '锯片收藏家', '羊了个羊'];
    const prizes = S.PRIZES.filter(p => !p.lose).map(p => p.name);   // 中奖播报不播「未中奖」
    const n = Math.min(6, Math.max(3, names.length));
    return Array.from({ length: n }, (_, i) => ({
      nick: names[i % names.length],
      prize: prizes[i % prizes.length],
    }));
  }
  function renderWinCarousel() {
    const item = $('#win-item');
    if (!item) return;
    clearInterval(winTimer); winTimer = null;
    clearTimeout(winSwap); winSwap = null;
    winList = buildWinList();
    winIdx = 0;
    item.classList.remove('out');
    const paint = w => { item.innerHTML = `<b>${esc(w.nick)}</b> 抽中了 <em>${esc(w.prize)}</em>`; };
    paint(winList[0]);
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || winList.length < 2) return;
    winTimer = setInterval(() => {
      item.classList.add('out');
      winSwap = setTimeout(() => {
        winIdx = (winIdx + 1) % winList.length;
        paint(winList[winIdx]);
        item.classList.remove('out');
      }, 260);
    }, 2800);
  }

  // ───────────────────── 选角色 ─────────────────────
  let charRaf = null;
  function openCharSelect(after) {
    ctx.afterChar = after;
    const grid = $('#char-grid');
    grid.innerHTML = CHAR_IDS.map(id => {
      const c = A.chars[id];
      const idle = c && c.anims.idle;
      // 每帧宽 c.w，缩略图容器 60px 宽，需要把整条 sprite sheet 缩放到 frames×60px
      // 这样 background-position:0 0 正好只显示第 0 帧
      const bgSize = idle ? `${idle.frames * 60}px auto` : 'auto 100%';
      const bgImg  = idle ? `url(${idle.src})` : 'none';
      return `<button class="char-btn ${id === ctx.charId ? 'on' : ''}" role="radio" aria-checked="${id === ctx.charId}" data-char="${id}">
        <span class="thumb" style="background-image:${bgImg};background-size:${bgSize}"></span>${charName(id)}</button>`;
    }).join('');
    show('char');
    const cv = $('#char-canvas'), c2 = cv.getContext('2d');
    let t0 = performance.now();
    cancelAnimationFrame(charRaf);
    const loop = now => {
      if (!$('#screen-char').classList.contains('active')) return;
      const t = (now - t0) / 1000;
      c2.clearRect(0, 0, cv.width, cv.height);
      c2.save(); c2.scale(2.2, 2.2);
      G.drawChar(c2, A, ctx.charId, 'win', Math.floor(t * 12), 68, 96, 1);
      c2.restore();
      charRaf = requestAnimationFrame(loop);
    };
    charRaf = requestAnimationFrame(loop);
    $('#char-name').textContent = charName(ctx.charId);
  }

  // ───────────────────── 搭坑编辑器 ─────────────────────
  let edRaf = null, ghost = null;
  function openEditor(fresh) {
    if (fresh) {
      ctx.traps = [];
      ctx.toolbox = S.rollToolbox().map(type => ({ type, used: false }));
      ctx.slot4Unlocked = false;
      ctx.voucherType = null;
      // 商店购买的一次性陷阱：创建新地图时消耗一张券，直接填入第 4 格
      const voucher = S.takeTrapVoucher();
      if (voucher) {
        ctx.toolbox.push({ type: voucher, used: false });
        ctx.slot4Unlocked = true;
        ctx.voucherType = voucher;
        toast(`已使用一次性陷阱：${G.TRAP_DEFS[voucher].label}`);
      }
      ctx.selected = ctx.toolbox.findIndex(x => !x.used);
      G.setMap(G.randomSeed());   // 每次新挖坑随机一张地图
    }
    $('#editor-title').textContent = ctx.revengeTo ? `反坑 @${ctx.revengeTo}` : '挖坑中';
    renderToolbox();
    show('editor');
    const cv = $('#editor-canvas');
    cancelAnimationFrame(edRaf);
    const t0 = performance.now();
    const loop = now => {
      if (!$('#screen-editor').classList.contains('active')) return;
      G.drawEditor(cv, { assets: A, traps: ctx.traps, ghost, charId: ctx.charId, time: (now - t0) / 1000 });
      edRaf = requestAnimationFrame(loop);
    };
    edRaf = requestAnimationFrame(loop);
  }

  function renderToolbox() {
    let html = ctx.toolbox.map((it, i) => {
      const d = G.TRAP_DEFS[it.type];
      const icon = d.iconImg ? `<img class="tool-img" src="${d.iconImg}" alt="">` : `<span>${d.icon}</span>`;
      const oneTime = i === 3 && ctx.voucherType && it.type === ctx.voucherType;
      return `<button class="tool ${i === ctx.selected ? 'on' : ''} ${it.used ? 'used' : ''}" data-tool="${i}" ${it.used ? 'disabled' : ''} aria-pressed="${i === ctx.selected}">
        ${icon}${d.label}${oneTime ? '<em>一次性</em>' : ''}</button>`;
    }).join('');
    if (!ctx.slot4Unlocked) html += `<button class="tool locked" data-action="lockedSlot"><span>🔒</span>第 4 格<em>5爆米花/3分</em></button>`;
    $('#toolbox').innerHTML = html;
    $('#reroll-left').textContent = S.rerollLeft();
    $('#btn-reroll').disabled = !S.canReroll() || ctx.traps.length > 0;
  }

  // 第 4 格解锁：5 爆米花 或 3 坑分，随机一个与前三个不同的陷阱
  function unlockSlotDialog() {
    const s = S.get();
    dialog('解锁第 4 个陷阱位', `<p>消耗 <b>5 爆米花</b> 或 <b>3 坑分</b>，获得一个陷阱。</p><p class="muted">每次创建新关卡都需要重新解锁。当前爆米花 <b>${s.popcorn || 0}</b> · 坑分 <b>${s.points}</b>。</p>`, [
      { text: '5 爆米花解锁', keep: true, onClick: () => tryUnlockSlot('popcorn') },
      { text: '3 坑分解锁', cls: 'btn-ghost', keep: true, onClick: () => tryUnlockSlot('points') },
      { text: '取消', cls: 'btn-ghost' },
    ]);
  }
  function tryUnlockSlot(currency) {
    if (ctx.slot4Unlocked) return;
    const used = new Set(ctx.toolbox.slice(0, 3).map(t => t.type));
    const pool = G.TRAP_TYPES.filter(t => !used.has(t));
    const r = S.unlockSlot(currency, pool);
    if (!r.ok) return toast(r.msg);
    ctx.slot4Unlocked = true;
    ctx.toolbox.push({ type: r.type, used: false });
    ctx.selected = ctx.toolbox.length - 1;
    closeDialog();
    renderToolbox();
    const d = G.TRAP_DEFS[r.type];
    toast(`解锁成功：${d.icon} ${d.label}`);
  }

  function canvasPoint(cv, e) {
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) };
  }

  function onEditorClick(e) {
    const p = canvasPoint($('#editor-canvas'), e);
    const x = G.snap(p.x), y = G.snap(p.y);
    // 点到已放的陷阱 → 移除并退回道具栏
    const hitIdx = ctx.traps.findIndex(t => Math.abs(t.x - x) < 26 && Math.abs(t.y - y) < 26);
    if (hitIdx >= 0) {
      const t = ctx.traps.splice(hitIdx, 1)[0];
      const slot = ctx.toolbox.find(it => it.used && it.type === t.type);
      if (slot) slot.used = false;
      ctx.selected = ctx.toolbox.indexOf(slot);
      renderToolbox();
      return;
    }
    const sel = ctx.toolbox[ctx.selected];
    if (!sel || sel.used) return toast('道具用完啦，点已放的陷阱可以收回');
    if (!G.canPlace(x, y)) return toast('起点和终点附近不能放陷阱');
    ctx.traps.push({ type: sel.type, x, y, dir: ctx.flipDir });
    sel.used = true;
    ctx.selected = ctx.toolbox.findIndex(it => !it.used);
    renderToolbox();
  }

  function onEditorMove(e) {
    const sel = ctx.toolbox[ctx.selected];
    if (!sel || sel.used) { ghost = null; return; }
    const p = canvasPoint($('#editor-canvas'), e);
    ghost = { type: sel.type, x: G.snap(p.x), y: G.snap(p.y), dir: ctx.flipDir };
  }

  // ───────────────────── 闯关 ─────────────────────
  function startGame(mode) {
    ctx.mode = mode;
    ctx.nudged = false;
    ctx.revived = 0;   // 本局已使用的复活次数
    const isTest = mode === 'test';
    const level = isTest ? { traps: ctx.traps } : ctx.challenge;
    $('#play-title').textContent = isTest ? '自测：自己先过一遍' : `挑战 @${ctx.challenge.author} 的坑`;
    $('#play-tip').textContent = isTest ? '通关才能发布，原作规则：你的坑得你自己能过。' : ctx.challenge.taunt || '冲鸭！';
    if (!isTest) G.setMap(ctx.challenge.map);   // 挑战用出题人的地图
    show('play');
    const cv = $('#game-canvas');
    ctx.game = new G.Game(cv, {
      assets: A, charId: ctx.charId, traps: level.traps,
      onDeath: n => onDeath(n),
      onDeadEnd: isTest ? null : (n => onDeadEnd(n)),   // 挑战模式：三条命，死亡后由外层决定
      onWin: r => onWin(r),
    });
    ctx.game.start();
  }
  function stopGame() { if (ctx.game) { ctx.game.stop(); ctx.game = null; } }

  // 三条命：第 1 次死亡免费重来；第 2 次起可分享 / 坑分 / 爆米花换复活；无可换则退回首页
  function reviveGame() { if (!ctx.game) return; ctx.revived = (ctx.revived || 0) + 1; ctx.game.reset(); }
  function leaveChallenge() { goHomeToDig(); }
  function onDeadEnd(n) {
    if (ctx.mode !== 'challenge') return reviveGame();
    const s = S.get();
    if (n === 1) { toast('第 1 次死亡免费重来，还剩 2 条命'); return reviveGame(); }
    const canPts = s.points >= 10, canPop = (s.popcorn || 0) >= 5;
    if (n >= 3 && !canPts && !canPop) {
      dialog('三条命用完了', '<p>坑分和爆米花都不够复活，先回首页换张图玩玩吧。</p>', [{ text: '回首页', onClick: leaveChallenge }]);
      return;
    }
    const buy = (type, label) => () => {
      const r = S.buyRevive(type);
      if (!r.ok) { toast(r.msg); return onDeadEnd(n); }
      toast(label + '，已复活');
      reviveGame();
    };
    const btns = [];
    if (n === 2) btns.push({ text: '分享给好友获取复活', onClick: () => needLogin(() => needApp(() => sharePanel(location.href, '挑战链接', reviveGame))) });
    btns.push(canPts ? { text: '10 坑分兑换复活', cls: n === 2 ? 'btn-ghost' : 'btn-main', onClick: buy('points', '已扣 10 坑分') } : { text: '坑分不足 10', cls: 'btn-ghost', keep: true, onClick: () => toast('坑分不足，先去赚点坑分吧') });
    btns.push(canPop ? { text: '5 爆米花兑换复活', cls: 'btn-ghost', onClick: buy('popcorn', '已扣 5 爆米花') } : { text: '爆米花不足 5', cls: 'btn-ghost', keep: true, onClick: () => toast('爆米花不足 5 个') });
    btns.push({ text: '换张地图', cls: 'btn-ghost', onClick: leaveChallenge });
    dialog(`第 ${n} 次倒下了`, `<p>你已经死了 <b>${n}</b> 次，选一种方式继续挑战：</p><p class="muted">坑分 ${s.points} · 爆米花 ${s.popcorn || 0}</p>`, btns);
  }

  function onDeath(n) {
    if (ctx.mode !== 'challenge') return;
    // 三条命规则：死亡后的处理统一在 onDeadEnd（免费重来 / 复活选项 / 退回首页）
    const left = Math.max(0, 3 - n);
    $('#play-tip').textContent = left > 0 ? `第 ${n} 次倒下，还剩 ${left} 条命` : '三条命用完了';
  }

  function onWin(r) {
    const game = ctx.game;
    stopGame();
    if (ctx.mode === 'test') {
      dialog('自测通过 🎉', `<p>你用了 <b>${r.deaths}</b> 次死亡通关了自己的坑。</p><p>发布后生成坑友链接，看看谁会掉进去。</p>`, [
        { text: '发布并分享', onClick: publish },
        { text: '再改改', cls: 'btn-ghost', onClick: () => openEditor(false) },
      ]);
      return;
    }
    // 挑战通关
    const pts = S.recordChallenge(ctx.challenge.id, r.deaths, true, ctx.friendNick);
    const ownLevel = ctx.challenge.uid === S.get().uid;
    dialog('你过了！', `<div class="result win">${charCanvasTag('win')}</div>
      <p>死了 <b>${r.deaths}</b> 次终于通关 @${esc(ctx.challenge.author)} 的坑。</p>
      ${ownLevel ? '<p class="muted">（原型提示：这是你自己的坑，战绩按模拟好友“' + esc(ctx.friendNick) + '”记录）</p>' : ''}
      ${pts ? `<p class="hl">可领取 ${pts} 坑分</p>` : '<p class="muted">本关坑分已领完</p>'}`, [
      { text: pts ? `领取 ${pts} 坑分` : '继续', onClick: () => winReward(pts, r.deaths) },
      { text: '晒战绩', cls: 'btn-ghost', onClick: () => shareCard('win', r.deaths) },
    ]);
    playResultAnim('win');
  }

  function winReward(pts, deaths) {
    if (pts > 0) toast(`+${pts} 坑分已到账`);
    dialog('挑战成功', '<p>接下来想怎么玩？</p>', [
      { text: '继续挑战地图库', onClick: () => act('playLevelLib') },
      { text: '不够过瘾，自制地图游玩', cls: 'btn-ghost', onClick: () => { closeDialog(); needLogin(() => openCharSelect(() => openEditor(true))); } },
      { text: '晒战绩', cls: 'btn-ghost', onClick: () => shareCard('win', deaths) },
    ]);
  }

  function giveUp() {
    if (!ctx.game || ctx.mode !== 'challenge') return;
    const deaths = ctx.game.deaths;
    stopGame();
    S.recordChallenge(ctx.challenge.id, deaths, false, ctx.friendNick);
    shareCard('lose', deaths);
  }

  // 惨状 / 战绩卡
  function shareCard(kind, deaths) {
    const s = S.get();
    const lose = kind === 'lose';
    dialog(lose ? '惨状卡已生成' : '战绩卡已生成', `<div class="result ${kind}">${charCanvasTag(lose ? 'die' : 'win')}</div>
      <p class="big">${lose ? `我被 @${esc(ctx.challenge.author)} 坑死了 <b>${deaths}</b> 次` : `死了 ${deaths} 次，我还是过了 @${esc(ctx.challenge.author)} 的坑`}</p>
      <p class="muted">${lose ? '越惨越好笑，发给朋友一起被坑？' : '谁还敢来坑我？'}</p>`, [
      { text: '分享卡片', onClick: () => needLogin(() => needApp(() => sharePanel(location.href, '惨状卡'))) },
      { text: '换张地图', cls: 'btn-ghost', onClick: () => goHomeToDig() },
    ]);
    playResultAnim(lose ? 'die' : 'win');
  }

  // 结果弹窗里的角色动画
  function charCanvasTag() { return '<canvas class="result-cv" width="240" height="180" aria-hidden="true"></canvas>'; }
  function playResultAnim(anim) {
    const cv = document.querySelector('#dlg-body .result-cv');
    if (!cv) return;
    const c2 = cv.getContext('2d'), t0 = performance.now();
    const loop = now => {
      if ($('#mask').hidden || !cv.isConnected) return;
      const t = (now - t0) / 1000;
      const a = A.chars[ctx.charId] && A.chars[ctx.charId].anims[anim];
      const frames = a ? a.frames : 1;
      const f = anim === 'die' ? Math.min(frames - 1, Math.floor(t * 8)) : Math.floor(t * 12);
      c2.clearRect(0, 0, cv.width, cv.height);
      c2.save(); c2.scale(1.9, 1.9);
      G.drawChar(c2, A, ctx.charId, anim, f, 63, 90, 1);
      c2.restore();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ───────────────────── 发布与分享 ─────────────────────
  function levelUrl(level) {
    const base = location.href.split('?')[0].split('#')[0];
    return base + '?lv=' + G.encodeLevel(level);
  }

  function publish() {
    const { level, pts } = S.publishLevel(ctx.charId, ctx.traps.map(t => ({ ...t })), G.BASE_LEVEL.map);
    if (ctx.revengeTo) level.taunt = `@${ctx.revengeTo} 你坑我，我坑回来！`;
    S.save();
    ctx.revengeTo = null;
    const url = levelUrl(level);
    if (pts) toast(`发布成功 +${pts} 坑分`);
    posterDialog(level, url);
  }

  function posterDialog(level, url) {
    dialog('坑友链接已生成', `<canvas class="poster" id="poster" width="600" height="760" role="img" aria-label="分享海报"></canvas>
      <p class="muted">长按海报保存，或复制链接发给好友。</p>
      <input class="link-input" id="share-url" readonly value="${esc(url)}" aria-label="坑友链接">`, [
      { text: '分享给好友', onClick: () => needApp(() => sharePanel(url, '坑友链接')) },
      { text: '复制链接', cls: 'btn-ghost', keep: true, onClick: () => copyText(url) },
      { text: '模拟好友打开', cls: 'btn-ghost', onClick: () => { location.href = url; } },
    ]);
    drawPoster($('#poster'), level);
  }

  function drawPoster(cv, level) {
    const c2 = cv.getContext('2d');
    const bg = G.img(A.poster), logo = G.img(A.logo);
    c2.fillStyle = '#7EDDFC'; c2.fillRect(0, 0, 600, 760);
    if (bg) c2.drawImage(bg, 0, 0, 600, 750);
    c2.fillStyle = 'rgba(0,0,0,.35)'; c2.fillRect(0, 0, 600, 760);
    if (logo) c2.drawImage(logo, 120, 20, 360, 154);
    c2.fillStyle = '#fff'; c2.textAlign = 'center';
    c2.font = 'bold 40px sans-serif'; c2.fillText(`@${level.author} 给你挖了个坑`, 300, 240);
    c2.font = '28px sans-serif'; c2.fillText(level.taunt, 300, 290);
    c2.save(); c2.scale(2.6, 2.6); G.drawChar(c2, A, level.charId, 'idle', 0, 115, 215, 1); c2.restore();
    c2.fillStyle = '#fff'; c2.fillRect(0, 610, 600, 150);
    c2.fillStyle = '#333'; c2.textAlign = 'left';
    c2.font = 'bold 30px sans-serif'; c2.fillText(`埋了 ${level.traps.length} 个陷阱`, 30, 665);
    c2.font = '22px sans-serif'; c2.fillStyle = '#888'; c2.fillText('好游快爆 ·《小鸡与小马：超级派对》预约中', 30, 710);
    // 二维码占位（真实上线由后端生成）
    c2.fillStyle = '#222'; c2.fillRect(450, 625, 120, 120);
    c2.fillStyle = '#fff'; c2.font = '18px sans-serif'; c2.textAlign = 'center'; c2.fillText('扫码挑战', 510, 692);
    c2.textAlign = 'left';
  }

  function sharePanel(url, what, onShared) {
    dialog('分享到', `<div class="share-grid">
      ${['快爆动态', '微信', 'QQ', '复制链接'].map(n => `<button class="share-op" data-share="${n}">${n}</button>`).join('')}
      </div><p class="muted">原型演示：选择渠道即视为分享成功。</p>`, [{ text: '取消', cls: 'btn-ghost' }], { bottom: true });
    document.querySelectorAll('[data-share]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.share === '复制链接') copyText(url);
      const pts = S.share();
      closeDialog();
      toast(`已分享${what}${pts ? `，+${pts} 坑分` : ''}`);
      if (onShared) { onShared(); return; }   // 分享换复活：成功后直接继续挑战
    }));
  }

  // 内网 http 不是安全上下文，clipboard API 可能不可用，降级 execCommand
  function copyText(text) {
    const done = () => toast('链接已复制');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('请长按链接手动复制'); }
      ta.remove();
    }
  }

  // ───────────────────── 好友落地页 ─────────────────────
  function openChallenge(level) {
    ctx.fromLibrary = false;
    ctx.challenge = level;
    ctx.friendNick = level.uid === S.get().uid ? S.randomFriend() : S.get().nick;
    const st = S.levelStat(level.id);
    // 本机发布的关卡能取到挑衅文案
    const own = S.get().levels.find(l => l.id === level.id);
    level.taunt = (own && own.taunt) || level.taunt || S.TAUNTS[0];
    $('#ch-author').textContent = level.author;
    $('#ch-taunt').textContent = '“' + level.taunt + '”';
    $('#ch-traps').textContent = level.traps.length;
    $('#ch-victims').textContent = st.victims.length;
    $('#env-bar').innerHTML = S.get().inApp
      ? '' : '<p>你正在浏览器中打开：可以直接试玩，领取奖励需打开快爆。</p>';
    // 预览用出题人的地图
    G.setMap(level.map || 0);
    show('challenge');
    drawMapPreview();
    preloadTrapArt(level.traps, () => {
      if ($('#screen-challenge').classList.contains('active')) drawMapPreview();
    });
  }

  // 预加载关卡中机关用到的图片，避免分享预览首帧缺图
  function preloadTrapArt(traps, cb) {
    const seen = {}, srcs = [];
    (traps || []).forEach(t => {
      const d = G.TRAP_DEFS[t.type];
      if (!d) return;
      [d.sprite, d.spriteIdle, d.spriteFire, d.projectileSprite, d.breakSprite].forEach(s => {
        if (s && !seen[s]) { seen[s] = 1; srcs.push(s); }
      });
    });
    G.preloadAll(srcs, cb || (() => {}));
  }

  // 地图库直接开玩：跳过好友分享落地页，用当前角色直接进入关卡
  function startLibraryChallenge(level) {
    closeDialog();
    ctx.fromLibrary = true;
    ctx.challenge = level;
    ctx.friendNick = level.uid === S.get().uid ? S.randomFriend() : S.get().nick;
    level.taunt = level.taunt || S.TAUNTS[0];
    startGame('challenge');
  }

  // 落地页地图预览：等比缩放，居中显示完整关卡
  function drawMapPreview() {
    const cv = $('#ch-map-preview');
    if (!cv) return;
    const c2 = cv.getContext('2d');
    c2.clearRect(0, 0, cv.width, cv.height);
    c2.fillStyle = '#D6F4FE';
    c2.fillRect(0, 0, cv.width, cv.height);
    const scale = Math.max(cv.width / G.LV_W, cv.height / G.LV_H);   // 铺满画布，超出部分裁掉
    const drawW = G.LV_W * scale, drawH = G.LV_H * scale;
    c2.save();
    c2.translate((cv.width - drawW) / 2, (cv.height - drawH) / 2);
    c2.scale(scale, scale);
    G.drawEditor(cv, {
      assets: A,
      traps: ctx.challenge ? ctx.challenge.traps : [],
      ghost: null,
      charId: ctx.challenge ? ctx.challenge.charId : 'chicken',
      time: 0,
      preview: true,
    });
    c2.restore();
  }

  // ───────────────────── 其他弹窗 ─────────────────────
  function doReserve() {
    needLogin(() => needApp(() => {
      const pts = S.reserve();
      renderHome();
      if (ctx.game) $('#play-tip').textContent = '预约成功！';
      dialog('预约成功 🎉', `<p>+${pts} 坑分，另送专属陷阱【炸弹】×1，上线后将通过快爆消息提醒你领取游戏礼包。</p><p class="muted">【炸弹】是一次性券，下次创建关卡时自动填入第 4 格；第 4 格平时也可花 5 爆米花或 3 坑分解锁，每次建关需重新解锁。</p>`, [{ text: '去挖坑', onClick: goHomeToDig }, { text: '好的', cls: 'btn-ghost' }]);
    }));
  }

  function myLevels() {
    const s = S.get();
    if (!s.levels.length) return dialog('我的坑', '<p>还没挖过坑，快去坑一个好友。</p>', [{ text: '开始挖坑', onClick: goHomeToDig }]);
    const rows = s.levels.map(l => {
      const st = S.levelStat(l.id);
      return `<li><div><b>${charName(l.charId)} · ${l.traps.length} 个陷阱</b>
        <span>挑战 ${st.plays} 次 · 坑死 ${st.victims.length} 人 · 通关 ${st.clears} 次</span>
        ${st.victims.length ? `<span class="muted">受害者：${st.victims.map(esc).join('、')}</span>` : ''}</div>
        <button class="btn btn-sm btn-main" data-relink="${l.id}">再分享</button></li>`;
    }).join('');
    dialog('我的坑 · 战报', `<p class="hl">你的坑已坑死 ${S.totalVictims()} 人</p><ul class="lv-list">${rows}</ul>`, [{ text: '再挖一个', onClick: goHomeToDig }]);
    document.querySelectorAll('[data-relink]').forEach(b => b.addEventListener('click', () => {
      const l = s.levels.find(x => x.id === b.dataset.relink);
      posterDialog(l, levelUrl(l));
    }));
  }

  function rules() {
    const rateText = w => {
      const v = w / S.prizeTotal() * 100;
      return (Number.isInteger(v) ? v : v.toFixed(2)) + '%';
    };
    const rateRows = S.PRIZES.map(p => `<tr><td>${p.name}</td><td>${rateText(p.weight)}</td></tr>`).join('');
    dialog('活动规则', `<ol class="rules">
      <li>活动时间：2027/1/1 - 2027/1/15（具体以页面公告为准）。</li>
      <li>挖坑：从道具盒抽 3 个陷阱放入关卡，自测通关后才能发布；每次创建关卡可消耗 5 爆米花或 3 坑分解锁第 4 个陷阱位，随机获得一个与前三个不同的陷阱。预约用户额外获得 1 张专属陷阱【炸弹】券，建新关卡时自动填入第 4 格。</li>
      <li>挑战：每次挑战共 3 条命，第 1 次死亡免费重来；第 2 次死亡可分享给好友、用 10 坑分或 5 爆米花兑换复活；第 3 次死亡若坑分和爆米花都不够，只能退回首页换图。通关后可领取坑分，再选择换图再玩，或自制地图挖坑。</li>
      <li>坑分：预约 +20、发布 +5（每日 3 次）、分享 +2（每日 3 次）、坑死好友 +3（同一好友只计一次，每日 10 人）、通关坑图 +5（每日 5 次）。</li>
      <li>抽奖：每次消耗 10 坑分，奖池与中奖概率见下方表格；实物奖励（手机、胶卷相机、京东卡、游戏手柄、周边玩偶）需填写收货地址，请留意活动公告。</li>
      <li>坑分可在商店兑换头像框、换皮壁纸与一次性陷阱：头像框与换皮壁纸为一次性商品，每个用户限兑 1 次；陷阱券可重复兑换，用于自制地图。兑换后不支持退换。</li>
      <li>严禁使用模拟器、分身、虚拟号码等方式刷分，一经发现取消资格。</li>
      </ol>
      <h4 class="rules-sub">奖励中奖概率</h4>
      <table class="rate-table">
        <thead><tr><th>奖励名称</th><th>中奖概率</th></tr></thead>
        <tbody>${rateRows}</tbody>
      </table>
      <p class="rules-note">概率为理论值，单次抽奖结果随机，不代表实际手气；未中奖不额外扣除抽奖次数。奖品数量有限，发完即止。</p>`, null, { bottom: true });
  }

  function mine() {
    needLogin(() => {
      const s = S.get();
      const inv = s.inventory.length ? s.inventory.map(i => `<li><b>${esc(i.name)}</b><span>${i.from}</span></li>`).join('') : '<li class="muted">暂无奖励</li>';
      const log = s.pointsLog.length ? s.pointsLog.slice(0, 15).map(l => `<li><span>${esc(l.title)}</span><b class="${l.delta > 0 ? 'plus' : 'minus'}">${l.delta > 0 ? '+' : ''}${l.delta}</b></li>`).join('') : '<li class="muted">暂无记录</li>';
      dialog('我的奖励', `<h4>可用坑分：<span class="hl">${s.points}</span> · 爆米花：<span class="hl">${s.popcorn || 0}</span></h4><ul class="inv">${inv}</ul><h4>坑分明细</h4><ul class="log">${log}</ul>`, null, { bottom: true });
    });
  }

  // ───────────────────── 抽奖 / 商店弹窗 ─────────────────────
  // 抽一次：扣分 + 弹结果
  function doDraw() {
    const r = S.draw();
    if (!r.ok) return dialog('坑分不足', `<p>${r.msg}</p><p>去挖坑、分享、通关坑图都能赚坑分。</p>`, [{ text: '去赚坑分', onClick: goHomeToDig }, { text: '知道了', cls: 'btn-ghost' }]);
    renderHome();
    if (r.prize.lose) {
      return dialog('很遗憾', `<div class="prize-big"><img src="${r.prize.img}" alt="未中奖"></div><p class="big">未中奖</p><p class="muted">10 坑分已消耗，再抽一次说不定就中了。</p>`, [
        { text: '再抽一次', onClick: doDraw },
        { text: '知道了', cls: 'btn-ghost' },
      ]);
    }
    dialog('恭喜获得', `<div class="prize-big">${r.prize.img ? `<img src="${r.prize.img}" alt="${r.prize.name}">` : r.prize.icon}</div><p class="big">${r.prize.name}</p><p class="muted">奖励已放入“我的奖励”。</p>`, [{ text: '再抽一次', onClick: doDraw }, { text: '收下了', cls: 'btn-ghost' }]);
  }

  // 抽奖奖池弹窗：奖池网格 + 抽一次
  function lotteryDialog() {
    const s = S.get();
    const pool = S.PRIZES.map(p => {
      const pic = p.img ? `<img src="${p.img}" alt="${p.name}">` : p.icon;
      return `<div class="prize${p.lose ? ' lose' : ''}">${pic}<p>${p.name}</p></div>`;
    }).join('');
    dialog('派对抽奖', `<p class="dlg-sub">可用坑分 <b class="hl">${s.points}</b> · 10 坑分 / 次</p>
      <div class="lottery">${pool}</div>`, [
      { text: '抽一次', onClick: doDraw },
      { text: '关闭', cls: 'btn-ghost' },
    ]);
  }

  // 商店商品卡片：首页与商店弹窗共用；once 商品售出后按钮置灰显示「已兑换」
  // 图右上角的角标：限兑商品写「限兑 1 次」，陷阱券写「一次性」，共用 .tag-once 一套样式
  function shopCard(it) {
    const left = S.stockLeft(it.id);
    // 图片优先级：pic 直接路径 > skin 走 manifest > emoji
    const src = it.pic || (it.skin && A.skins[it.skin]) || null;
    const pic = src ? `<img src="${src}" alt="">` : `<span class="icon">${it.icon}</span>`;
    const label = left > 0 ? `${it.cost} 坑分兑换` : it.once ? '已兑换' : it.restock ? '补仓中' : '已抢完';
    const tag = it.once ? '限兑 1 次' : it.tag;
    return `<div class="shop-item"><div class="pic">${pic}${tag ? `<em class="tag-once">${tag}</em>` : ''}</div><p>${it.name}</p>
      <button class="btn btn-sm ${left > 0 ? 'btn-lime' : 'btn-done'}" data-shop="${it.id}" ${left > 0 ? '' : 'disabled'}>${label}</button></div>`;
  }

  // 坑分商店弹窗：商品网格 + 兑换
  function shopDialog() {
    const s = S.get();
    const items = S.SHOP.map(shopCard).join('');
    dialog('坑分商店', `<p class="dlg-sub">可用坑分 <b class="hl">${s.points}</b> · 消耗坑分兑换好礼</p>
      <div class="shop">${items}</div>`, [{ text: '关闭', cls: 'btn-ghost' }]);
  }

  // ───────────────────── 动作分发 ─────────────────────
  function act(name, el) {
    switch (name) {
      case 'home': closeDialog(); history.replaceState(null, '', location.pathname); show('home'); break;
      case 'downloadApp':
        copyText(location.href);
        dialog('温馨提示', '<p>您已成功复制挑战地图口令，请前往下载好游快爆，打开后即可前往目标页面完成挑战！</p>', [{ text: '下载好游快爆', onClick: () => toast('跳转应用商店下载（模拟）') }, { text: '关闭', cls: 'btn-ghost' }]);
        break;
      case 'rules': rules(); break;
      case 'aboutUs': dialog('关于我们', '<p>好游快爆是主打游戏首发的官方正版游戏下载社区平台。我们与众多游戏平台的不同之处在于我们更注重玩家服务。</p><p>我们是一群游戏爱好者，因此深知玩家的需求和期望，并致力于满足这些需求。我们的目标是成为玩家们信赖和最喜欢的游戏平台，为广大游戏爱好者提供优质的服务。</p>', [{ text: '知道了' }]); break;
      case 'contactUs': dialog('联系我们', '<p>活动相关问题请前往好游快爆 App 内反馈。</p><p class="muted">原型演示：此处为联系方式占位。</p>', [{ text: '知道了' }]); break;
      case 'userAgreement': dialog('用户协议', '<p>本页面为《小鸡与小马：超级派对》活动原型演示，所有数据均为模拟生成，仅用于交互体验展示。</p><p class="muted">正式上线以实际活动规则为准。</p>', [{ text: '知道了' }]); break;
      // 关于好游快爆 App：信纸展开 / 收起
      case 'toggleAbout': {
        const letter = $('#about-letter');
        const btn = document.querySelector('.about-toggle');
        if (!letter || !btn) break;
        const open = letter.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.setAttribute('aria-label', open ? '收起全文' : '展开全文');
        if (!open) {
          // 收起后把卡片带回视口，避免页面停在被截断的位置
          const card = letter.closest('.about-card');
          const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (card) card.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        }
        break;
      }
      case 'aboutFeature': {
        const name = (el && el.dataset.feature) || '好游快爆';
        dialog('好游快爆 · ' + name, `<p>原型演示：此处将跳转到好游快爆「${esc(name)}」频道。</p>`, [{ text: '知道了' }]);
        break;
      }
      case 'aboutApp':
        dialog('了解好游快爆', '<p>好游快爆是主打游戏官服的官方正版游戏下载社区平台，为玩家提供新游抢先玩、热门福利、精品攻略、云游戏和实用工具。</p><p class="muted">原型演示：点击下方按钮模拟前往好游快爆。</p>', [
          { text: '前往好游快爆', onClick: () => toast('跳转好游快爆（模拟）') },
          { text: '关闭', cls: 'btn-ghost' },
        ]);
        break;
      case 'coBuild': dialog('马上参与共建', '<p>好游快爆希望和玩家一起，打造真正属于游戏爱好者自己的 APP。</p><p class="muted">原型演示：此处为共建入口占位。</p>', [{ text: '知道了' }]); break;
      case 'mine': mine(); break;
      case 'reserve': doReserve(); break;
      case 'createLevel': closeDialog(); needLogin(() => { ctx.revengeTo = null; openCharSelect(() => openEditor(true)); }); break;
      case 'playLevelLib': closeDialog(); needLogin(() => {
        const lib = S.getLevelLibrary();
        if (!lib.length) return dialog('地图库为空', '<p>地图库正在建设中，敬请期待！</p>', [{ text: '知道了' }]);
        // 展示地图库列表
        const rows = lib.map((lv, i) => `<li>
          <div><b>${lv.author}${lv.official ? ' 🏅' : ''}</b><span>${lv.taunt}</span></div>
          <button class="btn btn-sm btn-main" data-playlib="${i}">挑战</button></li>`).join('');
        dialog('地图库', `<p>从官方和玩家精选关卡中挑选一个坑图挑战，图库每日会随机刷新~</p><ul class="lv-list">${rows}</ul>`, [{ text: '关闭', cls: 'btn-ghost' }]);
      }); break;
      case 'startDig': 
        closeDialog(); 
        needLogin(() => {
          dialog('开始挖坑', `<p>创建自己的关卡，自测通关后就能分享给好友。</p>`, [
            { text: '自己创建关卡', onClick: () => { ctx.revengeTo = null; openCharSelect(() => openEditor(true)); } },
          ]);
        });
        break;
      case 'myLevels': needLogin(myLevels); break;
      case 'share': needLogin(() => { const l = S.get().levels[0]; l ? posterDialog(l, levelUrl(l)) : toast('先发布一个坑再分享'); }); break;
      case 'followWechat': externalTask('wechat', '添加爆爆微信，关注游戏动态抢先知', '添加爆爆微信，关注游戏动态抢先知，即可领取今日坑分。', '已添加，领取坑分'); break;
      case 'browseForum': externalTask('forum', '小鸡与小马论坛', '前往好游快爆《小鸡与小马：超级派对》论坛，浏览最新攻略和玩家讨论。', '已浏览，领取坑分'); break;
      case 'popcornShop': externalTask('popcornShop', '爆米花商店', '前往爆米花商店查看更多福利，兑换游戏周边和礼包。', '已前往，领取坑分'); break;
      case 'mapTool': externalTask('mapTool', '小鸡与小马地图工具', '打开小鸡与小马地图工具，查看关卡地图和陷阱分布。', '已使用，领取坑分'); break;
      case 'friendTool': externalTask('friendTool', '小鸡与小马交友工具', '使用小鸡与小马交友工具，找到一起互相挖坑的坑友。', '已使用，领取坑分'); break;
      case 'team': case 'teamCreate': needLogin(() => { S.createTeam(); renderTeam(); toast('派对房已创建，邀请好友加入'); }); break;
      case 'teamInvite': {
        const t = S.get().team;
        dialog('邀请好友组队', `<p>队伍码：<b class="hl">${t.id}</b></p><p class="muted">邀请快爆新用户加入，满 3 人即可参与锦鲤抽奖。</p>`, [
          { text: '模拟好友加入', onClick: () => { const pts = S.friendJoin(); renderTeam(); toast(pts ? `队伍满员！+${pts} 坑分` : '好友已加入'); } },
          { text: '复制队伍码', cls: 'btn-ghost', keep: true, onClick: () => copyText(t.id) },
        ]);
        break;
      }
      case 'teamLeave': dialog('退出队伍', '<p>确定退出派对房吗？</p>', [{ text: '确定退出', onClick: () => { S.leaveTeam(); renderTeam(); } }, { text: '再想想', cls: 'btn-ghost' }]); break;
      case 'draw': needLogin(() => needApp(() => { doDraw(); })); break;
      case 'openLottery': needLogin(() => needApp(() => { lotteryDialog(); })); break;
      case 'openShop': needLogin(() => needApp(() => { shopDialog(); })); break;
      case 'lockedSlot': unlockSlotDialog(); break;
      case 'quitPlay': {
        if (ctx.mode === 'test') { stopGame(); openEditor(false); }
        else if (ctx.game && ctx.game.deaths > 0) giveUp();
        else if (ctx.fromLibrary) { goHomeToDig(); }
        else { stopGame(); openChallenge(ctx.challenge); }
        break;
      }
      case 'giveUp': giveUp(); break;
      case 'closeDialog': closeDialog(); break;
      case 'demoLogin': {
        const s = S.get(); s.loggedIn = !s.loggedIn; S.save(); updateDemoBar(); toast(s.loggedIn ? '已模拟登录' : '已模拟退出登录'); break;
      }
      case 'demoEnv': { S.setInApp(!S.get().inApp); updateDemoBar(); toast(S.get().inApp ? '模拟：快爆 APP 内打开' : '模拟：站外浏览器打开'); break; }
      case 'demoReset': dialog('重置演示数据', '<p>清空本机所有原型数据（坑分、关卡、预约状态）。</p>', [{ text: '确认重置', onClick: () => { S.reset(); updateDemoBar(); location.href = location.pathname; } }, { text: '取消', cls: 'btn-ghost' }]); break;
    }
  }

  function updateDemoBar() {
    const s = S.get();
    $('#demo-login').textContent = s.loggedIn ? '已登录' : '未登录';
    $('#demo-env').textContent = s.inApp ? '快爆内' : '站外';
  }

  // ───────────────────── 事件绑定 ─────────────────────
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-action]');
    if (a) { if (a.tagName === 'A') e.preventDefault(); act(a.dataset.action, a); return; }
    const task = e.target.closest('[data-task]');
    if (task) { const t = S.TASKS.find(x => x.id === task.dataset.task); act(t.go); return; }
    const shop = e.target.closest('[data-shop]');
    if (shop) {
      needLogin(() => needApp(() => {
        const r = S.exchange(shop.dataset.shop);
        if (r.ok) {
          renderHome();
          toast(r.msg);
          // 商店弹窗开着时，原地刷新坑分和库存
          if (!$('#mask').hidden && $('#dlg-title').textContent === '坑分商店') shopDialog();
        } else dialog('兑换失败', `<p>${r.msg}</p>`);
      }));
      return;
    }
    const ch = e.target.closest('[data-char]');
    if (ch) {
      ctx.charId = ch.dataset.char;
      document.querySelectorAll('.char-btn').forEach(b => { const on = b === ch; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      $('#char-name').textContent = charName(ctx.charId);
      return;
    }
    const tool = e.target.closest('[data-tool]');
    if (tool) { ctx.selected = +tool.dataset.tool; renderToolbox(); }
    const playlib = e.target.closest('[data-playlib]');
    if (playlib) {
      const lib = S.getLevelLibrary();
      const level = lib[+playlib.dataset.playlib];
      if (level) startLibraryChallenge(level);
    }
  });

  $('#mask').addEventListener('click', e => { if (e.target.id === 'mask') closeDialog(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#mask').hidden) closeDialog(); });

  $('#btn-char-ok').addEventListener('click', () => { const f = ctx.afterChar; ctx.afterChar = null; f ? f() : show('home'); });

  const ecv = $('#editor-canvas');
  ecv.addEventListener('click', onEditorClick);
  ecv.addEventListener('pointermove', onEditorMove);
  ecv.addEventListener('pointerleave', () => { ghost = null; });

  $('#btn-reroll').addEventListener('click', () => {
    if (!S.canReroll() || ctx.traps.length) return;
    S.useReroll();
    // 已解锁的第 4 格保留，重抽的前 3 个避开它的类型
    const bonusType = ctx.slot4Unlocked && ctx.toolbox[3] ? ctx.toolbox[3].type : null;
    ctx.toolbox = S.rollToolbox(bonusType).map(type => ({ type, used: false }));
    if (bonusType) ctx.toolbox.push({ type: bonusType, used: false });
    ctx.selected = 0;
    renderToolbox();
    toast('道具盒已重抽');
  });
  $('#btn-map').addEventListener('click', () => {
    // 换地图后旧位置可能落在新平台或起终点上，已放的陷阱全部退回道具栏
    const hadTraps = ctx.traps.length > 0;
    ctx.traps = [];
    ctx.toolbox.forEach(it => { it.used = false; });
    ctx.selected = 0;
    G.setMap(G.randomSeed());
    ghost = null;
    renderToolbox();
    toast(hadTraps ? '已换新地图，陷阱已退回道具栏' : '已换一张新地图');
  });
  $('#btn-flip').addEventListener('click', () => {
    ctx.flipDir *= -1;
    ctx.traps.forEach(t => { if (['arrow', 'cannon', 'flame', 'oneway'].includes(t.type)) t.dir = ctx.flipDir; });
    toast(ctx.flipDir > 0 ? '机关朝右' : '机关朝左');
  });
  $('#btn-test').addEventListener('click', () => {
    if (!ctx.traps.length) return toast('至少放一个陷阱，不然就不叫坑了');
    startGame('test');
  });

  $('#btn-accept').addEventListener('click', () => {
    // 站外可直接试玩，不强制登录（降低首次体验门槛）
    const go = () => openCharSelect(() => startGame('challenge'));
    S.get().inApp ? needLogin(go) : go();
  });

  // 触屏方向键：按住移动
  function bindHold(id, key) {
    const el = $(id);
    const set = v => e => { e.preventDefault(); if (ctx.game) ctx.game.input[key] = v; };
    el.addEventListener('pointerdown', set(true));
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => el.addEventListener(ev, set(false)));
  }
  bindHold('#pad-left', 'left');
  bindHold('#pad-right', 'right');
  $('#pad-jump').addEventListener('pointerdown', e => { e.preventDefault(); if (ctx.game) ctx.game.jump(); });

  const keyMap = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  window.addEventListener('keydown', e => {
    if (!ctx.game) return;
    if (keyMap[e.code]) { ctx.game.input[keyMap[e.code]] = true; e.preventDefault(); }
    if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) { ctx.game.jump(); e.preventDefault(); }
  });
  window.addEventListener('keyup', e => { if (ctx.game && keyMap[e.code]) ctx.game.input[keyMap[e.code]] = false; });

  // ───────────────────── 启动 ─────────────────────
  updateDemoBar();
  updateHomeKv();
  let kvRaf = 0;
  window.addEventListener('scroll', () => {
    if (kvRaf) return;
    kvRaf = requestAnimationFrame(() => { kvRaf = 0; updateHomeKv(); });
  }, { passive: true });
  const lv = new URLSearchParams(location.search).get('lv');
  const level = lv && G.decodeLevel(lv);
  if (level) openChallenge(level);
  else { if (lv) toast('链接已失效，来活动页挖个新坑吧'); show('home'); }
})();
