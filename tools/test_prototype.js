// 原型逻辑测试：node tools/test_prototype.js
'use strict';
const assert = require('assert');
const path = require('path');

// 浏览器环境最小桩
const mem = {};
global.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
global.btoa = s => Buffer.from(s, 'binary').toString('base64');
global.atob = s => Buffer.from(s, 'base64').toString('binary');
global.Image = class { constructor() { this.complete = false; } };
global.window = global;
require(path.join(__dirname, '../prototype/assets/manifest.js'));
require(path.join(__dirname, '../prototype/game.js'));
require(path.join(__dirname, '../prototype/store.js'));
const G = global.CHM_GAME, S = global.CHM_STORE, A = global.CHM_ASSETS;

let pass = 0;
function test(name, fn) { fn(); pass++; console.log('ok -', name); }

// 简单 AI：沿平台序列走跳，验证关卡可通关
function bot(game, maxSec = 40) {
  const route = G.BASE_LEVEL.platforms.slice(1).map(p => p).concat([null]);
  let i = 0;
  for (let t = 0; t < maxSec * 60; t++) {
    const p = game.p;
    if (game.state === 'win') return true;
    if (game.state === 'dead') { i = 0; game.step(1 / 60); continue; }
    const target = route[i];
    // 当前已站在目标平台上 → 下一个
    if (target && p.onGround && Math.abs(p.y - target.y) < 1 && p.x > target.x && p.x < target.x + target.w) { i++; continue; }
    const tx = target ? target.x + target.w / 2 : G.BASE_LEVEL.flag.x;
    game.input.left = p.x > tx + 6; game.input.right = p.x < tx - 6;
    const dx = target ? (p.x < target.x ? target.x - p.x : p.x > target.x + target.w ? p.x - target.x - target.w : 0) : 0;
    if (target && p.onGround && dx < 90) game.jump();
    game.step(1 / 60);
  }
  return game.state === 'win';
}

test('空关卡可以通关（全部 8 个角色）', () => {
  for (const id of Object.keys(A.chars)) {
    const g = new G.Game(null, { assets: A, charId: id, traps: [] });
    assert.ok(bot(g), id + ' 未能通关');
  }
});

test('角色落地后站在地面上', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [] });
  for (let i = 0; i < 60; i++) g.step(1 / 60);
  assert.strictEqual(g.p.y, G.GROUND_Y);
  assert.ok(g.p.onGround);
});

test('跳跃高度足够上台阶（>90px）', () => {
  const g = new G.Game(null, { assets: A, charId: 'horse', traps: [] });
  g.step(1 / 60); g.jump();
  let minY = g.p.y;
  for (let i = 0; i < 60; i++) { g.step(1 / 60); minY = Math.min(minY, g.p.y); }
  assert.ok(G.GROUND_Y - minY > 110, '跳高 ' + (G.GROUND_Y - minY));
});

test('锯片会杀死角色并计数', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'saw', x: 150, y: 900 }] });
  let deaths = 0; g.onDeath = n => { deaths = n; };
  g.input.right = true;
  for (let i = 0; i < 120 && !deaths; i++) g.step(1 / 60);
  assert.strictEqual(deaths, 1);
  assert.strictEqual(g.state, 'dead');
  g.input.right = false;
  for (let i = 0; i < 70; i++) g.step(1 / 60);
  assert.strictEqual(g.state, 'play', '死亡后自动重生');
  assert.strictEqual(g.p.x, G.BASE_LEVEL.start.x);
});

test('弹簧把角色弹得比普通跳更高', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'spring', x: 150, y: 910 }] });
  g.input.right = true;
  let minY = 9999;
  for (let i = 0; i < 90; i++) { g.step(1 / 60); minY = Math.min(minY, g.p.y); }
  assert.ok(G.GROUND_Y - minY > 160, '弹簧高度 ' + (G.GROUND_Y - minY));
});

test('弩箭射出的箭会杀死角色', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'arrow', x: 400, y: 890, dir: -1 }] });
  let deaths = 0; g.onDeath = n => { deaths = n; };
  for (let i = 0; i < 180 && !deaths; i++) g.step(1 / 60);
  assert.strictEqual(deaths, 1);
});

test('木板是可以站上去的实体', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'board', x: 100, y: 850 }] });
  g.p.x = 100; g.p.y = 700; g.p.onGround = false;
  for (let i = 0; i < 60; i++) g.step(1 / 60);
  assert.ok(Math.abs(g.p.y - 842) < 1, '站在木板上 y=' + g.p.y);
});

test('蜂蜜减速', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'honey', x: 100, y: 915 }] });
  g.p.x = 90; g.step(1 / 60);
  g.input.right = true; g.step(1 / 60);
  assert.ok(Math.abs(g.p.vx) < 200, 'vx=' + g.p.vx);
});

