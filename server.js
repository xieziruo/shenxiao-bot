/**
 * QQ机器人消息桥接器
 * 将QQ开放平台webhook接收的消息，转发给game.js处理
 *
 * 用法: node server.js
 * 需要先安装依赖: npm install express body-parser
 */

const express = require("express");
const { execSync } = require("child_process");
const path = require("path");
const fs = require("fs");

const app = express();
app.use(express.json());

const GAME_DIR = __dirname;

// ─── 处理QQ消息 ────────────────────────────────────────
function processQQMessage(msg) {
  // msg 格式由QQ开放平台定义，这里做简化解析
  const content = msg.content || msg.message || "";
  const userId = msg.user_id || msg.sender?.id || "unknown";
  const groupId = msg.group_id || "";
  const nickname = msg.sender?.nickname || msg.card || `用户${userId}`;

  // 去掉@机器人前缀（如果webhook已去掉则跳过）
  let text = content.trim();

  // 匹配指令：签到、查道、鼠局 等
  const match = text.match(/^(签到|查道|我的积分|我的战绩|道榜|排行榜|段位|帮助|鼠局|牛局|虎局|兔局|龙局|蛇局|马局|羊局|猴局|鸡局|狗局|猪局|掷骰子|猜拳|21点|加入本局|加入鼠局|加入牛局|加入虎局|加入兔局|加入龙局|加入马局|加入猴局|加入鸡局|加入狗局|加入猪局)/);
  if (!match) return null; // 非游戏指令，不处理

  // 提取押注金额
  let bet = 0;
  const betMatch = text.match(/(\d+)道/);
  if (betMatch) bet = parseInt(betMatch[1]);

  // 构造CLI命令
  const cmd = text
    .replace(/@\S+\s*/g, "")  // 去掉@提及
    .replace(/\s+/g, " ")
    .trim();

  try {
    const result = execSync(`node "${path.join(GAME_DIR, "game.js")}" "${cmd}" "${nickname}" ${bet}`, {
      cwd: GAME_DIR,
      encoding: "utf8",
      timeout: 5000,
    });
    return result.trim();
  } catch (err) {
    return "❌ 游戏引擎出错，请稍后重试";
  }
}

// ─── QQ开放平台 Webhook 端点 ─────────────────────────
app.post("/webhook", (req, res) => {
  const msg = req.body;

  // 只处理群聊消息
  if (!msg.group_id) {
    return res.json({ reply: "" });
  }

  // 过滤非@消息
  const content = msg.content || msg.message || "";
  if (!content.includes("@") && !content.match(/^(签到|查道|道榜|段位|帮助|鼠局|牛局|虎局|兔局|龙局|蛇局|马局|羊局|猴局|鸡局|狗局|猪局|掷骰子|猜拳|21点|加入)/)) {
    return res.json({ reply: "" });
  }

  const reply = processQQMessage(msg);
  if (reply) {
    res.json({ reply });
  } else {
    res.json({ reply: "" });
  }
});

// ─── 管理员手动操作端点 ──────────────────────────────
app.get("/admin/:action", (req, res) => {
  const { action } = req.params;
  const { uid, amount } = req.query;
  if (!uid) return res.json({ error: "缺少uid参数" });

  try {
    const result = execSync(`node "${path.join(GAME_DIR, "game.js")}" "${action}" "${uid}" ${amount || 0}`, {
      cwd: GAME_DIR,
      encoding: "utf8",
      timeout: 5000,
    });
    res.json({ success: true, result: result.trim() });
  } catch (err) {
    res.json({ error: err.message });
  }
});

// ─── 健康检查 ────────────────────────────────────────
app.get("/health", (req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🎮 云端QClaw游戏机器人已启动`);
  console.log(`📡 端口：${PORT}`);
  console.log(`🌐 Webhook地址：https://你的域名/webhook`);
  console.log(`📋 管理面板：https://你的域名/admin/签到?uid=xxx&amount=10`);
});
