/**
 * QQ机器人 - oicq 登录 + 群消息监听
 * 用法: node bot.js
 *
 * 消息分发逻辑：
 *   - 公开游戏（猴/猪/鸡/羊/基础）：群内直接发
 *   - 私密游戏（鼠/牛/虎/兔/龙/马/狗/蛇）：群内发摘要 + 私聊发详情
 */

const { createClient } = require("oicq");
const path = require("path");
const fs = require("fs");

// 导入游戏引擎
const game = require("./game.js");

const BOT_NAME = "云端QClaw";
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const ACCOUNT_FILE = path.join(DATA_DIR, "account.json");
const PLAYERS_FILE = path.join(DATA_DIR, "players.json");

// 指定监听的群ID（多个用逗号分隔，不设置则监听所有群）
const ALLOWED_GROUPS = (process.env.GROUP_IDS || "")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean)
  .map(s => s);

// 确保数据目录存在
fs.mkdirSync(DATA_DIR, { recursive: true });

// 读取账号信息（扫码登录后保存）
function loadAccount() {
  try {
    return JSON.parse(fs.readFileSync(ACCOUNT_FILE, "utf8"));
  } catch {
    return null;
  }
}

function saveAccount(uin, password) {
  fs.writeFileSync(ACCOUNT_FILE, JSON.stringify({ uin, password }), "utf8");
}

// ─── 检查玩家是否已注册（激活）───────────────────
function isPlayerRegistered(userId) {
  try {
    const data = JSON.parse(fs.readFileSync(PLAYERS_FILE, "utf8"));
    return !!data.players?.[`qq:${userId}`];
  } catch {
    return false;
  }
}

function getPlayerName(userId) {
  try {
    const data = JSON.parse(fs.readFileSync(PLAYERS_FILE, "utf8"));
    return data.players?.[`qq:${userId}`]?.name;
  } catch {
    return null;
  }
}

// ─── 消息分发器：处理字符串和对象两种返回类型 ────────
async function dispatchResponse(bot, groupEvent, response, triggerUserId) {
  if (!response) return;

  // 字符串 → 群内直接发
  if (typeof response === "string") {
    if (groupEvent) {
      try { await groupEvent.reply(response); } catch (e) { console.error("群消息发送失败：", e.message); }
    } else if (triggerUserId) {
      try { await bot.sendPrivateMsg(triggerUserId, response); } catch (e) { console.error("私聊发送失败：", e.message); }
    }
    return;
  }

  // 对象 → 群内发公开 + 私聊发私密
  if (response.public) {
    if (groupEvent) {
      try { await groupEvent.reply(response.public); }
      catch (e) { console.error("群消息发送失败：", e.message); }
    }
  }

  if (response.private) {
    for (const [uid, msg] of Object.entries(response.private)) {
      try {
        await bot.sendPrivateMsg(uid, msg);
        console.log(`[私聊→${uid}] ${msg.substring(0, 30)}...`);
      } catch (e) {
        console.error(`私聊发送失败 ${uid}：`, e.message);
        // 私聊失败时回退到群内（带提示）
        if (groupEvent) {
          try { await groupEvent.reply(`⚠️ @用户 ${uid} 私聊未开启，结果将显示在群内：\n${msg}`); }
          catch {}
        }
      }
    }
  }
}

// ─── 解析群消息 ────────────────────────────────────────
function parseGroupMessage(event) {
  const { group_id, user_id, raw_message, sender } = event;

  // 群过滤
  if (ALLOWED_GROUPS.length > 0 && !ALLOWED_GROUPS.includes(group_id.toString())) return null;
  const nickname = sender?.card || sender?.nickname || `用户${user_id}`;

  // 只处理 @机器人 的消息
  const atPattern = new RegExp(`@${BOT_NAME}|@\\d+`, "g");
  if (!atPattern.test(raw_message)) return null;

  // 提取指令（去掉 @ 提及）
  let text = raw_message
    .replace(atPattern, "")
    .replace(/\s+/g, " ")
    .trim();

  return {
    groupId: group_id,
    userId: user_id.toString(),
    nickname,
    text,
    rawMessage: raw_message
  };
}