test('炸弹接近后延时爆炸', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'bomb', x: 150, y: 880 }] });
  let deaths = 0; g.onDeath = n => { deaths = n; };
  g.input.right = true;
  for (let i = 0; i < 4; i++) g.step(1 / 60);
  g.input.right = false;
  for (let i = 0; i < 60 && !deaths; i++) g.step(1 / 60);
  assert.strictEqual(deaths, 1);
});

test('加农炮会发射炮弹并击杀角色', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'cannon', x: 160, y: 900, dir: -1 }] });
  let deaths = 0; g.onDeath = n => { deaths = n; };
  for (let i = 0; i < 240 && !deaths; i++) g.step(1 / 60);
  assert.strictEqual(deaths, 1);
});

test('喷火器激活时形成击杀区域', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'flame', x: 150, y: 900, dir: -1 }] });
  let deaths = 0; g.onDeath = n => { deaths = n; };
  g.trapState[0].phase = 0;
  g.step(1 / 60);
  assert.strictEqual(deaths, 1);
});

test('单向门只允许沿设定方向穿过', () => {
  const blocked = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'oneway', x: 200, y: 900, dir: -1 }] });
  blocked.input.right = true;
  for (let i = 0; i < 150; i++) blocked.step(1 / 60);
  assert.ok(blocked.p.x < 190, '从阻挡侧过不去 x=' + blocked.p.x);
  const allowed = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'oneway', x: 200, y: 900, dir: 1 }] });
  allowed.input.right = true;
  for (let i = 0; i < 150; i++) allowed.step(1 / 60);
  assert.ok(allowed.p.x > 200, '从允许侧可以过去 x=' + allowed.p.x);
});

test('蜂巢会生成蜜蜂', () => {
  const g = new G.Game(null, { assets: A, charId: 'chicken', traps: [{ type: 'beehive', x: 300, y: 900 }] });
  for (let i = 0; i < 120; i++) g.step(1 / 60);
  assert.ok(g.bees.length > 0, 'bees=' + g.bees.length);
});

test('新机关追加在旧类型之后，旧关卡索引不变', () => {
  assert.deepStrictEqual(G.TRAP_TYPES.slice(0, 6), ['saw', 'arrow', 'spring', 'board', 'honey', 'bomb']);
  assert.deepStrictEqual(G.TRAP_TYPES.slice(6), ['cannon', 'flame', 'oneway', 'beehive']);
});

test('起点/终点附近不能放陷阱', () => {
  assert.ok(!G.canPlace(50, 900));
  assert.ok(!G.canPlace(700, 250));
  assert.ok(G.canPlace(300, 600));
});

test('关卡链接编解码往返一致，并过滤非法数据', () => {
  const level = { author: '坑神😈', uid: 'u1', charId: 'hippo', id: 'L1', traps: [{ type: 'saw', x: 300, y: 600, dir: 1 }, { type: 'arrow', x: 400, y: 700, dir: -1 }] };
  const code = G.encodeLevel(level);
  assert.ok(/^[A-Za-z0-9_-]+$/.test(code), 'URL 安全字符');
  const d = G.decodeLevel(code);
  assert.strictEqual(d.author, '坑神😈');
  assert.deepStrictEqual(d.traps, level.traps);
  assert.strictEqual(G.decodeLevel('###'), null);
  const bad = G.encodeLevel({ ...level, traps: [{ type: 'saw', x: 50, y: 900 }] });
  assert.strictEqual(G.decodeLevel(bad).traps.length, 0, '起点上的陷阱被过滤');
});

test('预约：+20 坑分、送炸弹券、只能一次；第 4 格改为花费解锁', () => {
  S.reset();
  assert.strictEqual(S.rollToolbox().length, 3);
  assert.ok(!S.rollToolbox().includes('bomb'));
  assert.strictEqual(S.reserve(), 20);
  assert.strictEqual(S.reserve(), 0);
  assert.strictEqual(S.get().points, 20);
  assert.strictEqual(S.get().trapVouchers.bomb, 1, '预约送 1 张炸弹券');
  assert.strictEqual(S.takeTrapVoucher(), 'bomb', '建新关卡时取用炸弹券');
  assert.strictEqual(S.takeTrapVoucher(), null, '券只能用一次');
  const r = S.unlockSlot('points', ['cannon']);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.type, 'cannon');
  assert.strictEqual(S.get().points, 17);
  const r2 = S.unlockSlot('popcorn', ['cannon']);
  assert.strictEqual(r2.ok, false, '爆米花不足时不能解锁');
});

test('发布任务每日上限 3 次', () => {
  S.reset();
  const pts = [1, 2, 3, 4].map(() => S.publishLevel('chicken', []).pts);
  assert.deepStrictEqual(pts, [5, 5, 5, 0]);
});

