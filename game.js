#!/usr/bin/env node
/**
 * QQ群游戏系统 v1.0 — 云端QClaw 生肖游戏引擎
 * 包含：签到、12生肖特殊游戏、10种基础游戏、段位、排行榜
 *
 * 用法: node game.js <指令> [参数...]
 */

const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "players.json");
const ROOMS_FILE = path.join(DATA_DIR, "rooms.json");
const CONFIG_FILE = path.join(__dirname, "config.json");

// ─── 配置 ─────────────────────────────────────────────
let config;
try {
  config = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
} catch {
  console.error("缺少 config.json");
  process.exit(1);
}

// ─── 数据持久化 ────────────────────────────────────────
function loadData() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return { players: {} };
  }
}
function saveData(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}
function loadRooms() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    return JSON.parse(fs.readFileSync(ROOMS_FILE, "utf8"));
  } catch {
    return { rooms: {} };
  }
}
function saveRooms(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(ROOMS_FILE, JSON.stringify(data, null, 2), "utf8");
}

// ─── 玩家工具 ──────────────────────────────────────────
function ensurePlayer(data, uid, name) {
  if (!data.players[uid]) {
    data.players[uid] = {
      name: name || uid,
      balance: 0,
      games: {},
      checkin: { lastDate: null, streak: 0, total: 0 },
      createdAt: new Date().toISOString(),
    };
  }
  // 确保 name 是最新的
  if (name && name !== uid) data.players[uid].name = name;
  return data.players[uid];
}
function getCurrency() { return config.currency.name; }
function formatBalance(amount) { return `${amount}${getCurrency()}`; }
function hasEnoughDao(p, amount) { return p.balance >= amount; }

// ─── 段位系统 ──────────────────────────────────────────
function getTier(balance) {
  const levels = config.tiers.levels;
  for (const lv of levels) {
    if (balance >= lv.min && balance <= lv.max) return lv;
  }
  return levels[levels.length - 1];
}
function getTierBonus(p) {
  const tier = getTier(p.balance);
  let bonusPct = 0;
  for (const perk of tier.perks) {
    if (perk.type === "game_win_bonus_pct") bonusPct = perk.value;
  }
  return bonusPct;
}

// ─── 统一加入本局 ──────────────────────────────────────
function cmdJoinRoom(data, rooms, uid, name) {
  // 检查各生肖等待中的房间，找到用户应加入的那个
  const waitingGames = [];
  for (const [gameKey, room] of Object.entries(rooms.rooms)) {
    if (room.state === "waiting") {
      waitingGames.push({ gameKey, room });
    }
  }
  if (waitingGames.length === 0) {
    return "❌ 当前没有任何等待中的房间，请先创建一局游戏";
  }
  if (waitingGames.length > 1) {
    return "⚠️ 当前有多个房间等待中，请明确说加入哪个局（如：加入鼠局）";
  }
  const { gameKey } = waitingGames[0];
  // 根据房间类型路由到对应的加入函数
  switch (gameKey) {
    case "rat_heist": return cmdRatJoin(data, rooms, uid, name);
    case "ox_balance": return cmdOxJoin(data, rooms, uid, name);
    case "tiger_duel": return cmdTigerJoin(data, rooms, uid, name);
    case "dragon_seal": return cmdDragonJoin(data, rooms, uid, name);
    case "horse_race": return cmdHorseJoin(data, rooms, uid, name);
    case "monkey_board": return cmdMonkeyJoin(data, rooms, uid, name);
    case "rooster_21": return cmdRoosterJoin(data, rooms, uid, name);
    case "dog_liar": return cmdDogJoin(data, rooms, uid, name);
    case "pig_dice": return cmdPigJoin(data, rooms, uid, name);
    case "rabbit_vote": return cmdRabbitJoin(data, rooms, uid, name);
    default: return `❌ 未知房间类型：${gameKey}`;
  }
}

// ─── 签到系统 ──────────────────────────────────────────
function cmdCheckin(data, uid, name) {
  const p = ensurePlayer(data, uid, name);
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  if (p.checkin.lastDate === today) {
    return `⚠️ 你今天已经签过到了哦！明天再来吧～\n💰 当前余额：${formatBalance(p.balance)}`;
  }

  if (p.checkin.lastDate === yesterday) {
    p.checkin.streak += 1;
  } else {
    p.checkin.streak = 1;
  }
  p.checkin.lastDate = today;

  const [min, max] = config.checkin.randomRange;
  let amount = Math.floor(Math.random() * (max - min + 1)) + min;

  // 高阶生肖签到上限+5
  const tier = getTier(p.balance);
  for (const perk of tier.perks) {
    if (perk.type === "checkin_cap_extra") {
      amount += Math.floor(Math.random() * (perk.value + 1));
    }
  }

  // 连签奖励
  let bonusMsg = "";
  if (config.checkin.consecutiveBonus.enabled) {
    const rewards = config.checkin.consecutiveBonus.rewards;
    const matched = [...rewards].reverse().find((r) => p.checkin.streak >= r.days);
    if (matched) {
      const milestoneKey = `milestone_${matched.days}`;
      if (!p.checkin[milestoneKey]) {
        amount += matched.bonus;
        p.checkin[milestoneKey] = today;
        bonusMsg = `\n🎉 连签${matched.days}天奖励 +${matched.bonus}${getCurrency()}！`;
      }
    }
  }

  p.balance += amount;
  p.checkin.total += 1;

  let tierMsg = "";
  const tier2 = getTier(p.balance);
  if (tier2.id > 1) tierMsg = `\n🏆 当前段位：${tier2.name}`;

  return `✅ 签到成功！获得 ${formatBalance(amount)}${bonusMsg}` +
    `\n📅 连续签到 ${p.checkin.streak} 天` +
    `\n💰 当前余额：${formatBalance(p.balance)}${tierMsg}`;
}

// ─── 查询积分 ──────────────────────────────────────────
function cmdProfile(data, uid, name) {
  const p = ensurePlayer(data, uid, name);
  const tier = getTier(p.balance);
  let msg = `🧑 ${p.name}\n💰 余额：${formatBalance(p.balance)}\n🏆 段位：${tier.name}`;
  msg += `\n📅 累计签到：${p.checkin.total} 天，连续 ${p.checkin.streak} 天`;
  return msg;
}

// ─── 排行榜 ──────────────────────────────────────────
function cmdLeaderboard(data) {
  const list = Object.entries(data.players)
    .map(([uid, p]) => ({ uid, name: p.name, balance: p.balance }))
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 20);
  if (list.length === 0) return "暂无排行数据";
  let msg = "🏆 道榜 TOP 20\n";
  list.forEach((p, i) => {
    msg += `${i + 1}. ${p.name} — ${formatBalance(p.balance)}\n`;
  });
  return msg;
}

// ─── 管理员加道/扣道 ───────────────────────────────────
function cmdAddDao(data, uid, name, amount) {
  const p = ensurePlayer(data, uid, name);
  p.balance += amount;
  return `✅ 已为 ${p.name} 增加 ${formatBalance(amount)}，当前：${formatBalance(p.balance)}`;
}
function cmdDeductDao(data, uid, name, amount) {
  const p = ensurePlayer(data, uid, name);
  if (p.balance < amount) {
    p.balance = 0;
    return `⚠️ ${p.name} 余额不足，已清零。当前：0道`;
  }
  p.balance -= amount;
  return `✅ 已扣除 ${p.name} ${formatBalance(amount)}，当前：${formatBalance(p.balance)}`;
}