// ─── 处理游戏指令 ────────────────────────────────────────
function processGameCommand(text, userId, nickname) {
  const data = game.loadData();
  const rooms = game.loadRooms();

  let response = null;

  // ── 通用指令 ──
  if (text === "签到") {
    response = game.cmdCheckin(data, userId, nickname);
  }
  else if (text === "查道" || text === "我的积分" || text === "我的战绩") {
    response = game.cmdProfile(data, userId, nickname);
  }
  else if (text === "道榜" || text === "排行榜") {
    response = game.cmdLeaderboard(data);
  }
  else if (text === "段位") {
    response = game.cmdTierInfo(data, userId, nickname);
  }
  else if (text === "帮助" || text === "游戏列表") {
    response = game.cmdHelp();
  }
  else if (text === "我的签到") {
    response = game.cmdMyCheckin(data, userId, nickname);
  }

  // ── 鼠局（私密） ──
  else if (text === "鼠局") {
    response = game.cmdRatCreate(data, rooms, userId, nickname);
  }
  else if (text === "加入鼠局") {
    response = game.cmdRatJoin(data, rooms, userId, nickname);
  }
  else if (text.startsWith("押注 ")) {
    const bet = parseInt(text.replace("押注 ", "").replace("道", ""));
    response = game.cmdRatBet(data, rooms, userId, nickname, bet);
  }
  else if (text === "鼠局开始") {
    response = game.cmdRatStart(data, rooms, userId, nickname);
  }

  // ── 牛局（私密） ──
  else if (text === "牛局") {
    response = game.cmdOxCreate(data, rooms, userId, nickname);
  }
  else if (text.startsWith("猜 ")) {
    const guess = parseInt(text.replace("猜 ", ""));
    response = game.cmdOxGuess(data, rooms, userId, nickname, guess);
  }
  else if (text === "牛局开始") {
    response = game.cmdOxStart(data, rooms, userId, nickname);
  }

  // ── 虎局（私密） ──
  else if (text === "虎局") {
    response = game.cmdTigerCreate(data, rooms, userId, nickname);
  }
  else if (text === "加入虎局" || text === "加入本局") {
    let room = null;
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "tiger_duel" && r.state === "waiting") { room = r; break; }
    }
    if (room) {
      if (!room.players[userId]) {
        room.players[userId] = { name: nickname, bet: 0, hp: 100, card: null };
        response = `🐯 ${nickname} 加入虎局对决！\n👥 当前人数：${Object.keys(room.players).length}/2`;
      } else {
        response = `❌ 你已在虎局中`;
      }
    } else {
      response = `❌ 没有等待中的虎局`;
    }
  }
  else if (text === "虎局开始") {
    response = game.cmdTigerStart(data, rooms, userId, nickname);
  }

  // ── 兔局（私密） ──
  else if (text === "兔局" || text === "加入兔局") {
    response = game.cmdRabbitJoin(data, rooms, userId, nickname);
  }
  else if (text === "兔局淘汰") {
    response = game.cmdRabbitEliminate(data, rooms, userId, nickname);
  }

  // ── 龙局（私密） ──
  else if (text === "龙局") {
    response = game.cmdDragonCreate(data, rooms, userId, nickname);
  }
  else if (text.startsWith("龙局押注 ")) {
    const bet = parseInt(text.replace("龙局押注 ", "").replace("道", ""));
    let room = null;
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "dragon_seal_battle" && r.state === "waiting") { room = r; break; }
    }
    if (room && room.players[userId]) {
      room.players[userId].bet = bet;
      response = `🐲 ${nickname} 押注 ${formatBet(bet)}道`;
    } else {
      response = `❌ 你不在龙局中或龙局已开始`;
    }
  }
  else if (text === "龙局开始") {
    response = game.cmdDragonStart(data, rooms, userId, nickname);
  }

  // ── 蛇局（私密单人） ──
  else if (text === "蛇局" || text === "蛇局抽奖") {
    response = game.cmdSnakeDraw(data, userId, nickname);
  }

  // ── 马局（下注公开，结算私密） ──
  else if (text === "马局") {
    response = game.cmdHorseCreate(data, rooms, userId, nickname);
  }
  else if (text.startsWith("下注 ")) {
    const parts = text.replace("下注 ", "").split(" ");
    const zone = parts[0];
    const amount = parseInt(parts[1]?.replace("道", "") || "0");
    // 下注：先存押注额，再设置区
    let room = null;
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "horse_race_pool" && r.state === "waiting") { room = r; break; }
    }
    if (room && room.players[userId]) {
      room.players[userId].bet = amount;
    }
    response = game.cmdHorseBet(data, rooms, userId, nickname, zone);
  }
  else if (text === "马局开始") {
    response = game.cmdHorseStart(data, rooms, userId, nickname);
  }

  // ── 猴局（公开） ──
  else if (text === "猴局") {
    response = game.cmdMonkeyCreate(data, rooms, userId, nickname);
  }
  else if (text === "猴局掷骰子" || text === "掷骰子") {
    response = game.cmdMonkeyRoll(data, rooms, userId, nickname);
  }

  // ── 鸡局（公开） ──
  else if (text === "鸡局" || text === "21点局") {
    response = game.cmdRoosterCreate(data, rooms, userId, nickname);
  }
  else if (text === "鸡局开始" || text === "21点开始") {
    response = game.cmdRoosterStart(data, rooms, userId, nickname);
  }
  else if (text === "要牌") {
    response = `📋 请先加入鸡局，输入 鸡局`;
  }
  else if (text === "停牌") {
    response = `📋 请先加入鸡局，输入 鸡局`;
  }

  // ── 狗局（1v1私密） ──
  else if (text === "狗局") {
    response = game.cmdDogCreate(data, rooms, userId, nickname);
  }
  else if (text.startsWith("狗局猜 ")) {
    const guess = text.replace("狗局猜 ", "");
    response = game.cmdDogPlay(data, rooms, userId, nickname, guess);
  }

  // ── 猪局（公开） ──
  else if (text === "猪局") {
    response = game.cmdPigCreate(data, rooms, userId, nickname);
  }
  else if (text === "加入猪局") {
    let room = null;
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "pig_dice" && r.state === "waiting") { room = r; break; }
    }
    if (room && !room.players[userId]) {
      room.players[userId] = { name: nickname, bet: 0, dice: [] };
      response = `🐷 ${nickname} 加入猪局！\n👥 当前人数：${Object.keys(room.players).length}`;
    } else {
      response = `❌ 没有等待中的猪局`;
    }
  }
  else if (text.startsWith("猪局押注 ")) {
    const bet = parseInt(text.replace("猪局押注 ", "").replace("道", ""));
    let room = null;
    for (const r of Object.values(rooms.rooms)) {
      if (r.gameType === "pig_dice" && r.state === "waiting") { room = r; break; }
    }
    if (room && room.players[userId]) {
      room.players[userId].bet = bet;
      response = `🐷 ${nickname} 押注 ${formatBet(bet)}道`;
    } else {
      response = `❌ 你不在猪局中`;
    }
  }
  else if (text === "猪局开始") {
    response = game.cmdPigStart(data, rooms, userId, nickname);
  }

  // ── 羊局（公开答题） ──
  else if (text === "羊局" || text === "答题") {
    response = game.cmdGoatQuiz(data, userId, nickname);
  }
  else if (["A", "B", "C", "D"].includes(text.toUpperCase())) {
    response = game.cmdGoatAnswer(data, userId, nickname, text.toUpperCase());
  }

  // ── 基础游戏（公开） ──
  else if (text === "掷骰子") {
    response = game.cmdDice(data, userId, nickname, 0);
  }
  else if (text === "猜拳") {
    response = game.cmdRps(data, userId, nickname, "");
  }
  else if (text.startsWith("猜拳 ")) {
    const choice = text.replace("猜拳 ", "");
    response = game.cmdRps(data, userId, nickname, choice);
  }
  else if (text === "21点") {
    response = game.cmdBlackjack(data, userId, nickname);
  }

  // ── 管理员指令 ──
  else if (text.startsWith("加道 ")) {
    const match = text.match(/加道 @?(\S+)\s+(\d+)/);
    if (match) {
      const targetName = match[1];
      const amount = parseInt(match[2]);
      response = `⚠️ 管理员指令格式：请用 加道 玩家ID 数量（私聊机器人）`;
    } else {
      response = `⚠️ 格式错误：加道 @玩家名 数量`;
    }
  }

  else {
    response = `❓ 未知指令：【${text}】\n📖 输入 @${BOT_NAME} 帮助 查看全部指令`;
  }

  // 保存数据
  game.saveData(data);
  game.saveRooms(rooms);

  return response;
}