test('坑死好友按昵称去重计分，通关计任务', () => {
  S.reset();
  const { level } = S.publishLevel('chicken', []);
  const before = S.get().points;
  assert.strictEqual(S.recordChallenge(level.id, 3, false, '弹簧侠'), 3);
  assert.strictEqual(S.recordChallenge(level.id, 2, false, '弹簧侠'), 0);
  assert.strictEqual(S.recordChallenge(level.id, 1, true, '河马干饭'), 3 + 5);
  assert.strictEqual(S.get().points, before + 11);
  assert.strictEqual(S.totalVictims(), 2);
});

test('商店：坑分不足 / 兑换一次性陷阱 / 扣分', () => {
  S.reset();
  assert.ok(!S.exchange('trap_cannon').ok);
  S.reserve();
  assert.strictEqual(S.takeTrapVoucher(), 'bomb', '预约送的炸弹券先被取用');
  assert.strictEqual(S.exchange('trap_cannon').ok, true);
  assert.strictEqual(S.get().points, 10);
  assert.strictEqual(S.takeTrapVoucher(), 'cannon');
  assert.strictEqual(S.takeTrapVoucher(), null);
  assert.strictEqual(S.exchange('trap_flame').ok, true);
  assert.strictEqual(S.get().points, 0);
  // 「一次性」是角标（tag），不进 name；但背包/流水里要拼回去，记录才完整
  const trap = S.SHOP.find(it => it.id === 'trap_flame');
  assert.strictEqual(trap.name, '喷火器');
  assert.strictEqual(trap.tag, '一次性');
  assert.strictEqual(S.get().inventory[0].name, '喷火器 · 一次性');
  assert.strictEqual(S.get().pointsLog[0].title, '兑换 喷火器 · 一次性');
  assert.ok(!S.exchange('trap_beehive').ok);
});

test('商店：头像框 / 换皮壁纸为一次性兑换，限兑 1 次', () => {
  S.reset();
  const shop = S.SHOP.filter(it => it.once);
  assert.deepStrictEqual(shop.map(it => [it.id, it.cost]), [['frame', 100], ['redpanda', 280], ['tangseng', 450]]);
  S.get().points = 2000; S.save();
  assert.strictEqual(S.exchange('frame').ok, true);
  assert.strictEqual(S.get().points, 1900);
  const again = S.exchange('frame');
  assert.ok(!again.ok);
  assert.ok(/限兑/.test(again.msg), '二次兑换提示限兑：' + again.msg);
  assert.strictEqual(S.stockLeft('frame'), 0);
  assert.strictEqual(S.exchange('redpanda').ok, true);
  assert.strictEqual(S.exchange('tangseng').ok, true);
  assert.strictEqual(S.get().points, 2000 - 100 - 280 - 450);
  // 一次性商品不受影响：陷阱券仍可重复兑换
  assert.strictEqual(S.exchange('trap_cannon').ok, true);
  assert.strictEqual(S.stockLeft('trap_cannon') > 0, true);
});

test('抽奖扣 10 分并按权重出奖', () => {
  S.reset(); S.reserve();
  assert.strictEqual(S.draw(() => 0).prize.id, 'phone');
  assert.strictEqual(S.draw(() => 0.999).prize.id, 'none');
  assert.strictEqual(S.get().points, 0);
  assert.ok(!S.draw().ok);
});

test('奖池概率合计 100%，未中奖不入背包', () => {
  const total = S.prizeTotal();
  assert.strictEqual(total, 10000, '权重应以 0.01% 为单位，合计 10000');
  const sum = S.PRIZES.reduce((n, p) => n + S.prizeRate(p), 0);
  assert.ok(Math.abs(sum - 100) < 1e-9, '概率合计 ' + sum);
  assert.strictEqual(S.prizeRate(S.PRIZES.find(p => p.id === 'phone')), 0.01);
  assert.strictEqual(S.prizeRate(S.PRIZES.find(p => p.id === 'none')), 30);

  S.reset(); S.reserve();
  const r = S.draw(() => 0.999);
  assert.ok(r.ok && r.prize.lose);
  assert.strictEqual(S.get().inventory.length, 0, '未中奖不应进背包');
  assert.strictEqual(S.get().points, 10, '未中奖也要扣 10 坑分');
});

test('组队满 3 人得 10 坑分', () => {
  S.reset();
  S.createTeam();
  assert.strictEqual(S.friendJoin(), 0);
  assert.strictEqual(S.friendJoin(), 10);
  assert.strictEqual(S.friendJoin(), 0);
  assert.strictEqual(S.get().team.members.length, 3);
});

test('2000 张种子地图 × 8 角色均可通关', () => {
  const chars = Object.keys(A.chars);
  for (let seed = 1; seed <= 2000; seed++) {
    G.setMap(seed);
    for (const id of chars) {
      const g = new G.Game(null, { assets: A, charId: id, traps: [] });
      assert.ok(bot(g), `种子 ${seed} / ${id} 未能通关`);
    }
  }
  G.setMap(0);   // 恢复经典地图，避免影响后续用例
});

console.log(`\n${pass} tests passed`);