// game.js — 《小鸡与小马：超级派对》H5 原型关卡引擎（Canvas 2D，无依赖）
// 坐标：关卡逻辑尺寸 750×1000，左上角为原点，y 向下。
(function (global) {
  'use strict';

  const LV_W = 750, LV_H = 1000;
  const GRID = 50;                 // 搭坑网格
  const GROUND_Y = 920;            // 地面顶边
  const GRAVITY = 1900;            // px/s²
  const JUMP_V = -720;             // 起跳速度，最大跳高 ≈ 136px
  const MOVE_SPD = 270;
  const MAX_FALL = 1000;
  const CHAR_DRAW_H = 76;          // 游戏内角色绘制高度
  const DEATH_TIME = 0.9;          // 死亡动画时长（秒）

  // 陷阱定义：kind 决定交互方式
  const TRAP_DEFS = {
    saw:    { label: '锯片', icon: '🪚', kind: 'kill',   r: 22,
              sprite: 'assets/props/saw.png', frames: 1, fps: 1, spin: true,
              drawW: 41, drawH: 44, iconImg: 'assets/props/icons/saw.png' },
    arrow:  { label: '弩箭', icon: '🏹', kind: 'shooter', period: 1.6, speed: 420,
              sprite: 'assets/props/arrow_shooter.png', frames: 8, fps: 10, faceDir: 1,
              drawW: 60, drawH: 60, iconImg: 'assets/props/icons/arrow_shooter.png',
              projectileSprite: 'assets/props/arrow.png',
              breakSprite: 'assets/props/arrow_break.png', breakFrames: 7, breakFps: 12,
              breakW: 34, breakH: 20 },
    spring: { label: '弹簧', icon: '🌀', kind: 'spring', w: 44, h: 18, power: 1.35,
              sprite: 'assets/props/spring.png', frames: 1, fps: 1, bottom: true,
              drawW: 69, drawH: 34, iconImg: 'assets/props/icons/spring.png' },
    board:  { label: '木板', icon: '🪵', kind: 'solid',  w: 100, h: 16,
              sprite: 'assets/props/board.png', frames: 1, fps: 1, drawW: 109, drawH: 26,
              iconImg: 'assets/props/icons/board.png' },
    honey:  { label: '蜂蜜', icon: '🍯', kind: 'slow',   w: 60, h: 14, factor: 0.45,
              sprite: 'assets/props/honey.png', frames: 1, fps: 1, drawW: 44, drawH: 30,
              iconImg: 'assets/props/icons/honey.png' },
    bomb:   { label: '炸弹', icon: '💣', kind: 'bomb',   r: 18, radius: 80, fuse: 0.45,
              sprite: 'assets/props/bomb.png', frames: 1, fps: 1, drawW: 20, drawH: 36,
              iconImg: 'assets/props/icons/bomb.png' },
    cannon: { label: '加农炮', icon: '💥', kind: 'cannon', w: 95, h: 80, bottom: true,
              sprite: 'assets/props/cannon.png', frames: 10, fps: 12, faceDir: 1,
              period: 1.8, speed: 320, iconImg: 'assets/props/icons/cannon.png' },
    flame:  { label: '喷火器', icon: '🔥', kind: 'flame', w: 104, h: 110, bottom: true,
              spriteIdle: 'assets/props/flame_idle.png', idleFrames: 5,
              spriteFire: 'assets/props/flame_fire.png', fireFrames: 5, faceDir: -1,
              fps: 10, on: 1.3, off: 1.0, iconImg: 'assets/props/icons/flame_fire.png' },
    oneway: { label: '单向门', icon: '🚪', kind: 'oneway', w: 59, h: 110, bottom: true,
              sprite: 'assets/props/oneway.png', frames: 7, fps: 8, hitW: 22, faceDir: -1,
              iconImg: 'assets/props/icons/oneway.png' },
    beehive:{ label: '蜂巢', icon: '🐝', kind: 'beehive', w: 51, h: 56, bottom: true,
              sprite: 'assets/props/beehive.png', frames: 1, fps: 1,
              beeSprite: 'assets/props/bee.png', beeFrames: 7, beeFps: 12, beeSize: 20,
              period: 2.2, speed: 120, iconImg: 'assets/props/icons/beehive.png' },
  };
  const TRAP_TYPES = Object.keys(TRAP_DEFS);

  // 经典关卡（地图 0）：台阶最大落差 90px，跳高 136px，保证空关卡可通关
  const CLASSIC_LEVEL = {
    bg: 'sky',
    platforms: [
      { x: 0,   y: GROUND_Y, w: LV_W, h: LV_H - GROUND_Y },
      { x: 190, y: 830, w: 140, h: 18 },
      { x: 390, y: 740, w: 140, h: 18 },
      { x: 580, y: 650, w: 140, h: 18 },
      { x: 350, y: 560, w: 160, h: 18 },
      { x: 150, y: 470, w: 150, h: 18 },
      { x: 350, y: 380, w: 140, h: 18 },
      { x: 560, y: 290, w: 170, h: 18 },
    ],
    start: { x: 60, y: GROUND_Y },
    flag: { x: 680, y: 290 },
  };
  // 当前地图：编辑器、闯关、放置校验都读它；setMap 原地替换内容
  const BASE_LEVEL = { map: 0, bg: '', platforms: [], start: null, flag: null };
  const BG_KEYS = ['sky', 'farm', 'sunset', 'night'];
  const MAX_SEED = 999999;

  // 可复现随机数（同一个种子在任何设备上生成同一张地图）
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 按种子生成一张保证可通关的地图：
  // 逐级向上，每级升高 96~104px（低于跳高 136px），相邻平台水平间隔 30~80px（小于最大跳远），
  // 相邻平台水平不重叠；隔一级的平台相距 ≥192px，就算在头顶也不会顶头挡住起跳。
  function generateLevel(seed) {
    const rnd = mulberry32(seed);
    const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const fromRight = rnd() < 0.5;
    const start = { x: fromRight ? LV_W - 60 : 60, y: GROUND_Y };
    const platforms = [{ x: 0, y: GROUND_Y, w: LV_W, h: LV_H - GROUND_Y }];

    let dir = fromRight ? -1 : 1;
    let w = rint(130, 160);
    let x = fromRight ? LV_W - rint(150, 260) - w : rint(150, 260);
    let y = GROUND_Y - rint(96, 104);
    platforms.push({ x, y, w, h: 18 });

    while (y > 330) {
      const nw = rint(120, 170);
      const gap = rint(30, 80);
      if (rnd() < 0.25) dir = -dir;               // 偶尔折返，路线更多变
      let nx = dir > 0 ? x + w + gap : x - gap - nw;
      if (nx < 10 || nx + nw > LV_W - 10) {       // 碰到边缘就折返
        dir = -dir;
        nx = dir > 0 ? x + w + gap : x - gap - nw;
      }
      nx = Math.max(10, Math.min(LV_W - 10 - nw, nx));
      x = nx; w = nw; y -= rint(96, 104);
      platforms.push({ x, y, w, h: 18 });
    }
    const last = platforms[platforms.length - 1];
    const flag = { x: Math.min(LV_W - 50, Math.round(last.x + last.w / 2)), y: last.y };
    return { bg: BG_KEYS[rint(0, BG_KEYS.length - 1)], platforms, start, flag };
  }

  const normSeed = s => (Number.isInteger(s) && s > 0 && s <= MAX_SEED ? s : 0);
  // 切换当前地图；0 为经典地图
  function setMap(seed) {
    const m = normSeed(seed);
    const lv = m ? generateLevel(m) : CLASSIC_LEVEL;
    BASE_LEVEL.map = m;
    BASE_LEVEL.bg = lv.bg;
    BASE_LEVEL.platforms = lv.platforms.map(p => ({ ...p }));
    BASE_LEVEL.start = { ...lv.start };
    BASE_LEVEL.flag = { ...lv.flag };
    return m;
  }
  const randomSeed = () => 1 + Math.floor(Math.random() * MAX_SEED);
  setMap(0);

  // ─── 工具函数 ──────────────────────────────────────────
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  function circleHitsRect(cx, cy, r, rc) {
    const nx = Math.max(rc.x, Math.min(cx, rc.x + rc.w));
    const ny = Math.max(rc.y, Math.min(cy, rc.y + rc.h));
    return (cx - nx) ** 2 + (cy - ny) ** 2 < r * r;
  }
  function trapRect(t) {
    const d = TRAP_DEFS[t.type];
    if (d.w) return { x: t.x - d.w / 2, y: t.y - d.h / 2, w: d.w, h: d.h };
    const r = d.r || 20;
    return { x: t.x - r, y: t.y - r, w: r * 2, h: r * 2 };
  }
  function oneWayRect(t) {
    const d = TRAP_DEFS[t.type];
    const w = d.hitW || 20;
    return { x: t.x - w / 2, y: t.y - d.h, w, h: d.h };
  }
  function flameRect(t) {
    const d = TRAP_DEFS[t.type];
    const dir = t.dir || 1;
    return { x: dir > 0 ? t.x - 8 : t.x - d.w + 8, y: t.y - d.h + 2, w: d.w, h: d.h - 2 };
  }

  // 陷阱是否可以放在 (x,y)：不能挡住起点和终点
  function canPlace(x, y) {
    const keep = [
      { x: BASE_LEVEL.start.x - 50, y: BASE_LEVEL.start.y - 110, w: 100, h: 110 },
      { x: BASE_LEVEL.flag.x - 50, y: BASE_LEVEL.flag.y - 110, w: 100, h: 110 },
    ];
    const probe = { x: x - 20, y: y - 20, w: 40, h: 40 };
    return x > 0 && x < LV_W && y > 0 && y < GROUND_Y + 10 && !keep.some(k => overlap(k, probe));
  }
  const snap = v => Math.round(v / GRID) * GRID;

  // ─── 关卡编码（放进分享链接） ───────────────────────────
  // 结构：{ a: 作者昵称, u: 作者uid, c: 出题角色, id: 关卡id, m: 地图种子, t: [[类型序号, x, y, 方向]] }
  function encodeLevel(level) {
    const data = {
      a: level.author, u: level.uid, c: level.charId, id: level.id, m: normSeed(level.map),
      t: level.traps.map(t => [TRAP_TYPES.indexOf(t.type), t.x, t.y, t.dir || 1]),
    };
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeLevel(str) {
    try {
      let b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const d = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if (!Array.isArray(d.t) || d.t.length > 8) return null;
      // 先切到出题人的地图，陷阱位置校验依赖地图的起点和终点
      const map = setMap(d.m);
      const traps = d.t
        .filter(x => Array.isArray(x) && TRAP_TYPES[x[0]] && Number.isFinite(x[1]) && Number.isFinite(x[2]))
        .map(x => ({ type: TRAP_TYPES[x[0]], x: x[1], y: x[2], dir: x[3] === -1 ? -1 : 1 }))
        .filter(t => canPlace(t.x, t.y));
      return {
        author: String(d.a || '神秘坑友').slice(0, 12),
        uid: String(d.u || ''), charId: String(d.c || 'chicken'), id: String(d.id || ''), map, traps,
      };
    } catch (e) {
      return null;
    }
  }

  // ─── 精灵图 ────────────────────────────────────────────
  const imgCache = {};
  // 预加载回调表：src -> [callbacks]
  const imgWaiters = {};
  function img(src) {
    if (!src) return null;
    if (!imgCache[src]) {
      const i = new Image();
      imgCache[src] = i;
      i.onload = () => { if (imgWaiters[src]) { imgWaiters[src].forEach(fn => fn(i)); delete imgWaiters[src]; } };
      i.src = src;
    }
    const i = imgCache[src];
    return i.complete && i.naturalWidth ? i : null;
  }
  // 预加载一批图片，全部就绪后执行 cb
  function preloadAll(srcs, cb) {
    let left = srcs.length;
    if (!left) { cb(); return; }
    const done = () => { if (--left === 0) cb(); };
    srcs.forEach(src => {
      if (!src) { done(); return; }
      if (!imgCache[src]) { const i = new Image(); imgCache[src] = i; i.onload = done; i.onerror = done; i.src = src; }
      else if (imgCache[src].complete && imgCache[src].naturalWidth) { done(); }
      else { imgWaiters[src] = imgWaiters[src] || []; imgWaiters[src].push(done); }
    });
  }
  function charInfo(assets, charId) {
    const c = assets && assets.chars && assets.chars[charId];
    if (!c) return { scale: 1, drawW: 50, drawH: CHAR_DRAW_H, bw: 34, bh: 64, c: null };
    const s = CHAR_DRAW_H / c.h;
    return { scale: s, drawW: c.w * s, drawH: CHAR_DRAW_H, bw: Math.max(26, c.bodyW * s * 0.65), bh: Math.max(40, c.bodyH * s * 0.88), c };
  }
  // 画一帧角色：(x, y) 为脚底中心
  function drawChar(ctx, assets, charId, anim, frame, x, y, facing, alpha) {
    const info = charInfo(assets, charId);
    const a = info.c && (info.c.anims[anim] || info.c.anims.idle);
    const im = a && img(a.src);
    ctx.save();
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    if (facing < 0) ctx.scale(-1, 1);
    if (im) {
      const f = frame % a.frames;
      ctx.drawImage(im, f * info.c.w, 0, info.c.w, info.c.h, -info.drawW / 2, -info.drawH, info.drawW, info.drawH);
    } else {
      ctx.fillStyle = '#fff';
      ctx.fillRect(-info.bw / 2, -info.bh, info.bw, info.bh);
    }
    ctx.restore();
  }

  // ─── 场景绘制（游戏和编辑器共用） ───────────────────────
  function drawBackground(ctx, assets, key) {
    const im = img(assets && assets.bgs && assets.bgs[key]);
    if (im) {
      // cover 填充竖屏
      const s = Math.max(LV_W / im.width, LV_H / im.height);
      const w = im.width * s, h = im.height * s;
      ctx.drawImage(im, (LV_W - w) / 2, (LV_H - h) / 2, w, h);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, LV_H);
      g.addColorStop(0, '#7EDDFC'); g.addColorStop(1, '#EAF7FD');
      ctx.fillStyle = g; ctx.fillRect(0, 0, LV_W, LV_H);
    }
  }
  function drawPlatforms(ctx, platforms) {
    for (const p of platforms) {
      if (p.y >= GROUND_Y) {
        ctx.fillStyle = '#7A5230'; ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = '#8BC34A'; ctx.fillRect(p.x, p.y, p.w, 10);
        continue;
      }
      // 钢架平台，呼应原作脚手架
      ctx.fillStyle = '#7E8C96'; ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.strokeStyle = '#56636B'; ctx.lineWidth = 2;
      for (let x = p.x; x < p.x + p.w; x += 20) {
        ctx.beginPath(); ctx.moveTo(x, p.y); ctx.lineTo(x + 20, p.y + p.h); ctx.stroke();
      }
      ctx.strokeRect(p.x, p.y, p.w, p.h);
    }
  }
  function drawFlag(ctx, flag, t) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(flag.x, flag.y); ctx.lineTo(flag.x, flag.y - 80); ctx.stroke();
    const wave = Math.sin((t || 0) * 6) * 4;
    ctx.fillStyle = '#FF5A3C';
    ctx.beginPath(); ctx.moveTo(flag.x, flag.y - 80); ctx.lineTo(flag.x + 40, flag.y - 70 + wave); ctx.lineTo(flag.x, flag.y - 56); ctx.fill();
  }
  function drawStart(ctx, start) {
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath(); ctx.ellipse(start.x, start.y + 2, 30, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#333'; ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('起点', start.x, start.y + 40 > LV_H ? start.y - 90 : start.y + 34);
    ctx.textAlign = 'left';
  }
  function drawTrap(ctx, t, time, state) {
    const d = TRAP_DEFS[t.type];
    ctx.save();
    ctx.translate(t.x, t.y);
    if (d.sprite || d.spriteIdle) {
      const face = d.faceDir || 1;
      if (d.faceDir && (t.dir || 1) !== face) ctx.scale(-1, 1);
      if (d.spin) ctx.rotate((time || 0) * (d.spinSpeed || 8));
      let src = d.sprite, frames = d.frames || 1, frame = 0;
      if (d.spriteIdle) {
        const cycle = d.on + d.off;
        const phase = state && state.phase != null ? state.phase % cycle : 0;
        const active = !!(state && phase < d.on);
        src = active ? d.spriteFire : d.spriteIdle;
        frames = active ? d.fireFrames : d.idleFrames;
        frame = active ? Math.floor((time || 0) * (d.fps || 10)) % frames : frames - 1;
      } else {
        frame = Math.floor((time || 0) * (d.fps || 10)) % frames;
      }
      const im = img(src);
      if (im) {
        const fw = im.width / frames;
        const dw = d.drawW || d.w, dh = d.drawH || d.h;
        const dy = d.bottom ? -dh : -dh / 2;
        ctx.drawImage(im, frame * fw, 0, fw, im.height, -dw / 2, dy, dw, dh);
        if (d.kind === 'bomb' && state && state.fuse != null && Math.floor((time || 0) * 12) % 2) {
          ctx.globalAlpha = .28; ctx.fillStyle = '#E53935';
          ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
      return;
    }
    switch (t.type) {
      case 'saw': {
        ctx.rotate((time || 0) * 8);
        ctx.fillStyle = '#B0BEC5';
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const r = i % 2 ? d.r - 6 : d.r + 4, a = (i / 16) * Math.PI * 2;
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#546E7A'; ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'arrow': {
        ctx.scale(t.dir || 1, 1);
        ctx.fillStyle = '#6D4C41'; ctx.fillRect(-18, -12, 30, 24);
        ctx.strokeStyle = '#9E9E9E'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(10, 0, 18, -Math.PI / 2, Math.PI / 2); ctx.stroke();
        ctx.fillStyle = '#FF7043'; ctx.fillRect(4, -3, 22, 6);
        break;
      }
      case 'spring': {
        ctx.strokeStyle = '#9E9E9E'; ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i <= 6; i++) ctx.lineTo(i % 2 ? 10 : -10, d.h / 2 - i * 3);
        ctx.stroke();
        ctx.fillStyle = '#C8A26B'; ctx.fillRect(-d.w / 2, -d.h / 2 - 4, d.w, 7);
        break;
      }
      case 'board':
        ctx.fillStyle = '#C8A26B'; ctx.fillRect(-d.w / 2, -d.h / 2, d.w, d.h);
        ctx.strokeStyle = '#8D6E46'; ctx.lineWidth = 2; ctx.strokeRect(-d.w / 2, -d.h / 2, d.w, d.h);
        break;
      case 'honey':
        ctx.fillStyle = '#F9B820';
        ctx.beginPath(); ctx.ellipse(0, 0, d.w / 2, d.h / 2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#FFD54F'; ctx.beginPath(); ctx.ellipse(-8, -2, 10, 3, 0, 0, Math.PI * 2); ctx.fill();
        break;
      case 'bomb': {
        const lit = state && state.fuse != null;
        ctx.fillStyle = lit && Math.floor((time || 0) * 12) % 2 ? '#E53935' : '#263238';
        ctx.beginPath(); ctx.arc(0, 0, d.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#8D6E63'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(8, -14); ctx.quadraticCurveTo(16, -26, 22, -22); ctx.stroke();
        break;
      }
    }
    ctx.restore();
  }

  // ─── 编辑器渲染 ────────────────────────────────────────
  function drawEditor(canvas, opts) {
    const ctx = canvas.getContext('2d');
    const { assets, traps, ghost, charId, time, preview } = opts;
    drawBackground(ctx, assets, BASE_LEVEL.bg);
    drawPlatforms(ctx, BASE_LEVEL.platforms);
    if (!preview) {
      ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1;
      for (let x = GRID; x < LV_W; x += GRID) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, GROUND_Y); ctx.stroke(); }
      for (let y = GRID; y < GROUND_Y; y += GRID) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(LV_W, y); ctx.stroke(); }
    }
    if (!preview) drawStart(ctx, BASE_LEVEL.start);
    else drawChar(ctx, assets, charId, 'idle', 0, BASE_LEVEL.start.x, BASE_LEVEL.start.y, 1);
    drawFlag(ctx, BASE_LEVEL.flag, time);
    for (const t of traps) drawTrap(ctx, t, time);
    if (ghost) {
      ctx.globalAlpha = 0.55;
      drawTrap(ctx, ghost, time);
      ctx.globalAlpha = 1;
      if (!canPlace(ghost.x, ghost.y)) {
        ctx.strokeStyle = '#F44336'; ctx.lineWidth = 3;
        ctx.strokeRect(ghost.x - 25, ghost.y - 25, 50, 50);
      }
    }
    if (!preview) drawChar(ctx, assets, charId, 'idle', Math.floor((time || 0) * 8), BASE_LEVEL.start.x, BASE_LEVEL.start.y, 1);
  }

  // ─── 游戏 ──────────────────────────────────────────────
  class Game {
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {{assets, charId, traps, onDeath?:(n)=>void, onWin:(r)=>void}} opts
     */
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.ctx = canvas && canvas.getContext('2d');
      this.assets = opts.assets;
      this.charId = opts.charId;
      this.srcTraps = opts.traps.map(t => ({ ...t }));
      this.onDeath = opts.onDeath;
      this.onWin = opts.onWin;
      this.onDeadEnd = opts.onDeadEnd;   // 死亡动画结束后由外层决定：免费重来 / 复活选项 / 结束
      this.input = { left: false, right: false };
      this.deaths = 0;
      this.time = 0;
      this.running = false;
      this.platforms = BASE_LEVEL.platforms.concat(
        this.srcTraps.filter(t => t.type === 'board').map(trapRect)
      );
      this.info = charInfo(this.assets, this.charId);
      this.reset();
    }

    reset() {
      this.p = {
        x: BASE_LEVEL.start.x, y: BASE_LEVEL.start.y, vx: 0, vy: 0,
        onGround: true, facing: 1, anim: 'idle', frame: 0, ft: 0,
      };
      this.state = 'play';
      this.deadTimer = 0;
      this.arrows = [];
      this.bees = [];
      this.arrowFx = [];
      this.trapState = this.srcTraps.map(t => {
        const d = TRAP_DEFS[t.type];
        return { cd: d.period ? 0.4 : 0, fuse: null, gone: false, phase: d.kind === 'flame' ? Math.random() * (d.on + d.off) : 0 };
      });
      this.blast = null;
    }

    body() {
      const { bw, bh } = this.info;
      return { x: this.p.x - bw / 2, y: this.p.y - bh, w: bw, h: bh };
    }

    jump() {
      if (this.state === 'play' && this.p.onGround) {
        this.p.vy = JUMP_V * (this.p.slow ? 0.75 : 1);
        this.p.onGround = false;
      }
    }

    kill() {
      if (this.state !== 'play') return;
      this.state = 'dead';
      this.deadTimer = DEATH_TIME;
      this.deaths += 1;
      this.p.anim = 'die'; this.p.frame = 0; this.p.vx = 0;
      this.p.vy = -380; // 死亡弹飞，原作感觉
      if (this.onDeath) this.onDeath(this.deaths);
    }

    // 固定步长物理
    step(dt) {
      this.time += dt;
      const p = this.p;

      if (this.state === 'dead') {
        p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL);
        p.y += p.vy * dt;
        this.deadTimer -= dt;
        this.animate(dt);
        if (this.deadTimer <= 0) {
          // 有 onDeadEnd 时交给外层决定（免费重来 / 复活选项 / 结束），否则直接重生
          if (this.onDeadEnd) { this.state = 'hold'; this.onDeadEnd(this.deaths); }
          else this.reset();
        }
        return;
      }
      if (this.state !== 'play') { this.animate(dt); return; }

      // 水平
      const dir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      const spd = MOVE_SPD * (p.slow ? TRAP_DEFS.honey.factor : 1);
      p.vx = dir * spd;
      if (dir) p.facing = dir;
      const prevX = p.x;
      p.x += p.vx * dt;
      const half = this.info.bw / 2;
      p.x = Math.max(half, Math.min(LV_W - half, p.x));
      let b = this.body();
      for (const pl of this.platforms) {
        if (!overlap(b, pl)) continue;
        if (p.y - pl.y < 6) continue; // 脚刚好踩在上面，交给竖直处理
        p.x = p.vx > 0 ? pl.x - half : pl.x + pl.w + half;
        b = this.body();
      }
      // 单向门：只允许沿 dir 方向穿过
      for (const t of this.srcTraps) {
        if (TRAP_DEFS[t.type].kind !== 'oneway') continue;
        const r = oneWayRect(t);
        if (!overlap(b, r)) continue;
        const allow = t.dir || 1;
        if (p.vx * allow > 0) continue;
        if (p.vx > 0) p.x = r.x - half;
        else if (p.vx < 0) p.x = r.x + r.w + half;
        else p.x = prevX <= r.x ? r.x - half : r.x + r.w + half;
        b = this.body();
      }

      // 竖直
      const prevY = p.y;
      p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL);
      p.y += p.vy * dt;
      p.onGround = false;
      b = this.body();
      for (const pl of this.platforms) {
        if (!overlap(b, pl)) continue;
        if (p.vy >= 0 && prevY <= pl.y + 1) {
          p.y = pl.y; p.vy = 0; p.onGround = true;
        } else if (p.vy < 0 && prevY - this.info.bh >= pl.y + pl.h - 1) {
          p.y = pl.y + pl.h + this.info.bh; p.vy = 0;
        }
        b = this.body();
      }
      if (p.y > LV_H + 120) return this.kill();

      // 陷阱
      p.slow = false;
      b = this.body();
      this.srcTraps.forEach((t, i) => {
        const d = TRAP_DEFS[t.type], st = this.trapState[i];
        if (st.gone) return;
        switch (d.kind) {
          case 'kill':
            if (circleHitsRect(t.x, t.y, d.r - 2, b)) this.kill();
            break;
          case 'spring':
            if (p.vy >= 0 && overlap(b, trapRect(t))) { p.vy = JUMP_V * d.power; p.onGround = false; }
            break;
          case 'slow':
            if (overlap(b, trapRect(t))) p.slow = true;
            break;
          case 'shooter':
            st.cd -= dt;
            if (st.cd <= 0) {
              st.cd = d.period;
              this.arrows.push({ x: t.x + 26 * (t.dir || 1), y: t.y, vx: d.speed * (t.dir || 1) });
            }
            if (overlap(b, trapRect(t))) this.kill();
            break;
          case 'bomb':
            if (st.fuse == null && Math.hypot(t.x - p.x, t.y - (p.y - this.info.bh / 2)) < d.radius) st.fuse = d.fuse;
            if (st.fuse != null) {
              st.fuse -= dt;
              if (st.fuse <= 0) {
                st.gone = true;
                this.blast = { x: t.x, y: t.y, t: 0.35 };
                if (circleHitsRect(t.x, t.y, d.radius, b)) this.kill();
              }
            }
            break;
          case 'cannon':
            st.cd -= dt;
            if (st.cd <= 0) {
              st.cd = d.period;
              const cd = t.dir || 1;
              this.arrows.push({ x: t.x + cd * 38, y: t.y - 30, vx: cd * d.speed, kind: 'ball' });
            }
            break;
          case 'flame':
            st.phase = (st.phase + dt) % (d.on + d.off);
            if (st.phase < d.on && overlap(b, flameRect(t))) this.kill();
            break;
          case 'beehive':
            st.cd -= dt;
            if (st.cd <= 0) {
              st.cd = d.period;
              const bd = p.x >= t.x ? 1 : -1;
              this.bees.push({
                x: t.x, y: t.y - d.h * 0.45, baseY: t.y - d.h * 0.45,
                vx: bd * d.speed, phase: Math.random() * Math.PI * 2, ft: 0, frame: 0,
              });
            }
            break;
        }
      });

      // 蜜蜂
      for (const bee of this.bees) {
        const bd = TRAP_DEFS.beehive;
        bee.x += bee.vx * dt;
        bee.y = bee.baseY + Math.sin(this.time * 6 + bee.phase) * 12;
        bee.ft += dt;
        if (bee.ft > 1 / bd.beeFps) { bee.ft = 0; bee.frame = (bee.frame + 1) % bd.beeFrames; }
        if (this.state === 'play' && circleHitsRect(bee.x, bee.y, 8, this.body())) this.kill();
      }
      this.bees = this.bees.filter(bee => bee.x > -40 && bee.x < LV_W + 40);

      // 箭矢 / 炮弹
      for (const a of this.arrows) {
        a.x += a.vx * dt;
        const ar = a.kind === 'ball' ? 8 : 6;
        if (this.state === 'play' && circleHitsRect(a.x, a.y, ar, this.body())) {
          if (a.kind !== 'ball') this.arrowFx.push({ x: a.x, y: a.y, t: 0, dir: a.vx < 0 ? -1 : 1 });
          a.dead = true;
          this.kill();
        }
        if (!a.dead && this.platforms.some(pl => a.x > pl.x && a.x < pl.x + pl.w && a.y > pl.y && a.y < pl.y + pl.h)) {
          if (a.kind !== 'ball') this.arrowFx.push({ x: a.x, y: a.y, t: 0, dir: a.vx < 0 ? -1 : 1 });
          a.dead = true;
        }
      }
      this.arrows = this.arrows.filter(a => !a.dead && a.x > -40 && a.x < LV_W + 40);
      const abd = TRAP_DEFS.arrow;
      for (const fx of this.arrowFx) fx.t += dt;
      this.arrowFx = this.arrowFx.filter(fx => fx.t < abd.breakFrames / abd.breakFps);
      if (this.blast) { this.blast.t -= dt; if (this.blast.t <= 0) this.blast = null; }
      if (this.state !== 'play') { this.animate(dt); return; }

      // 终点
      const f = BASE_LEVEL.flag;
      if (Math.abs(p.x - f.x) < 36 && p.y <= f.y + 2 && p.y > f.y - 90) {
        this.state = 'win';
        p.anim = 'win'; p.frame = 0;
        setTimeout(() => this.onWin && this.onWin({ deaths: this.deaths }), 900);
      }
      if (this.state === 'play') p.anim = !p.onGround ? 'jump' : p.vx ? 'run' : 'idle';
      this.animate(dt);
    }

    animate(dt) {
      const p = this.p;
      const a = this.info.c && this.info.c.anims[p.anim];
      const fps = a ? a.fps : 10, frames = a ? a.frames : 1;
      p.ft += dt;
      while (p.ft > 1 / fps) {
        p.ft -= 1 / fps;
        // 死亡、胜利动画播完停在最后一帧
        p.frame = (p.anim === 'die' || p.anim === 'jump') ? Math.min(p.frame + 1, frames - 1) : (p.frame + 1) % frames;
      }
    }

    render() {
      const ctx = this.ctx;
      if (!ctx) return;
      drawBackground(ctx, this.assets, BASE_LEVEL.bg);
      drawPlatforms(ctx, BASE_LEVEL.platforms);
      drawStart(ctx, BASE_LEVEL.start);
      drawFlag(ctx, BASE_LEVEL.flag, this.time);
      this.srcTraps.forEach((t, i) => { if (!this.trapState[i].gone) drawTrap(ctx, t, this.time, this.trapState[i]); });
      ctx.fillStyle = '#FF7043';
      const ad = TRAP_DEFS.arrow;
      const aim = img(ad.projectileSprite);
      for (const a of this.arrows) {
        if (a.kind === 'ball') {
          ctx.fillStyle = '#263238';
          ctx.beginPath(); ctx.arc(a.x, a.y, 8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,.35)';
          ctx.beginPath(); ctx.arc(a.x - 2, a.y - 2, 2.5, 0, Math.PI * 2); ctx.fill();
        } else if (aim) {
          ctx.save(); ctx.translate(a.x, a.y);
          if (a.vx < 0) ctx.scale(-1, 1);
          ctx.drawImage(aim, -aim.width / 2, -aim.height / 2);
          ctx.restore();
        } else {
          ctx.fillStyle = '#FF7043';
          ctx.fillRect(a.x - 14, a.y - 2, 28, 4);
          ctx.fillStyle = '#ECEFF1'; ctx.fillRect(a.x - (a.vx > 0 ? 18 : -14), a.y - 4, 4, 8); ctx.fillStyle = '#FF7043';
        }
      }
      // 箭矢碎裂
      const abm = img(ad.breakSprite);
      if (abm) {
        const bw = abm.width / ad.breakFrames, bh = abm.height;
        const bdw = ad.breakW || bw, bdh = ad.breakH || bh;
        for (const fx of this.arrowFx) {
          // 从碎裂帧开始，避免第一帧完整箭矢突然变大
          const f = Math.min(ad.breakFrames - 1, 1 + Math.floor(fx.t * ad.breakFps));
          ctx.save(); ctx.translate(fx.x, fx.y);
          if (fx.dir < 0) ctx.scale(-1, 1);
          ctx.drawImage(abm, f * bw, 0, bw, bh, -bdw / 2, -bdh / 2, bdw, bdh);
          ctx.restore();
        }
      }
      // 蜜蜂
      const bd = TRAP_DEFS.beehive;
      const beeIm = img(bd.beeSprite);
      if (beeIm) {
        const bw = beeIm.width / bd.beeFrames;
        for (const bee of this.bees) {
          ctx.drawImage(beeIm, bee.frame * bw, 0, bw, beeIm.height,
            bee.x - bd.beeSize / 2, bee.y - bd.beeSize / 2, bd.beeSize, bd.beeSize);
        }
      } else {
        ctx.fillStyle = '#F9B820';
        for (const bee of this.bees) { ctx.beginPath(); ctx.arc(bee.x, bee.y, 5, 0, Math.PI * 2); ctx.fill(); }
      }
      if (this.blast) {
        ctx.fillStyle = `rgba(255,152,0,${this.blast.t * 2.2})`;
        ctx.beginPath(); ctx.arc(this.blast.x, this.blast.y, TRAP_DEFS.bomb.radius, 0, Math.PI * 2); ctx.fill();
      }
      const p = this.p;
      drawChar(ctx, this.assets, this.charId, p.anim, p.frame, p.x, p.y, p.facing);
      // HUD
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(16, 16, 150, 44, 22) : ctx.rect(16, 16, 150, 44); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 24px sans-serif';
      ctx.fillText('💀 × ' + this.deaths, 36, 47);
    }

    start() {
      this.running = true;
      // 先预加载当前角色的所有动画帧，避免首帧闪白；同时预加载机关图片
      const c = this.assets && this.assets.chars && this.assets.chars[this.charId];
      const srcs = (c ? Object.values(c.anims).map(a => a.src) : []).slice();
      Object.values(TRAP_DEFS).forEach(d => {
        if (d.sprite) srcs.push(d.sprite);
        if (d.spriteIdle) srcs.push(d.spriteIdle);
        if (d.spriteFire) srcs.push(d.spriteFire);
        if (d.beeSprite) srcs.push(d.beeSprite);
        if (d.projectileSprite) srcs.push(d.projectileSprite);
        if (d.breakSprite) srcs.push(d.breakSprite);
      });
      preloadAll(srcs, () => {
        if (!this.running) return;
        let last = performance.now(), acc = 0;
        const STEP = 1 / 60;
        const loop = now => {
          if (!this.running) return;
          acc += Math.min(0.1, (now - last) / 1000);
          last = now;
          while (acc >= STEP) { this.step(STEP); acc -= STEP; }
          this.render();
          this.raf = requestAnimationFrame(loop);
        };
        this.raf = requestAnimationFrame(loop);
      });
    }

    stop() {
      this.running = false;
      if (this.raf) cancelAnimationFrame(this.raf);
    }
  }

  global.CHM_GAME = {
    Game, TRAP_DEFS, TRAP_TYPES, BASE_LEVEL, LV_W, LV_H, GRID, GROUND_Y,
    encodeLevel, decodeLevel, canPlace, snap, drawEditor, drawChar, charInfo, img, preloadAll,
    setMap, randomSeed, generateLevel,
  };
})(typeof window !== 'undefined' ? window : globalThis);