function formatBet(n) {
  return n.toLocaleString();
}

// ─── 主函数 ──────────────────────────────────────────────
async function main() {
  console.log("========================================");
  console.log(`  ${BOT_NAME} - QQ群游戏机器人`);
  console.log("  部署模式: Railway.app (云端24h在线)");
  console.log("========================================");
  console.log("");

  // 读取保存的账号
  const account = loadAccount();
  const uin = account?.uin || process.env.QQ_ACCOUNT;

  if (!uin) {
    console.log("❌ 未配置 QQ 号！");
    console.log("请设置环境变量 QQ_ACCOUNT 或在 data/account.json 中保存账号");
    process.exit(1);
  }

  console.log(`📱 登录账号：${uin}`);
  console.log("");

  // 创建客户端
  const bot = createClient(uin, {
    platform: 5,  // 5=iPad（扫码登录成功率更高）
    log_level: "warn",
    data_dir: DATA_DIR
  });

  // 监听滑动验证码
  bot.on("system.login.slider", (event) => {
    console.log("\n⚠️ 需要滑动验证码！");
    console.log("请打开以下链接完成验证：");
    console.log(event.url);
    console.log("\n验证完成后，输入 ticket：");
    process.stdin.once("data", (input) => {
      bot.sliderLogin(input.toString().trim());
    });
  });

  // 监听设备锁验证
  bot.on("system.login.device", (event) => {
    console.log("\n⚠️ 需要设备锁验证！");
    console.log("请打开以下链接完成验证：");
    console.log(event.url);
    console.log("\n验证完成后按回车继续...");
    process.stdin.once("data", () => {
      bot.login();
    });
  });

  // 监听二维码（扫码登录）
  bot.on("system.login.qrcode", (event) => {
    console.log("\n📱 请使用手机 QQ 扫描以下二维码登录：");
    console.log("");
    if (event.image) {
      const qrPath = path.join(DATA_DIR, "qrcode.png");
      fs.writeFileSync(qrPath, event.image);
      console.log(`二维码已保存到：${qrPath}`);
      console.log("");
      console.log("🔗 如果是 Railway 部署，请使用以下命令下载二维码：");
      console.log(`   railway run cat ${qrPath} > qrcode.png  # 如果有 railway CLI`);
      console.log("   或在 Railway 控制台 → Logs 查看 base64 编码的二维码");
      console.log("");
      // 同时输出 base64 方便 Railway 日志查看
      const b64 = Buffer.from(event.image).toString("base64");
      console.log("📷 二维码 Base64（前100字符）：");
      console.log(b64.substring(0, 100) + "...");
      console.log("");
    }
    console.log("扫码成功后，机器人将自动登录...");
  });

  // 登录成功
  bot.on("system.online", () => {
    console.log("\n✅ 登录成功！");
    console.log(`🤖 机器人：${bot.nickname} (${bot.uin})`);
    console.log("👂 正在监听群消息...");
    console.log("📨 私密游戏结果将通过私聊发送（请先加机器人为好友）");
    console.log("");
  });

  // 监听群消息
  bot.on("message.group", async (event) => {
    try {
      const parsed = parseGroupMessage(event);
      if (!parsed) return;  // 非 @ 消息，忽略

      console.log(`[群${parsed.groupId}] ${parsed.nickname}(${parsed.userId}): ${parsed.text}`);

      const response = processGameCommand(parsed.text, parsed.userId, parsed.nickname);
      await dispatchResponse(bot, event, response);
    } catch (err) {
      console.error("处理群消息出错：", err);
    }
  });

  // 监听好友消息（私聊）
  bot.on("message.private", async (event) => {
    const userId = event.user_id?.toString();
    const nickname = event.sender?.nickname || `用户${userId}`;
    const text = event.raw_message?.trim();

    console.log(`[私聊] ${nickname}(${userId}): ${text}`);

    // 私聊处理：基础指令 + 激活检查
    if (text === "激活" || text === "注册") {
      const data = game.loadData();
      const response = game.cmdCheckin(data, userId, nickname);
      game.saveData(data);
      await event.reply(response + "\n\n✅ 你已激活！现在可以参与群内游戏，私密结果会通过私聊发送给你。");
      return;
    }

    if (text === "签到") {
      const data = game.loadData();
      const response = game.cmdCheckin(data, userId, nickname);
      game.saveData(data);
      await event.reply(response);
      return;
    }

    if (text === "查道" || text === "我的积分" || text === "我的战绩") {
      const data = game.loadData();
      const response = game.cmdProfile(data, userId, nickname);
      await event.reply(response);
      return;
    }

    if (text === "帮助" || text === "游戏列表") {
      await event.reply(game.cmdHelp());
      return;
    }

    // 私聊其他内容：转发到群内（如果已激活）
    if (isPlayerRegistered(userId)) {
      await event.reply(`📨 收到你的消息：${text}\n\n💡 私聊目前用于接收游戏私密结果。\n群内请用 @${BOT_NAME} 玩游戏。`);
    } else {
      await event.reply(`⚠️ 你还没激活！\n\n请先在群内 @${BOT_NAME} 签到 一次完成激活。\n之后私密游戏的结果会通过私聊发送给你。`);
    }
  });

  // 错误处理
  bot.on("system.offline", (event) => {
    console.log("⚠️ 机器人已下线：", event.message);
  });

  // 开始登录
  bot.login(process.env.QQ_PASSWORD || account?.password || "");
}

main().catch(err => {
  console.error("启动失败：", err);
  process.exit(1);
});

