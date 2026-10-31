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

test('预约：+20 坑分、只能一次、解锁炸弹格', () => {
  S.reset();
  assert.ok(!S.rollToolbox().includes('bomb'));
  assert.strictEqual(S.reserve(), 20);
  assert.strictEqual(S.reserve(), 0);
  assert.strictEqual(S.get().points, 20);
  const box = S.rollToolbox();
  assert.strictEqual(box.length, 4);
  assert.strictEqual(box[3], 'bomb');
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

test('商店：坑分不足 / 已抢完 / 兑换成功扣分', () => {
  S.reset();
  assert.ok(!S.exchange('frame').ok);
  S.reserve();
  assert.strictEqual(S.exchange('zebra').msg, '已抢完');
  const r = S.exchange('frame');
  assert.ok(r.ok);
  assert.strictEqual(S.get().points, 0);
});

test('抽奖扣 10 分并按权重出奖', () => {
  S.reset(); S.reserve();
  assert.strictEqual(S.draw(() => 0).prize.id, 'jd50');
  assert.strictEqual(S.draw(() => 0.999).prize.id, 'cloud');
  assert.strictEqual(S.get().points, 0);
  assert.ok(!S.draw().ok);
});

test('组队满 3 人得 10 坑分', () => {
  S.reset();
  S.createTeam();
  assert.strictEqual(S.friendJoin(), 0);
  assert.strictEqual(S.friendJoin(), 10);
  assert.strictEqual(S.friendJoin(), 0);
  assert.strictEqual(S.get().team.members.length, 3);
});

console.log(`\n${pass} tests passed`);