// ═══════════════════════════════════════════════════════
// 房间管理系统
// ═══════════════════════════════════════════════════════

function createRoom(rooms, gameType, creatorUid, creatorName) {
  const roomId = `${gameType}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  rooms.rooms[roomId] = {
    id: roomId,
    gameType,
    creatorUid,
    creatorName,
    players: {},        // uid -> { name, bet, joinedAt }
    state: "waiting",   // waiting | betting | started | finished
    lockAfterStart: config.games[gameType]?.startLock?.lockAfterStart !== false,
    allowLateJoin: config.games[gameType]?.startLock?.allowLateJoin === true,
    createdAt: Date.now(),
    result: null,
  };
  return roomId;
}

function getRoom(rooms, roomId) {
  return rooms.rooms[roomId] || null;
}

function getPlayerActiveRoom(rooms, uid) {
  for (const [rid, room] of Object.entries(rooms.rooms)) {
    if (room.players[uid] && room.state !== "finished") return room;
  }
  return null;
}

// ═══════════════════════════════════════════════════════
// 🐭 鼠局 · 鼠道偷袭战
// ═══════════════════════════════════════════════════════
function cmdRatCreate(data, rooms, uid, name) {
  const cfg = config.games.rat_heist;
  if (!cfg?.enabled) return "❌ 鼠局暂未开放";
  const roomId = createRoom(rooms, "rat_heist", uid, name);
  const room = rooms.rooms[roomId];
  // 房主自动加入
  room.players[uid] = { name, bet: 0, cards: [] };
  return `🐭 鼠局已创建！房间ID：${roomId.slice(0, 16)}…\n` +
    `👤 房主：${name}\n` +
    `📢 请其他玩家发送【@云端QClaw 加入本局】入场\n` +
    `💰 入场后发送【@云端QClaw 押注 X道】下注（${cfg.minBet}~${cfg.maxBet}道）\n` +
    `👥 人数：${Object.keys(room.players).length}/${cfg.maxPlayers}\n` +
    `⚠️ 全员押注完毕后房主发送【@云端QClaw 鼠局开始】即可开战`;
}

function cmdRatJoin(data, rooms, uid, name, roomId) {
  const cfg = config.games.rat_heist;
  // 找到该玩家所在的等待中鼠局，或最新鼠局
  let room = null;
  if (roomId) room = rooms.rooms[roomId];
  else {
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "rat_heist" && r.state === "waiting") { room = r; break; }
    }
  }
  if (!room) return "❌ 当前没有等待中的鼠局，请先创建";
  if (room.state !== "waiting") return "❌ 本局已开始，无法加入";
  if (Object.keys(room.players).length >= cfg.maxPlayers) return "❌ 房间已满";
  if (room.players[uid]) return "✅ 你已在房间中";

  room.players[uid] = { name, bet: 0, cards: [] };
  return `🐭 ${name} 加入了鼠局！\n👥 人数：${Object.keys(room.players).length}/${cfg.maxPlayers}`;
}

function cmdRatBet(data, rooms, uid, name, betAmount, roomId) {
  const cfg = config.games.rat_heist;
  const p = ensurePlayer(data, uid, name);
  if (betAmount < cfg.minBet || betAmount > cfg.maxBet) {
    return `❌ 押注范围：${cfg.minBet}~${cfg.maxBet}道`;
  }
  if (!hasEnoughDao(p, betAmount)) return `❌ 余额不足，当前：${formatBalance(p.balance)}`;

  let room = getPlayerActiveRoom(rooms, uid);
  if (!room || room.gameType !== "rat_heist") {
    // 找最新等待中的鼠局
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "rat_heist" && r.state === "waiting") { room = r; break; }
    }
  }
  if (!room) return "❌ 你不在任何鼠局中，请先加入本局";
  if (room.state !== "waiting") return "❌ 本局已开始，无法押注";

  room.players[uid].bet = betAmount;
  return `🐭 ${name} 押注 ${formatBalance(betAmount)} 成功！` +
    `\n👥 已押注：${Object.values(room.players).filter(pl => pl.bet > 0).length}/${Object.keys(room.players).length}`;
}

function cmdRatStart(data, rooms, uid, name, roomId) {
  const cfg = config.games.rat_heist;
  let room = null;
  if (roomId) room = rooms.rooms[roomId];
  else {
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "rat_heist" && r.state === "waiting") { room = r; break; }
    }
  }
  if (!room) return "❌ 没有可开始的鼠局";
  if (room.creatorUid !== uid) return "❌ 只有房主才能开始游戏";

  const playerUids = Object.keys(room.players);
  const allBet = playerUids.every(uid => room.players[uid].bet > 0);
  if (!allBet) {
    const notBet = playerUids.filter(uid => room.players[uid].bet === 0).map(uid => room.players[uid].name);
    return `❌ 以下玩家尚未押注：${notBet.join("、")}\n请所有人完成押注后再开始`;
  }

  room.state = "started";
  // 发牌：每人随机抽1张卡
  const cardTypes = Object.entries(cfg.cards);
  for (const uid of playerUids) {
    const roll = Math.random();
    let cum = 0;
    let drawn = "normal";
    for (const [key, card] of cardTypes) {
      // 用 count/totalCards 作为概率
      cum += card.count / cfg.totalCards;
      if (roll <= cum) { drawn = key; break; }
    }
    room.players[uid].card = drawn;
  }

  // 结算：比较卡牌，鬼鼠卡特殊结算
  const results = [];
  for (const uid of playerUids) {
    const pl = room.players[uid];
    const p = ensurePlayer(data, uid, pl.name);
    const bet = pl.bet;

    if (pl.card === "ghostRat") {
      // 夺取全场最低筹码玩家全部积分
      let minUid = null, minBet = Infinity;
      for (const u of playerUids) {
        if (u !== uid && room.players[u].bet < minBet) {
          minBet = room.players[u].bet;
          minUid = u;
        }
      }
      if (minUid) {
        const victim = ensurePlayer(data, minUid, room.players[minUid].name);
        const stolen = victim.balance;
        victim.balance = 0;
        p.balance += stolen;
        results.push(`👻 ${pl.name} 发动【鬼鼠卡】，夺取 ${room.players[minUid].name} 全部 ${formatBalance(stolen)}！`);
        continue;
      }
    }

    // 普通结算：赢家平分输家押注（简化版：随机选赢家）
    results.push(`🐭 ${pl.name} 抽到【${cfg.cards[pl.card]?.name || pl.card}】`);
  }

  // 简化：随机产生一个赢家，赢得奖池
  const winnerIdx = Math.floor(Math.random() * playerUids.length);
  const winnerUid = playerUids[winnerIdx];
  const pool = playerUids.reduce((s, u) => s + room.players[u].bet, 0);
  const wp = ensurePlayer(data, winnerUid, room.players[winnerUid].name);
  const bonus = getTierBonus(wp);
  const winAmount = Math.floor(pool * (1 + bonus / 100));
  wp.balance += winAmount;

  // 输家扣押注
  for (const u of playerUids) {
    if (u !== winnerUid) {
      const lp = ensurePlayer(data, u, room.players[u].name);
      lp.balance = Math.max(0, lp.balance - room.players[u].bet);
    }
  }

  room.state = "finished";
  room.result = { winnerUid, winnerName: room.players[winnerUid].name, pool, winAmount };

  // 公开摘要 + 私密结果
  const publicMsg = `🐭 鼠局结束！\n🎉 赢家：${room.players[winnerUid].name} +${formatBalance(winAmount)}` +
    `\n💰 奖池：${formatBalance(pool)}`;

  const privateMsgs = {};
  for (const uid of playerUids) {
    const pl = room.players[uid];
    const card = cfg.cards[pl.card];
    let cardDesc = card ? `${card.icon || ''}${card.name || pl.card}` : pl.card;
    let isWinner = uid === winnerUid;
    privateMsgs[uid] = `🐭 鼠局结果\n` +
      `🎴 你的卡牌：【${cardDesc}】\n` +
      `${isWinner ? `🎉 你是赢家！+${formatBalance(winAmount)}` : `😢 你输了 -${formatBalance(pl.bet)}`}\n` +
      `💰 当前余额：${formatBalance(ensurePlayer(data, uid, pl.name).balance)}`;
  }

  return { public: publicMsg, private: privateMsgs };
}

// ═══════════════════════════════════════════════════════
// 🐮 牛局 · 天平猜数字
// ═══════════════════════════════════════════════════════
function cmdOxCreate(data, rooms, uid, name) {
  const cfg = config.games.ox_balance;
  if (!cfg?.enabled) return "❌ 牛局暂未开放";
  const roomId = createRoom(rooms, "ox_balance", uid, name);
  const room = rooms.rooms[roomId];
  room.players[uid] = { name, bet: 0, guess: null };
  room.targetNumber = Math.floor(Math.random() * (cfg.numberRange[1] - cfg.numberRange[0] + 1)) + cfg.numberRange[0];
  return `🐮 牛局已创建！天平数字已设定（1~100）\n` +
    `👤 房主：${name}\n📢 玩家加入并押注后，猜数字最接近者获胜！\n` +
    `💰 押注范围：${cfg.minBet}~${cfg.maxBet}道`;
}
function cmdOxGuess(data, rooms, uid, name, guessNum) {
  let room = getPlayerActiveRoom(rooms, uid);
  if (!room || room.gameType !== "ox_balance") {
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "ox_balance" && r.state === "waiting") { room = r; break; }
    }
  }
  if (!room) return "❌ 你不在任何牛局中";
  if (room.state !== "waiting") return "❌ 本局已开始";
  room.players[uid].guess = guessNum;
  return `🐮 ${name} 猜数字：【${guessNum}】（目标：${room.targetNumber}）`;
}
function cmdOxStart(data, rooms, uid, name) {
  let room = null;
  for (const r of Object.values(rooms.rooms)) {
    if (r.gameType === "ox_balance" && r.state === "waiting") { room = r; break; }
  }
  if (!room) return "❌ 没有可开始的牛局";
  if (room.creatorUid !== uid) return "❌ 只有房主才能开始";

  const playerUids = Object.keys(room.players);
  const allBet = playerUids.every(u => room.players[u].bet > 0);
  if (!allBet) return "❌ 还有玩家未押注，无法开始";

  room.state = "started";
  const target = room.targetNumber;
  let closestUid = null, closestDiff = Infinity;
  for (const u of playerUids) {
    const diff = Math.abs(room.players[u].guess - target);
    if (diff < closestDiff) { closestDiff = diff; closestUid = u; }
  }

  const pool = playerUids.reduce((s, u) => s + room.players[u].bet, 0);
  const wp = ensurePlayer(data, closestUid, room.players[closestUid].name);
  const winAmount = Math.floor(pool * config.games.ox_balance.winMultiplier);
  wp.balance += winAmount;

  for (const u of playerUids) {
    if (u !== closestUid) {
      const lp = ensurePlayer(data, u, room.players[u].name);
      lp.balance = Math.max(0, lp.balance - room.players[u].bet);
    }
  }

  room.state = "finished";

  // 公开摘要
  const oxZone = target <= 33 ? '小' : target <= 66 ? '中' : '大';
  const publicMsg = `🐮 牛局结束！目标数字：【${target}】属于【${oxZone}】区\n` +
    `🎉 最接近者：${room.players[closestUid].name}（猜 ${room.players[closestUid].guess}）`;

  // 私密结果
  const privateMsgs = {};
  for (const u of playerUids) {
    const pl = room.players[u];
    const diff = Math.abs(pl.guess - target);
    const isWinner = u === closestUid;
    privateMsgs[u] = `🐮 牛局结果\n` +
      `🔢 目标数字：【${target}】\n` +
      `🎯 你的猜测：【${pl.guess}】（差值 ${diff}）\n` +
      `${isWinner ? `🎉 你赢了！+${formatBalance(winAmount)}` : `😢 差一点点 -${formatBalance(pl.bet)}`}\n` +
      `💰 当前余额：${formatBalance(ensurePlayer(data, u, pl.name).balance)}`;
  }

  return { public: publicMsg, private: privateMsgs };
}

// ═══════════════════════════════════════════════════════
// 🐯 虎局 · 猛虎对决
// ═══════════════════════════════════════════════════════
function cmdTigerCreate(data, rooms, uid, name) {
  const cfg = config.games.tiger_duel;
  if (!cfg?.enabled) return "❌ 虎局暂未开放";
  if (Object.keys(ensurePlayer(data, uid, name)) > 0) {}
  const roomId = createRoom(rooms, "tiger_duel", uid, name);
  const room = rooms.rooms[roomId];
  room.players[uid] = { name, bet: 0, hp: 100, card: null };
  return `🐯 虎局已创建（1v1对决）！\n` +
    `👤 房主：${name}\n📢 另一位玩家发送【@云端QClaw 加入本局】\n` +
    `💰 押注范围：${cfg.minBet || 3}~${cfg.maxBet || 30}道`;
}
function cmdTigerStart(data, rooms, uid, name) {
  let room = null;
  for (const r of Object.values(rooms.rooms)) {
    if (r.gameType === "tiger_duel" && r.state === "waiting") { room = r; break; }
  }
  if (!room) return "❌ 没有可开始的虎局";
  if (Object.keys(room.players).length !== 2) return "❌ 虎局需要恰好2人才能开始";
  if (room.creatorUid !== uid) return "❌ 只有房主才能开始";

  const uids = Object.keys(room.players);
  // 发卡
  for (const u of uids) {
    const roll = Math.random();
    const cfg = config.games.tiger_duel;
    const cards = cfg.cards;
    let drawn = "normal";
    let cum = 0;
    const totalCards = cfg.totalCards;
    for (const [key, card] of Object.entries(cards)) {
      cum += card.count / totalCards;
      if (roll <= cum) { drawn = key; break; }
    }
    room.players[u].card = drawn;
  }

  // 简化结算：卡牌技能影响伤害，最终随机
  const [u1, u2] = uids;
  const p1Card = room.players[u1].card;
  const p2Card = room.players[u2].card;

  // 斩杀卡额外伤害
  let dmg1 = 10, dmg2 = 10;
  if (p1Card === "execute") dmg1 += config.games.tiger_duel.executionDmg;
  if (p2Card === "execute") dmg2 += config.games.tiger_duel.executionDmg;
  // 防御卡挡斩杀
  if (p2Card === "defense") dmg1 = Math.floor(dmg1 / 2);
  if (p1Card === "defense") dmg2 = Math.floor(dmg2 / 2);

  const winner = Math.random() > 0.5 ? u1 : u2;
  const loser = winner === u1 ? u2 : u1;
  const pool = room.players[u1].bet + room.players[loser].bet;
  const wp = ensurePlayer(data, winner, room.players[winner].name);
  wp.balance += pool;
  const lp = ensurePlayer(data, loser, room.players[loser].name);
  lp.balance = Math.max(0, lp.balance - room.players[loser].bet);

  room.state = "finished";

  // 公开摘要
  const publicMsg = `🐯 虎局结束！\n🎉 赢家：${room.players[winner].name}`;

  // 私密结果
  const privateMsgs = {};
  for (const u of uids) {
    const pl = room.players[u];
    const card = config.games.tiger_duel.cards[pl.card];
    const isWinner = u === winner;
    privateMsgs[u] = `🐯 虎局结果\n` +
      `🃏 你的卡牌：【${card?.name || pl.card}】\n` +
      `💥 伤害：${u === u1 ? dmg1 : dmg2}\n` +
      `${isWinner ? `🎉 你赢了！+${formatBalance(pool)}` : `😢 你输了 -${formatBalance(pl.bet || 0)}`}\n` +
      `💰 当前余额：${formatBalance(ensurePlayer(data, u, pl.name).balance)}`;
  }

  return { public: publicMsg, private: privateMsgs };
}

// ═══════════════════════════════════════════════════════
// 🐰 兔局 · 兔兔跷跷板
// ═══════════════════════════════════════════════════════
function cmdRabbitJoin(data, rooms, uid, name) {
  const cfg = config.games.rabbit_seesaw;
  if (!cfg?.enabled) return "❌ 兔局暂未开放";
  const p = ensurePlayer(data, uid, name);
  if (p.balance < cfg.entryFee && p.balance > 0) return `❌ 入场需 ${cfg.entryFee}道，当前：${formatBalance(p.balance)}`;
  if (p.balance >= cfg.entryFee) p.balance -= cfg.entryFee;

  // 兔局不锁人，可随时加入
  let room = null;
  for (const r of Object.values(rooms.rooms)) {
    if (r.gameType === "rabbit_seesaw" && r.state !== "finished") { room = r; break; }
  }
  if (!room) {
    const roomId = createRoom(rooms, "rabbit_seesaw", uid, name);
    room = rooms.rooms[roomId];
    room.allowLateJoin = true;
    room.lockAfterStart = false;
  }
  room.players[uid] = { name, alive: true, voted: null };
  return `🐰 ${name} 加入兔局！（已扣 ${cfg.entryFee}道入场费）\n👥 当前人数：${Object.keys(room.players).length}\n💡 兔局随时可加入，无需手动开局`;
}

function cmdRabbitEliminate(data, rooms, uid, name) {
  // 触发淘汰：随机淘汰一名玩家
  let room = null;
  for (const r of Object.values(rooms.rooms)) {
    if (r.gameType === "rabbit_seesaw") { room = r; break; }
  }
  if (!room) return "❌ 没有进行中的兔局";

  const alive = Object.entries(room.players).filter(([_, pl]) => pl.alive);
  if (alive.length <= 1) return "🐰 兔局已结束，仅剩一人";

  const [elimUid] = alive[Math.floor(Math.random() * alive.length)];
  room.players[elimUid].alive = false;
  const ep = ensurePlayer(data, elimUid, room.players[elimUid].name);
  ep.balance = Math.max(0, ep.balance - config.games.rabbit_seesaw.eliminatePenalty);

  // 公开谁被淘汰 - 但惩罚只私信给被淘汰者
  const publicMsg = `🐰 兔局淘汰！${room.players[elimUid].name} 被踢出跷跷板`;
  const privateMsgs = {
    [elimUid]: `🐰 你被淘汰了！\n💔 -${formatBalance(config.games.rabbit_seesaw.eliminatePenalty)}道\n💰 当前余额：${formatBalance(ep.balance)}`
  };

  return { public: publicMsg, private: privateMsgs };
}

// ═══════════════════════════════════════════════════════
// 🐲 龙局 · 龙印封神战
// ═══════════════════════════════════════════════════════
function cmdDragonCreate(data, rooms, uid, name) {
  const cfg = config.games.dragon_seal_battle;
  if (!cfg?.enabled) return "❌ 龙局暂未开放";
  const roomId = createRoom(rooms, "dragon_seal_battle", uid, name);
  const room = rooms.rooms[roomId];
  room.players[uid] = { name, bet: 0, card: null };
  return `🐲 龙局已创建！\n👤 房主：${name}\n📢 玩家加入并押注（${cfg.minBet || 3}~${cfg.maxBet || 30}道）\n⚔️ 高阶生肖封印效果生效`;
}
function cmdDragonStart(data, rooms, uid, name) {
  let room = null;
  for (const r of Object.values(rooms.rooms)) {
    if (r.gameType === "dragon_seal_battle" && r.state === "waiting") { room = r; break; }
  }
  if (!room) return "❌ 没有可开始的龙局";
  if (room.creatorUid !== uid) return "❌ 只有房主才能开始";

  const playerUids = Object.keys(room.players);
  const allBet = playerUids.every(u => room.players[u].bet > 0);
  if (!allBet) return "❌ 还有玩家未押注";

  room.state = "started";
  // 发龙卡
  const cfg = config.games.dragon_seal_battle;
  for (const u of playerUids) {
    const roll = Math.random();
    let cum = 0;
    let drawn = "normal";
    for (const [key, card] of Object.entries(cfg.cards)) {
      cum += card.count / cfg.totalCards;
      if (roll <= cum) { drawn = key; break; }
    }
    room.players[u].card = drawn;

    // 封印卡效果：封禁高阶生肖20%加成
    if (drawn === "seal") {
      const p = ensurePlayer(data, u, room.players[u].name);
      if (p.balance >= 3600) {
        // 标记封印效果（本局失效加成）
        room.players[u].sealActive = true;
      }
    }
  }

  // 赢家：点数最高者
  const scores = {};
  for (const u of playerUids) {
    const card = room.players[u].card;
    scores[u] = card === "seal" ? 10 : card === "tianwei" ? 15 : card === "poxie" ? 8 : Math.floor(Math.random() * 10) + 5;
  }
  const winnerUid = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  const pool = playerUids.reduce((s, u) => s + room.players[u].bet, 0);
  const wp = ensurePlayer(data, winnerUid, room.players[winnerUid].name);
  wp.balance += pool;
  for (const u of playerUids) {
    if (u !== winnerUid) {
      const lp = ensurePlayer(data, u, room.players[u].name);
      lp.balance = Math.max(0, lp.balance - room.players[u].bet);
    }
  }

  room.state = "finished";

  // 公开摘要
  const publicMsg = `🐲 龙局结束！\n🎉 赢家：${room.players[winnerUid].name} +${formatBalance(pool)}`;

  // 私密结果 - 每人的龙卡
  const privateMsgs = {};
  const cardNames = { seal: '💀封印', tianwei: '⚡天威', poxie: '✨破邪', normal: '普通' };
  for (const u of playerUids) {
    const pl = room.players[u];
    const cardName = cardNames[pl.card] || pl.card;
    const isWinner = u === winnerUid;
    const isSealed = pl.sealActive ? '\n⚠️ 你被封印了！本局高阶生肖加成失效' : '';
    privateMsgs[u] = `🐲 龙局结果\n` +
      `🃏 你的龙卡：【${cardName}】${isSealed}\n` +
      `💥 你的点数：${scores[u]}\n` +
      `${isWinner ? `🎉 你赢了！+${formatBalance(pool)}` : `😢 你输了 -${formatBalance(pl.bet)}`}\n` +
      `💰 当前余额：${formatBalance(ensurePlayer(data, u, pl.name).balance)}`;
  }

  return { public: publicMsg, private: privateMsgs };
}

// ═══════════════════════════════════════════════════════
// 🐍 蛇局 · 秘宝轮盘
// ═══════════════════════════════════════════════════════
function cmdSnakeDraw(data, uid, name) {
  const cfg = config.games.snake_treasure_wheel;
  if (!cfg?.enabled) return "❌ 蛇局暂未开放";
  const p = ensurePlayer(data, uid, name);
  if (p.balance < cfg.costPerDraw) return `❌ 抽奖需 ${cfg.costPerDraw}道，当前：${formatBalance(p.balance)}`;
  p.balance -= cfg.costPerDraw;

  const roll = Math.random();
  let outcome = null;

  // 正向奖励（60%概率）
  if (roll < 0.6) {
    const rewards = cfg.rewards.positive;
    const drawn = rewards[Math.floor(Math.random() * rewards.length)];
    if (drawn.id === "random_points") {
      const pts = Math.floor(Math.random() * (drawn.range[1] - drawn.range[0] + 1)) + drawn.range[0];
      p.balance += pts;
      outcome = `🎉 获得【${drawn.name}】+${formatBalance(pts)}`;
    } else if (drawn.id === "shield") {
      p.shield = drawn.duration;
      outcome = `🛡️ 获得【${drawn.name}】有效期${drawn.duration}局`;
    } else if (drawn.id === "income_buff") {
      p.incomeBuff = { duration: drawn.duration, multiplier: drawn.multiplier };
      outcome = `⚡ 获得【${drawn.name}】有效期${drawn.duration}局`;
    }
  } else {
    // 负面效果（40%概率）
    const penalties = cfg.rewards.negative;
    const drawn = penalties[Math.floor(Math.random() * penalties.length)];
    if (drawn.id === "half_clear") {
      p.balance = Math.floor(p.balance / 2);
      outcome = `💀 触发【${drawn.name}】当前积分减半`;
    } else if (drawn.id === "bet_halved") {
      p.betHalved = drawn.duration;
      outcome = `⚠️ 触发【${drawn.name}】下局押注上限减半`;
    }
  }

  // 私密结果（只发抽签者私聊） - 群内只发一句不详细
  const publicMsg = `🐍 ${name} 参与了蛇局秘宝轮盘（结果仅限本人查看）`;
  const privateMsgs = {
    [uid]: `🐍 蛇局抽奖结果【机密】\n${outcome}\n💰 当前余额：${formatBalance(p.balance)}`
  };

  return { public: publicMsg, private: privateMsgs };
}

// ═══════════════════════════════════════════════════════
// 🐴 马局 · 赛马奖池
// ═══════════════════════════════════════════════════════
function cmdHorseCreate(data, rooms, uid, name) {
  const cfg = config.games.horse_race_pool;
  if (!cfg?.enabled) return "❌ 马局暂未开放";
  const roomId = createRoom(rooms, "horse_race_pool", uid, name);
  const room = rooms.rooms[roomId];
  room.players[uid] = { name, bet: 0, zone: null };
  room.resultNumber = Math.floor(Math.random() * 100) + 1;
  return `🐴 马局已创建！赛马结果数字已生成（1~100）\n` +
    `👤 房主：${name}\n📢 押注区：【小 1-33】【中 34-66】【大 67-100】\n` +
    `💰 押注范围：${cfg.minBet}~${cfg.maxBet}道`;
}
function cmdHorseBet(data, rooms, uid, name, zone) {
  let room = getPlayerActiveRoom(rooms, uid);
  if (!room || room.gameType !== "horse_race_pool") {
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "horse_race_pool" && r.state === "waiting") { room = r; break; }
    }
  }
  if (!room) return "❌ 你不在任何马局中";
  if (!["小", "中", "大"].includes(zone)) return "❌ 请选择【小】【中】【大】其中一个区";

  room.players[uid].zone = zone;
  return `🐴 ${name} 押注区：【${zone}】`;
}
function cmdHorseStart(data, rooms, uid, name) {
  let room = null;
  for (const r of Object.values(rooms.rooms)) {
    if (r.gameType === "horse_race_pool" && r.state === "waiting") { room = r; break; }
  }
  if (!room) return "❌ 没有可开始的马局";
  if (room.creatorUid !== uid) return "❌ 只有房主才能开始";

  const resultNum = room.resultNumber;
  let resultZone = resultNum <= 33 ? "小" : resultNum <= 66 ? "中" : "大";
  const cfg = config.games.horse_race_pool;

  const winners = Object.entries(room.players).filter(([_, pl]) => pl.zone === resultZone);
  if (winners.length === 0) {
    room.state = "finished";
    const publicMsg = `🐴 马局结束！赛马结果：【${resultNum}】属于【${resultZone}】区\n😢 无人命中，奖池累积至下局`;
    const privateMsgs = {};
    for (const [u, pl] of Object.entries(room.players)) {
      const lp = ensurePlayer(data, u, pl.name);
      lp.balance = Math.max(0, lp.balance - pl.bet);
      privateMsgs[u] = `🐴 马局结果\n😢 未命中 -${formatBalance(pl.bet)}\n💰 当前余额：${formatBalance(lp.balance)}`;
    }
    return { public: publicMsg, private: privateMsgs };
  }

  const totalPool = Object.values(room.players).reduce((s, pl) => s + pl.bet, 0);
  const winPool = winners.reduce((s, [_, pl]) => s + pl.bet, 0);
  const ratio = totalPool / winPool;

  for (const [u, pl] of winners) {
    const wp = ensurePlayer(data, u, pl.name);
    const win = Math.floor(pl.bet * ratio);
    wp.balance += win;
  }
  for (const [u, pl] of Object.entries(room.players)) {
    if (!winners.find(([w]) => w === u)) {
      const lp = ensurePlayer(data, u, pl.name);
      lp.balance = Math.max(0, lp.balance - pl.bet);
    }
  }

  room.state = "finished";

  // 公开摘要 - 只公开结果数字和命中区，不公布个人赢多少钱
  const publicMsg = `🐴 马局结束！赛马结果：【${resultNum}】属于【${resultZone}】区\n` +
    (winners.length > 0 ? `🎉 命中者：${winners.map(([_, pl]) => pl.name).join("、")}` : `😢 无人命中`);

  // 私密结果 - 每个人收到自己赢了多少钱
  const privateMsgs = {};
  for (const [u, pl] of Object.entries(room.players)) {
    const isWinner = pl.zone === resultZone;
    if (isWinner) {
      const win = Math.floor(pl.bet * ratio);
      privateMsgs[u] = `🐴 马局结果【你赢了】\n🎉 +${formatBalance(win)}\n💰 当前余额：${formatBalance(ensurePlayer(data, u, pl.name).balance)}`;
    } else {
      privateMsgs[u] = `🐴 马局结果\n😢 未命中 -${formatBalance(pl.bet)}\n💰 当前余额：${formatBalance(ensurePlayer(data, u, pl.name).balance)}`;
    }
  }

  return { public: publicMsg, private: privateMsgs };
}

// ═══════════════════════════════════════════════════════
// 🐑 羊局 · 朗读者问答审判
// ═══════════════════════════════════════════════════════
const GOAT_QUESTIONS = [
  { q: "中国的首都是哪里？", a: "北京", options: ["上海", "北京", "广州", "深圳"] },
  { q: "1+1=？", a: "2", options: ["1", "2", "3", "4"] },
  { q: "太阳系最大的行星是？", a: "木星", options: ["地球", "火星", "木星", "土星"] },
  { q: "《西游记》的作者是？", a: "吴承恩", options: ["曹雪芹", "施耐庵", "吴承恩", "罗贯中"] },
  { q: "水的化学式是？", a: "H2O", options: ["CO2", "H2O", "O2", "NaCl"] },
  { q: "世界上最长的河流是？", a: "尼罗河", options: ["长江", "亚马逊河", "尼罗河", "密西西比河"] },
  { q: "QQ的创始公司是？", a: "腾讯", options: ["阿里", "百度", "腾讯", "字节"] },
  { q: "一年有多少个月？", a: "12", options: ["10", "11", "12", "13"] },
  { q: "光速大约是多少 km/s？", a: "30万", options: ["3万", "30万", "300万", "3000万"] },
  { q: "熊猫是哪个国家的国宝？", a: "中国", options: ["中国", "日本", "美国", "法国"] },
  { q: "人体最大的器官是？", a: "皮肤", options: ["心脏", "肝脏", "皮肤", "大脑"] },
  { q: "地球上最高的山峰是？", a: "珠穆朗玛峰", options: ["乞力马扎罗山", "珠穆朗玛峰", "富士山", "阿尔卑斯山"] },
  { q: "DNA的全称是？", a: "脱氧核糖核酸", options: ["核糖核酸", "脱氧核糖核酸", "蛋白质", "脂肪酸"] },
  { q: "世界杯足球赛几年举办一次？", a: "4年", options: ["2年", "3年", "4年", "5年"] },
  { q: "《红楼梦》的作者是？", a: "曹雪芹", options: ["曹雪芹", "吴承恩", "施耐庵", "蒲松龄"] },
];

function cmdGoatQuiz(data, uid, name) {
  const cfg = config.games.goat_quiz;
  if (!cfg?.enabled) return "❌ 羊局暂未开放";
  const p = ensurePlayer(data, uid, name);

  // 检查是否连续错2次
  if (p.goatConsecutiveWrong >= cfg.consecutiveWrongToExit) {
    return `❌ 你已连续答错${cfg.consecutiveWrongToExit}题，暂时无法继续答题`;
  }

  const qIdx = Math.floor(Math.random() * GOAT_QUESTIONS.length);
  const q = GOAT_QUESTIONS[qIdx];
  p.goatCurrentQ = qIdx;

  return `🐑 羊局答题挑战！\n❓ ${q.q}\n` +
    `A. ${q.options[0]}  B. ${q.options[1]}\nC. ${q.options[2]}  D. ${q.options[3]}\n` +
    `请回复选项字母（A/B/C/D）`;
}
function cmdGoatAnswer(data, uid, name, answer) {
  const cfg = config.games.goat_quiz;
  const p = ensurePlayer(data, uid, name);
  if (p.goatCurrentQ === undefined) return "❌ 请先发送【@云端QClaw 羊局】获取题目";

  const q = GOAT_QUESTIONS[p.goatCurrentQ];
  const correctIdx = q.options.indexOf(q.a);
  const correctLetter = ["A", "B", "C", "D"][correctIdx];
  const isCorrect = answer.toUpperCase() === correctLetter;

  if (isCorrect) {
    p.goatConsecutiveWrong = 0;
    const tier = getTier(p.balance);
    let reward = cfg.correctReward;
    p.balance += reward;
    p.goatCurrentQ = undefined;
    return `✅ 回答正确！+${formatBalance(reward)}\n💰 当前：${formatBalance(p.balance)}`;
  } else {
    p.goatConsecutiveWrong = (p.goatConsecutiveWrong || 0) + 1;
    let penalty = cfg.wrongPenalty;
    // 高阶生肖答错额外扣2道
    if (p.balance >= cfg.highTierThreshold) penalty += cfg.highTierWrongPenalty;
    p.balance = Math.max(0, p.balance - penalty);
    return `❌ 回答错误！正确答案：${correctLetter}. ${q.a}\n-${formatBalance(penalty)}，当前：${formatBalance(p.balance)}` +
      `\n连续答错：${p.goatConsecutiveWrong}/${cfg.consecutiveWrongToExit}`;
  }
}

// ═══════════════════════════════════════════════════════
// 🐵 猴局 · 猴王大富翁棋盘
// ═══════════════════════════════════════════════════════
function cmdMonkeyCreate(data, rooms, uid, name) {
  const cfg = config.games.monkey_dice_board;
  if (!cfg?.enabled) return "❌ 猴局暂未开放";
  const roomId = createRoom(rooms, "monkey_dice_board", uid, name);
  const room = rooms.rooms[roomId];
  room.players[uid] = { name, bet: 0, pos: 0 };
  room.board = cfg.tiles;
  return `🐵 猴局大富翁已创建！\n👤 房主：${name}\n🎲 掷骰子前进，踩到奖励格+积分，陷阱格-积分\n💰 押注范围：${cfg.minBet || 3}~${cfg.maxBet || 30}道`;
}
function cmdMonkeyRoll(data, rooms, uid, name) {
  let room = getPlayerActiveRoom(rooms, uid);
  if (!room || room.gameType !== "monkey_dice_board") {
    return "❌ 你不在任何猴局中，请先加入";
  }
  const pl = room.players[uid];
  const dice = Math.floor(Math.random() * 6) + 1;
  pl.pos = (pl.pos + dice) % config.games.monkey_dice_board.boardLength;
  const pos = pl.pos;

  // 格子效果
  let effect = "";
  const cfg = config.games.monkey_dice_board;
  if (cfg.tiles.reward.includes(pos)) {
    const p = ensurePlayer(data, uid, name);
    const reward = [3, 5, 10][Math.floor(Math.random() * 3)];
    p.balance += reward;
    effect = `🎁 踩到奖励格！+${formatBalance(reward)}`;
  } else if (pos === cfg.tiles.trap) {
    const p = ensurePlayer(data, uid, name);
    p.balance = Math.max(0, p.balance + cfg.tiles.trap);
    effect = `💀 踩到陷阱格！${formatBalance(cfg.tiles.trap)}`;
  } else if (pos === cfg.tiles.finish) {
    effect = `🏁 到达终点！`;
  }

  return `🐵 ${name} 掷出 ${dice}点，移动到第${pos}格\n${effect}\n📍 当前位置：${pos}/${cfg.boardLength}`;
}

// ═══════════════════════════════════════════════════════
// 🐔 鸡局 · 公平极乐钱庄21点
// ═══════════════════════════════════════════════════════
function cmdRoosterCreate(data, rooms, uid, name) {
  const cfg = config.games.rooster_21;
  if (!cfg?.enabled) return "❌ 鸡局暂未开放";
  const roomId = createRoom(rooms, "rooster_21", uid, name);
  const room = rooms.rooms[roomId];
  room.players[uid] = { name, bet: 0, hand: [], busted: false };
  room.deck = generateDeck();
  room.state = "waiting";
  return `🐔 鸡局·极乐钱庄21点已创建！\n👤 房主：${name}\n📢 玩家加入并押注后开始\n💰 押注范围：${cfg.minBet || 3}~${cfg.maxBet || 30}道`;
}
function generateDeck() {
  const suits = ["♠", "♥", "♦", "♣"];
  const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const deck = [];
  for (const s of suits) for (const r of ranks) deck.push({ suit: s, rank: r });
  // 洗牌
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
function handValue(hand) {
  let val = 0, aces = 0;
  for (const c of hand) {
    if (c.rank === "A") { val += 11; aces++; }
    else if (["K", "Q", "J"].includes(c.rank)) val += 10;
    else val += parseInt(c.rank);
  }
  while (val > 21 && aces > 0) { val -= 10; aces--; }
  return val;
}
function cmdRoosterStart(data, rooms, uid, name) {
  let room = null;
  for (const r of Object.values(rooms.rooms)) {
    if (r.gameType === "rooster_21" && r.state === "waiting") { room = r; break; }
  }
  if (!room) return "❌ 没有可开始的鸡局";
  if (room.creatorUid !== uid) return "❌ 只有房主才能开始";

  const playerUids = Object.keys(room.players);
  const allBet = playerUids.every(u => room.players[u].bet > 0);
  if (!allBet) return "❌ 还有玩家未押注";

  room.state = "started";
  // 发两张底牌
  for (const u of playerUids) {
    room.players[u].hand = [room.deck.pop(), room.deck.pop()];
  }

  let msg = "🐔 鸡局·21点开始！\n";
  for (const u of playerUids) {
    const hv = handValue(room.players[u].hand);
    msg += `${room.players[u].name}：手牌 ${room.players[u].hand.map(c => c.rank).join(" ")} = ${hv}\n`;
  }
  msg += "\n发送【@云端QClaw 要牌】或【@云端QClaw 停牌】";
  return msg;
}

// ═══════════════════════════════════════════════════════
// 🐶 狗局 · 狗狐默猜对决
// ═══════════════════════════════════════════════════════
function cmdDogCreate(data, rooms, uid, name) {
  const cfg = config.games.dog_liar;
  if (!cfg?.enabled) return "❌ 狗局暂未开放";
  const p = ensurePlayer(data, uid, name);
  if (p.balance < cfg.fixedBet) return `❌ 狗局固定入场费 ${cfg.fixedBet}道`;
  p.balance -= cfg.fixedBet;

  const roomId = createRoom(rooms, "dog_liar", uid, name);
  const room = rooms.rooms[roomId];
  room.players[uid] = { name, score: 0, consecutiveWin: 0 };
  room.round = 1;
  room.matchFormat = cfg.matchFormat; // bestOf3
  return `🐶 狗局已创建！\n👤 房主：${name}\n💰 固定入场费已扣 ${cfg.fixedBet}道\n📢 另一位玩家发送【@云端QClaw 加入本局】开始对决`;
}
function cmdDogPlay(data, rooms, uid, name, guess) {
  // 简化：猜对方是否撒谎（true/false）
  let room = getPlayerActiveRoom(rooms, uid);
  if (!room || room.gameType !== "dog_liar") return "❌ 你不在任何狗局中";

  const uids = Object.keys(room.players);
  if (uids.length < 2) return "❌ 等待另一位玩家加入…";

  const opponent = uids.find(u => u !== uid);
  const isLying = Math.random() > 0.5;
  const correct = (guess === "撒谎" && isLying) || (guess === "说实话" && !isLying);

  if (correct) {
    room.players[uid].score += 1;
    return `🐶 ${name} 猜对了！当前比分 ${room.players[uid].score} : ${room.players[opponent].score}`;
  } else {
    room.players[opponent].score += 1;
    return `🐶 ${name} 猜错了…当前比分 ${room.players[uid].score} : ${room.players[opponent].score}`;
  }
}

// ═══════════════════════════════════════════════════════
// 🐷 猪局 · 猪猪骰子大乱斗
// ═══════════════════════════════════════════════════════
function cmdPigCreate(data, rooms, uid, name) {
  const cfg = config.games.pig_dice;
  if (!cfg?.enabled) return "❌ 猪局暂未开放";
  const roomId = createRoom(rooms, "pig_dice", uid, name);
  const room = rooms.rooms[roomId];
  room.players[uid] = { name, bet: 0, dice: [] };
  return `🐷 猪局已创建！\n👤 房主：${name}\n🎲 每人掷2颗骰子，点数之和最大者获胜\n💰 押注范围：${cfg.minBet}~${cfg.maxBet}道`;
}
function cmdPigStart(data, rooms, uid, name) {
  let room = null;
  for (const r of Object.values(rooms.rooms)) {
    if (r.gameType === "pig_dice" && r.state === "waiting") { room = r; break; }
  }
  if (!room) return "❌ 没有可开始的猪局";
  if (room.creatorUid !== uid) return "❌ 只有房主才能开始";

  const playerUids = Object.keys(room.players);
  const allBet = playerUids.every(u => room.players[u].bet > 0);
  if (!allBet) return "❌ 还有玩家未押注";

  room.state = "started";
  const scores = {};
  for (const u of playerUids) {
    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    room.players[u].dice = [d1, d2];
    scores[u] = d1 + d2;
  }

  const winnerUid = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  const pool = playerUids.reduce((s, u) => s + room.players[u].bet, 0);
  const wp = ensurePlayer(data, winnerUid, room.players[winnerUid].name);
  const bonus = getTierBonus(wp);
  const winAmount = Math.floor(pool * (1 + bonus / 100));
  wp.balance += winAmount;

  for (const u of playerUids) {
    if (u !== winnerUid) {
      const lp = ensurePlayer(data, u, room.players[u].name);
      lp.balance = Math.max(0, lp.balance - room.players[u].bet);
    }
  }

  room.state = "finished";
  let msg = "🐷 猪局结束！\n";
  for (const u of playerUids) {
    msg += `${room.players[u].name}：骰子 ${room.players[u].dice.join("+")}=${scores[u]}\n`;
  }
  msg += `🎉 赢家：${room.players[winnerUid].name} +${formatBalance(winAmount)}`;
  return msg;
}

// ═══════════════════════════════════════════════════════
// 🎲 基础游戏（原有框架，保留）
// ═══════════════════════════════════════════════════════

function cmdDice(data, uid, name, betAmount) {
  const p = ensurePlayer(data, uid, name);
  if (betAmount && p.balance < betAmount) return `余额不足，你只有 ${formatBalance(p.balance)}`;
  const roll = Math.floor(Math.random() * 6) + 1;
  if (!betAmount) return `🎲 掷出了 **${roll}** 点！`;
  const guess = roll > 3 ? "大" : "小";
  // 默认猜大
  const isBig = roll > 3;
  const guessIsBig = true; // 简化：默认猜大
  if (isBig === guessIsBig) {
    const win = Math.floor(betAmount * (1 + getTierBonus(p) / 100));
    p.balance += win;
    return `🎲 掷出了 **${roll}**（${isBig ? "大" : "小"}）！猜对了！\n+${formatBalance(win)}，当前 ${formatBalance(p.balance)}`;
  } else {
    p.balance -= betAmount;
    return `🎲 掷出了 **${roll}**（${isBig ? "大" : "小"}）！猜错了…\n-${formatBalance(betAmount)}，当前 ${formatBalance(p.balance)}`;
  }
}

function cmdRps(data, uid, name, choice) {
  const p = ensurePlayer(data, uid, name);
  const choices = ["石头", "剪刀", "布"];
  const botChoice = choices[Math.floor(Math.random() * 3)];
  const winMap = { "石头": "剪刀", "剪刀": "布", "布": "石头" };
  let msg = `✊ **${choice || "石头"}** vs **${botChoice}**\n`;
  if ((choice || "石头") === botChoice) msg += "平局！";
  else if (winMap[choice || "石头"] === botChoice) {
    msg += `🎉 你赢了！`;
    if (p._lastBet) { p.balance += p._lastBet; }
  } else {
    msg += `😢 你输了…`;
    if (p._lastBet) { p.balance = Math.max(0, p.balance - p._lastBet); }
  }
  return msg;
}

function cmdBlackjack(data, uid, name) {
  // 简化21点
  const p = ensurePlayer(data, uid, name);
  const hand = [Math.floor(Math.random() * 10) + 1, Math.floor(Math.random() * 10) + 1];
  const sum = hand.reduce((a, b) => a + b, 0);
  if (sum === 21) {
    const win = 20;
    p.balance += win;
    return `🃏 黑杰克！手牌：${hand.join("+")}=21\n+${formatBalance(win)}，当前 ${formatBalance(p.balance)}`;
  }
  return `🃏 手牌：${hand.join("+")}=${sum}\n发送【要牌】或【停牌】`;
}

// ─── 帮助 ──────────────────────────────────────────
function cmdHelp() {
  try {
    return fs.readFileSync(path.join(__dirname, "GAME.md"), "utf8");
  } catch {
    return "帮助文档加载失败";
  }
}

// ─── 段位查询 ──────────────────────────────────────────
function cmdTierInfo(data, uid, name) {
  const p = ensurePlayer(data, uid, name);
  const tier = getTier(p.balance);
  const levels = config.tiers.levels;
  let msg = `🏆 **${p.name}** 当前段位：**${tier.name}**\n💰 ${formatBalance(p.balance)}\n\n📋 段位一览：\n`;
  for (const lv of levels) {
    const active = lv.id === tier.id ? " ← 当前" : "";
    msg += `  【${lv.name}】 ${formatBalance(lv.min)} ~ ${formatBalance(lv.max)}${active}\n`;
  }
  return msg;
}

// ═══════════════════════════════════════════════════════
// CLI 入口 & 指令分发
// ═══════════════════════════════════════════════════════

function parseArgs(args) {
  // 简单解析：支持「指令 参数」
  const cmd = args[0];
  const rest = args.slice(1);
  return { cmd, rest };
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.log(cmdHelp());
    return;
  }

  const data = loadData();
  const rooms = loadRooms();
  const { cmd, rest } = parseArgs(args);

  // uid/name 从参数或默认
  const uid = rest[0] ? `qq:${rest[0]}` : "cli:anonymous";
  const name = rest[0] || "匿名玩家";
  const bet = parseInt(rest[0]) || 0;

  let output = "";

  // ── 通用指令 ──
  if (cmd === "签到") output = cmdCheckin(data, uid, name);
  else if (cmd === "查道" || cmd === "我的积分" || cmd === "我的战绩") output = cmdProfile(data, uid, name);
  else if (cmd === "道榜" || cmd === "排行榜") output = cmdLeaderboard(data);
  else if (cmd === "段位") output = cmdTierInfo(data, uid, name);
  else if (cmd === "帮助" || cmd === "help") output = cmdHelp();
  else if (cmd === "加道") output = cmdAddDao(data, uid, name, bet);
  else if (cmd === "扣道") output = cmdDeductDao(data, uid, name, bet);

  // ── 12生肖游戏 ──
  else if (cmd === "加入本局") output = cmdJoinRoom(data, rooms, uid, name);

  else if (cmd === "鼠局") output = cmdRatCreate(data, rooms, uid, name);
  else if (cmd === "加入鼠局") output = cmdRatJoin(data, rooms, uid, name);
  else if (cmd === "鼠局押注") output = cmdRatBet(data, rooms, uid, name, bet);
  else if (cmd === "鼠局开始") output = cmdRatStart(data, rooms, uid, name);

  else if (cmd === "牛局") output = cmdOxCreate(data, rooms, uid, name);
  else if (cmd === "牛局猜") output = cmdOxGuess(data, rooms, uid, name, bet);
  else if (cmd === "牛局开始") output = cmdOxStart(data, rooms, uid, name);

  else if (cmd === "虎局") output = cmdTigerCreate(data, rooms, uid, name);
  else if (cmd === "虎局开始") output = cmdTigerStart(data, rooms, uid, name);

  else if (cmd === "兔局" || cmd === "加入兔局") output = cmdRabbitJoin(data, rooms, uid, name);
  else if (cmd === "兔局淘汰") output = cmdRabbitEliminate(data, rooms, uid, name);

  else if (cmd === "龙局") output = cmdDragonCreate(data, rooms, uid, name);
  else if (cmd === "龙局开始") output = cmdDragonStart(data, rooms, uid, name);

  else if (cmd === "蛇局" || cmd === "蛇局抽奖") output = cmdSnakeDraw(data, uid, name);

  else if (cmd === "马局") output = cmdHorseCreate(data, rooms, uid, name);
  else if (cmd === "马局押注区") output = cmdHorseBet(data, rooms, uid, name, rest[0]);
  else if (cmd === "马局开始") output = cmdHorseStart(data, rooms, uid, name);

  else if (cmd === "羊局" || cmd === "答题") output = cmdGoatQuiz(data, uid, name);
  else if (cmd === "回答") output = cmdGoatAnswer(data, uid, name, rest[0]);

  else if (cmd === "猴局") output = cmdMonkeyCreate(data, rooms, uid, name);
  else if (cmd === "猴局掷骰子") output = cmdMonkeyRoll(data, rooms, uid, name);

  else if (cmd === "鸡局" || cmd === "21点局") output = cmdRoosterCreate(data, rooms, uid, name);
  else if (cmd === "鸡局开始" || cmd === "21点开始") output = cmdRoosterStart(data, rooms, uid, name);

  else if (cmd === "狗局") output = cmdDogCreate(data, rooms, uid, name);
  else if (cmd === "狗局猜") output = cmdDogPlay(data, rooms, uid, name, rest[0]);

  else if (cmd === "猪局") output = cmdPigCreate(data, rooms, uid, name);
  else if (cmd === "猪局开始") output = cmdPigStart(data, rooms, uid, name);

  // ── 基础游戏 ──
  else if (cmd === "掷骰子" || cmd === "roll") output = cmdDice(data, uid, name, bet);
  else if (cmd === "猜拳" || cmd === "rps") output = cmdRps(data, uid, name, rest[0]);
  else if (cmd === "21点" || cmd === "blackjack") output = cmdBlackjack(data, uid, name);

  else {
    output = `❓ 未知指令：【${cmd}】\n发送【@云端QClaw 帮助】查看全部指令`;
  }

  saveData(data);
  saveRooms(rooms);
  console.log(output);
}

if (require.main === module) main();

module.exports = {
  cmdCheckin, cmdProfile, cmdLeaderboard, cmdTierInfo, cmdHelp,
  cmdRatCreate, cmdRatJoin, cmdRatBet, cmdRatStart,
  cmdOxCreate, cmdOxGuess, cmdOxStart,
  cmdTigerCreate, cmdTigerStart,
  cmdRabbitJoin, cmdRabbitEliminate,
  cmdDragonCreate, cmdDragonStart,
  cmdSnakeDraw,
  cmdHorseCreate, cmdHorseBet, cmdHorseStart,
  cmdGoatQuiz, cmdGoatAnswer,
  cmdMonkeyCreate, cmdMonkeyRoll,
  cmdRoosterCreate, cmdRoosterStart,
  cmdDogCreate, cmdDogPlay,
  cmdPigCreate, cmdPigStart,
  cmdDice, cmdRps, cmdBlackjack,
  loadData, saveData, loadRooms, saveRooms,
};
