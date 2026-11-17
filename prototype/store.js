// store.js — 原型数据层：用户状态、坑分、任务、商店、抽奖、组队、关卡战绩
// 原型无后端，全部存 localStorage；真实上线时每个方法对应一个接口。
(function (global) {
  'use strict';

  const KEY = 'chm_h5_state_v1';
  const NICKS = ['爆米花大王', '鸡飞狗跳', '马不停蹄', '坑神本神', '浣熊小偷', '河马干饭', '一跳就死', '弹簧侠', '锯片收藏家', '羊了个羊'];

  // 任务定义：daily=每日重置
  const TASKS = [
    { id: 'reserve', name: '预约《小鸡与小马：超级派对》', points: 20, limit: 1, daily: false, go: 'reserve' },
    { id: 'publish', name: '发布一个坑', points: 5, limit: 3, daily: true, go: 'startDig' },
    { id: 'share', name: '分享你创建的坑图给好友', points: 2, limit: 3, daily: true, go: 'share' },
    { id: 'clear', name: '每日通关坑图', points: 5, limit: 5, daily: true, go: 'playLevelLib' },
    { id: 'wechat', name: '添加爆爆微信，关注游戏动态抢先知', points: 3, limit: 1, daily: false, go: 'followWechat' },
    { id: 'forum', name: '浏览小鸡与小马论坛', points: 2, limit: 1, daily: true, go: 'browseForum' },
    { id: 'popcornShop', name: '前往爆米花商店查看更多福利', points: 2, limit: 1, daily: true, go: 'popcornShop' },
    { id: 'mapTool', name: '前往小鸡与小马地图工具', points: 2, limit: 1, daily: true, go: 'mapTool' },
    { id: 'friendTool', name: '小鸡与小马交友工具', points: 2, limit: 1, daily: true, go: 'friendTool' },
  ];

  // 商店：pic 指定图片（走 CHM_ASSETS.skins 或直接路径），缺省用 icon
  // once: true 表示一次性商品，每个用户限兑 1 次（stock 固定为 1，兑换后置灰「已兑换」）
  // tag: 商品图右上角的角标文案（目前只有陷阱券用「一次性」，和限兑商品的角标同一套样式）
  const SHOP = [
    { id: 'frame', name: '“坑王见习生”头像框', cost: 100, stock: 1, once: true, icon: '🖼️', pic: 'assets/img/frame.webp' },
    { id: 'redpanda', name: '超能浣熊换皮壁纸', cost: 280, stock: 1, once: true, skin: 'super_raccoon' },
    { id: 'tangseng', name: '唐僧换皮壁纸', cost: 450, stock: 1, once: true, skin: 'tangxuanzang' },
    { id: 'trap_cannon', name: '加农炮', tag: '一次性', cost: 10, stock: 999, pic: 'assets/props/icons/cannon.png', trapType: 'cannon' },
    { id: 'trap_flame', name: '喷火器', tag: '一次性', cost: 10, stock: 999, pic: 'assets/props/icons/flame_fire.png', trapType: 'flame' },
    { id: 'trap_beehive', name: '蜂巢', tag: '一次性', cost: 10, stock: 999, pic: 'assets/props/icons/beehive.png', trapType: 'beehive' },
  ];

  // 抽奖：weight 以 0.01% 为单位，总和 10000 即 100%；lose 表示未中奖（不进背包）
  // 调整概率只改这里，规则页的概率表由 weight 自动算出来
  const PRIZES = [
    { id: 'phone',   name: '华为折叠屏手机',    weight: 1,    icon: '📱', img: 'assets/img/prizes/phone.webp' },
    { id: 'camera',  name: '一次性胶卷相机',    weight: 5,    icon: '📷', img: 'assets/img/prizes/film_camera.webp' },
    { id: 'jd50',    name: '50 元京东卡',       weight: 50,   icon: '💳', img: 'assets/img/prizes/jd50.webp' },
    { id: 'gamepad', name: '游戏手柄',          weight: 60,   icon: '🎮', img: 'assets/img/prizes/gamepad.webp' },
    { id: 'figure',  name: '小鸡与小马周边玩偶', weight: 80,   icon: '🧸', img: 'assets/img/prizes/figure.webp' },
    { id: 'jd20',    name: '20 元京东卡',       weight: 150,  icon: '💳', img: 'assets/img/prizes/jd20.webp' },
    { id: 'skin',    name: '斑马皮肤',          weight: 2000, icon: '🦓', img: 'assets/img/prizes/skin_zebra.webp' },
    { id: 'pop',     name: '爆米花 ×10',        weight: 4654, icon: '🍿', img: 'assets/img/prizes/popcorn.webp', popcorn: 10 },
    { id: 'none',    name: '未中奖',            weight: 3000, icon: '🍃', img: 'assets/img/prizes/none.webp', lose: true },
  ];

  const MILESTONES = [
    { n: 100000, label: '10万', reward: '限定头像框' },
    { n: 300000, label: '30万', reward: '新陷阱【冰面】' },
    { n: 500000, label: '50万', reward: '爆米花×50' },
    { n: 1000000, label: '100万', reward: 'CDK 名额翻倍' },
  ];

  const TAUNTS = [
    '这关我闭眼都能过——你呢？',
    '友谊的小船，会在第二个锯片处翻掉',
    '我赌你一次过不去',
    '不坑你，我就不是好鸡',
    '别怕，弹簧是友善的（大概）',
  ];

  // 预设地图库（官方和玩家优秀关卡）
  const LEVEL_LIBRARY = [
    { id: 'lib001', charId: 'chicken', author: '快爆官方', taunt: '新手练习关：热身一下！', traps: [{type:'saw',x:300,y:600,dir:1},{type:'spring',x:450,y:650,dir:1}], map: 0, official: true },
    { id: 'lib002', charId: 'horse', author: '坑神本神', taunt: '弹跳大师的试炼场', traps: [{type:'spring',x:200,y:500,dir:1},{type:'spring',x:400,y:550,dir:1},{type:'board',x:550,y:600,dir:1}], map: 1, official: false },
    { id: 'lib003', charId: 'raccoon', author: '锯片收藏家', taunt: '锯片迷宫，小心脚下！', traps: [{type:'saw',x:250,y:650,dir:1},{type:'saw',x:450,y:600,dir:1},{type:'saw',x:350,y:550,dir:1}], map: 2, official: false },
    { id: 'lib004', charId: 'sheep', author: '快爆官方', taunt: '进阶挑战：混合陷阱', traps: [{type:'arrow',x:300,y:500,dir:1},{type:'honey',x:400,y:650,dir:1},{type:'spring',x:200,y:600,dir:1}], map: 3, official: true },
    { id: 'lib005', charId: 'bunny', author: '一跳就死', taunt: '高难度：精准跳跃', traps: [{type:'saw',x:280,y:550,dir:1},{type:'board',x:420,y:520,dir:1},{type:'spring',x:350,y:650,dir:1},{type:'arrow',x:500,y:580,dir:-1}], map: 0, official: false },
  ];

  const today = () => new Date().toISOString().slice(0, 10);
  const uid = () => 'u' + Math.random().toString(36).slice(2, 9);

  function fresh() {
    return {
      uid: uid(),
      nick: NICKS[Math.floor(Math.random() * NICKS.length)],
      loggedIn: false,
      inApp: true,
      reserved: false,
      shared: false,          // 是否分享过
      points: 0,
      popcorn: 0,             // 爆米花数量（可兑换复活次数）
      pointsLog: [],          // {title, delta, time}
      day: today(),
      taskDone: {},           // taskId -> 次数
      rerollUsed: 0,
      levels: [],             // 我发布的关卡 {id, charId, traps, taunt, created}
      levelStats: {},         // 关卡id -> {plays, deaths, victims:[nick], clears}
      clearedLevels: [],      // 我通关过的好友关卡 id
      inventory: [],          // 兑换 / 抽中的奖励
      trapVouchers: {},       // 一次性陷阱兑换券：type -> 数量
      shopBought: {},
      team: null,             // {id, members:[{nick, me}]}
      globalReserveBase: 286412,
      joinBase: 53120,
    };
  }

  let s;
  function load() {
    try { s = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch (e) { s = fresh(); }
    if (s.day !== today()) {          // 每日任务重置
      for (const t of TASKS) if (t.daily) delete s.taskDone[t.id];
      s.day = today();
      s.rerollUsed = 0;
    }
    save();
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* 隐私模式忽略 */ } }

  function addPoints(delta, title) {
    s.points += delta;
    s.pointsLog.unshift({ title, delta, time: Date.now() });
    s.pointsLog = s.pointsLog.slice(0, 50);
  }

  // 完成任务，返回获得坑分（超出上限返回 0）
  function completeTask(id) {
    const t = TASKS.find(x => x.id === id);
    if (!t) return 0;
    const n = s.taskDone[id] || 0;
    if (n >= t.limit) return 0;
    s.taskDone[id] = n + 1;
    addPoints(t.points, '完成任务：' + t.name);
    save();
    return t.points;
  }

  const Store = {
    TASKS, SHOP, PRIZES, MILESTONES, TAUNTS,
    // 奖池概率：weight 合计即 10000（0.01% 为单位），百分比由这里换算
    prizeTotal: () => PRIZES.reduce((n, p) => n + p.weight, 0),
    prizeRate: prize => prize.weight / Store.prizeTotal() * 100,
    get: () => s,
    save,
    reset() { localStorage.removeItem(KEY); load(); },

    login() { s.loggedIn = true; save(); },
    setInApp(v) { s.inApp = v; save(); },
    complete(id) { return completeTask(id); },

    reserve() {
      if (s.reserved) return 0;
      s.reserved = true;
      s.globalReserveBase += 1;
      // 预约专属陷阱【炸弹】：发 1 张一次性券，建新关卡时自动填入第 4 格
      if (!s.trapVouchers) s.trapVouchers = {};
      s.trapVouchers.bomb = (s.trapVouchers.bomb || 0) + 1;
      return completeTask('reserve');
    },
    globalReserve: () => s.globalReserveBase,
    joinCount: () => s.joinBase + s.levels.length,

    // 道具盒：必含 1 个弩箭 + 2 个随机（不含炸弹）；exclude 为重抽时第 4 格已解锁的类型
    rollToolbox(exclude) {
      const rest = ['saw', 'saw', 'spring', 'board', 'honey'].filter(t => t !== exclude);
      const box = ['arrow'];
      for (let i = 0; i < 2; i++) box.push(rest[Math.floor(Math.random() * rest.length)]);
      // 随机打乱，让弩箭位置不固定
      for (let i = box.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [box[i], box[j]] = [box[j], box[i]];
      }
      return box;
    },
    // 解锁第 4 格：消耗 5 爆米花 或 3 坑分，从 pool 中随机一个类型
    unlockSlot(currency, pool) {
      const cost = currency === 'popcorn' ? 5 : 3;
      if (currency === 'popcorn') {
        if ((s.popcorn || 0) < cost) return { ok: false, msg: `爆米花不足，还差 ${cost - (s.popcorn || 0)} 个` };
      } else {
        if (s.points < cost) return { ok: false, msg: `坑分不足，还差 ${cost - s.points} 分` };
      }
      if (!pool || !pool.length) return { ok: false, msg: '暂无可解锁的陷阱' };
      if (currency === 'popcorn') {
        s.popcorn -= cost;
      } else {
        s.points -= cost;
        s.pointsLog.unshift({ title: '解锁第 4 个陷阱位', delta: -cost, time: Date.now() });
        s.pointsLog = s.pointsLog.slice(0, 50);
      }
      const type = pool[Math.floor(Math.random() * pool.length)];
      save();
      return { ok: true, type };
    },
    canReroll: () => s.rerollUsed < 1,
    useReroll() { s.rerollUsed += 1; save(); },
    rerollLeft: () => Math.max(0, 1 - s.rerollUsed),

    publishLevel(charId, traps, map) {
      const id = 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      const level = {
        id, charId, traps, map: map || 0, author: s.nick, uid: s.uid, created: Date.now(),
        taunt: TAUNTS[Math.floor(Math.random() * TAUNTS.length)],
      };
      s.levels.unshift(level);
      s.levelStats[id] = { plays: 0, deaths: 0, victims: [], clears: 0 };
      const pts = completeTask('publish');
      save();
      return { level, pts };
    },

    // 记录一次挑战（原型里挑战者和出题人在同一浏览器，用模拟昵称代表好友）
    recordChallenge(levelId, deaths, cleared, friendNick) {
      const st = s.levelStats[levelId];
      let pts = 0;
      if (st) {
        st.plays += 1;
        st.deaths += deaths;
        if (deaths > 0 && !st.victims.includes(friendNick)) {
          st.victims.push(friendNick);
          if (st.victims.length <= 10) { addPoints(3, '坑死好友：' + friendNick); pts += 3; }
        }
        if (cleared) st.clears += 1;
      }
      if (cleared && !s.clearedLevels.includes(levelId)) {
        s.clearedLevels.push(levelId);
        pts += completeTask('clear');
      }
      save();
      return pts;
    },
    levelStat: id => s.levelStats[id] || { plays: 0, deaths: 0, victims: [], clears: 0 },
    totalVictims: () => Object.values(s.levelStats).reduce((n, x) => n + x.victims.length, 0),

    share() { 
      const pts = completeTask('share');
      if (!s.shared) {
        s.shared = true;
        save();
      }
      return pts;
    },
    taskProgress: id => s.taskDone[id] || 0,

    // 商店兑换：返回 {ok, msg}
    exchange(itemId) {
      const it = SHOP.find(x => x.id === itemId);
      if (!it) return { ok: false, msg: '商品不存在' };
      const left = it.stock - (s.shopBought[itemId] || 0);
      if (left <= 0) return { ok: false, msg: it.once ? '已兑换，该商品每人限兑 1 次' : (it.restock ? '补仓中，晚点再来' : '已抢完') };
      if (s.points < it.cost) return { ok: false, msg: `坑分不足，还差 ${it.cost - s.points} 分` };
      // 角标进不了背包/流水，拼回名字里，记录仍然写着「加农炮 · 一次性」
      const fullName = it.tag ? `${it.name} · ${it.tag}` : it.name;
      s.points -= it.cost;
      s.pointsLog.unshift({ title: '兑换 ' + fullName, delta: -it.cost, time: Date.now() });
      s.shopBought[itemId] = (s.shopBought[itemId] || 0) + 1;
      s.inventory.unshift({ name: fullName, from: '兑换', time: Date.now() });
      if (it.trapType) {
        if (!s.trapVouchers) s.trapVouchers = {};
        s.trapVouchers[it.trapType] = (s.trapVouchers[it.trapType] || 0) + 1;
      }
      if (it.popcorn) s.popcorn = (s.popcorn || 0) + it.popcorn;   // 爆米花入账，可用于兑换复活
      save();
      return { ok: true, msg: '兑换成功：' + fullName };
    },
    // 创建新地图时取用一张一次性陷阱券，返回陷阱类型或 null
    takeTrapVoucher() {
      if (!s.trapVouchers) return null;
      for (const type of Object.keys(s.trapVouchers)) {
        if (s.trapVouchers[type] > 0) {
          s.trapVouchers[type] -= 1;
          save();
          return type;
        }
      }
      return null;
    },
    // 复活：type 为 points（10 坑分）或 popcorn（5 爆米花）
    canRevive() { return s.points >= 10 || (s.popcorn || 0) >= 5; },
    buyRevive(type) {
      if (type === 'points') {
        const cost = 10;
        if (s.points < cost) return { ok: false, msg: `坑分不足，还差 ${cost - s.points} 分` };
        s.points -= cost;
        s.pointsLog.unshift({ title: '兑换复活次数', delta: -cost, time: Date.now() });
      } else {
        const cost = 5;
        if ((s.popcorn || 0) < cost) return { ok: false, msg: `爆米花不足，还差 ${cost - (s.popcorn || 0)} 个` };
        s.popcorn -= cost;
      }
      save();
      return { ok: true };
    },
    stockLeft(itemId) {
      const it = SHOP.find(x => x.id === itemId);
      return it.stock - (s.shopBought[itemId] || 0);
    },

    // 抽奖：rand 可注入，便于测试
    draw(rand) {
      const cost = 10;
      if (s.points < cost) return { ok: false, msg: `坑分不足，还差 ${cost - s.points} 分` };
      s.points -= cost;
      s.pointsLog.unshift({ title: '参与抽奖', delta: -cost, time: Date.now() });
      const total = PRIZES.reduce((n, p) => n + p.weight, 0);
      let r = (rand ? rand() : Math.random()) * total, prize = PRIZES[PRIZES.length - 1];
      for (const p of PRIZES) { if ((r -= p.weight) < 0) { prize = p; break; } }
      if (!prize.lose) s.inventory.unshift({ name: prize.name, from: '抽奖', time: Date.now() });   // 未中奖不入背包
      if (prize.popcorn) s.popcorn = (s.popcorn || 0) + prize.popcorn;   // 爆米花入账
      save();
      return { ok: true, prize };
    },

    // 组队：原型里用“模拟好友加入”演示满员
    createTeam() {
      if (!s.team) s.team = { id: 'T' + Math.random().toString(36).slice(2, 7).toUpperCase(), members: [{ nick: s.nick, me: true }] };
      save();
      return s.team;
    },
    friendJoin() {
      if (!s.team || s.team.members.length >= 3) return 0;
      const pool = NICKS.filter(n => n !== s.nick && !s.team.members.some(m => m.nick === n));
      s.team.members.push({ nick: pool[Math.floor(Math.random() * pool.length)] });
      let pts = 0;
      if (s.team.members.length === 3) { addPoints(10, '派对房组队成功'); pts = 10; }
      save();
      return pts;
    },
    leaveTeam() { s.team = null; save(); },

    randomFriend() { const pool = NICKS.filter(n => n !== s.nick); return pool[Math.floor(Math.random() * pool.length)]; },
    
    // 获取地图库
    getLevelLibrary() { return LEVEL_LIBRARY; },
    getRandomLibLevel() { return LEVEL_LIBRARY[Math.floor(Math.random() * LEVEL_LIBRARY.length)]; },

    rankList() {
      const fake = [['坑神本神', 312], ['锯片收藏家', 287], ['弹簧侠', 240], ['一跳就死', 198], ['河马干饭', 176], ['羊了个羊', 150], ['鸡飞狗跳', 133]]
        .filter(x => x[0] !== s.nick);
      const me = [s.nick + '（我）', Store.totalVictims()];
      return fake.concat([me]).sort((a, b) => b[1] - a[1]).slice(0, 8).map((x, i) => ({ rank: i + 1, nick: x[0], n: x[1], me: x === me }));
    },
  };

  load();
  global.CHM_STORE = Store;
})(typeof window !== 'undefined' ? window : globalThis);
