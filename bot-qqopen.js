/**
 * QClaw游戏机器人 — QQ开放平台版
 * 
 * 使用QQ开放平台WebSocket协议，适配频道机器人
 * 支持：
 *   - 频道内 @回复
 *   - 私聊发送（游戏私密结果）
 *   - 管理员加道/扣道（环境变量 ADMIN_UID）
 *
 * 环境变量:
 *   APP_ID      - QQ开放平台的AppID (必填)
 *   APP_SECRET  - QQ开放平台的AppSecret (必填)
 *   ADMIN_UID   - 管理员QQ频道UID（可加道/扣道）
 *   PORT        - 健康检查端口 (默认3000)
 */

const WebSocket = require('ws');
const axios = require('axios');
const express = require('express');
const { execSync } = require('child_process');
const path = require('path');

const GAME_DIR = __dirname;
const APP_ID = process.env.APP_ID;
const APP_SECRET = process.env.APP_SECRET;
const ADMIN_UID = process.env.ADMIN_UID;
const PORT = process.env.PORT || 3000;

// ─── 需要私密回复的游戏 ──────────────────────────────
const PRIVATE_GAMES = ['蛇局', '蛇局抽奖'];

// ─── Bot Token ────────────────────────────────────────
function getBotToken() {
  return `Bot ${APP_ID}.${APP_SECRET}`;
}

// ─── DM通道缓存（避免频繁创建） ─────────────────────
const dmChannelCache = new Map(); // userId -> { guild_id, channel_id }

// ─── 发送私信 ──────────────────────────────────────────
async function sendDirectMessage(userId, sourceGuildId, content) {
  // 检查缓存
  if (dmChannelCache.has(userId)) {
    const dm = dmChannelCache.get(userId);
    try {
      await axios.post(
        `https://api.sgroup.qq.com/channels/${dm.channel_id}/messages`,
        { content, msg_type: 0 },
        { headers: { Authorization: getBotToken() } }
      );
      console.log(`[私信→${userId}] OK (from cache)`);
      return true;
    } catch (e) {
      // 缓存失效，清除后重建
      dmChannelCache.delete(userId);
    }
  }

  // 创建新的私信通道
  try {
    const dmRes = await axios.post(
      'https://api.sgroup.qq.com/users/@me/dms',
      { recipient_id: userId, source_guild_id: sourceGuildId },
      { headers: { Authorization: getBotToken() } }
    );
    const dmGuildId = dmRes.data.guild_id;
    const dmChannelId = dmRes.data.channel_id;

    // 缓存
    dmChannelCache.set(userId, { guild_id: dmGuildId, channel_id: dmChannelId });

    // 发送消息
    await axios.post(
      `https://api.sgroup.qq.com/channels/${dmChannelId}/messages`,
      { content, msg_type: 0 },
      { headers: { Authorization: getBotToken() } }
    );
    console.log(`[私信→${userId}] OK (new channel)`);
    return true;
  } catch (err) {
    console.error(`[私信→${userId} 失败]`, err.response?.status, err.response?.data?.message || err.message);
    return false;
  }
}

// ─── 游戏指令处理 ────────────────────────────────────
function processGameCommand(text, userId, nickname, guildId) {
  // 提取纯指令（去掉@提及）
  let cmd = text
    .replace(/<@!\d+>/g, '')
    .replace(/<@\d+>/g, '')
    .replace(/@\S+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 提取押注数字
  let bet = 0;
  const betMatch = cmd.match(/(\d+)道/);
  if (betMatch) bet = parseInt(betMatch[1]);

  // 管理员指令校验
  if (cmd.startsWith('加道') || cmd.startsWith('扣道')) {
    if (!ADMIN_UID) {
      return '❌ 未设置管理员，加道/扣道功能不可用\n请在 Railway 环境变量中添加 ADMIN_UID=你的频道用户ID';
    }
    if (userId !== ADMIN_UID) {
      return '❌ 只有管理员才能使用加道/扣道';
    }
  }

  // 调用游戏引擎
  try {
    const result = execSync(
      `node "${path.join(GAME_DIR, 'game.js')}" "${cmd}" "${nickname || userId}" ${bet}`,
      { cwd: GAME_DIR, encoding: 'utf8', timeout: 5000 }
    );
    return result.trim();
  } catch (err) {
    console.error('[游戏引擎错误]', err.message);
    return '❌ 游戏引擎出错，请稍后重试';
  }
}

// ─── 判断是否游戏指令 ────────────────────────────────
const VALID_CMDS = ['签到', '查道', '我的积分', '我的战绩', '道榜', '排行榜', '段位', '帮助',
  '鼠局', '牛局', '虎局', '兔局', '龙局', '蛇局', '马局', '羊局', '猴局', '鸡局', '狗局', '猪局',
  '掷骰子', '猜拳', '21点', '加入本局', '加入鼠局', '加入牛局', '加入虎局', '加入兔局',
  '加入龙局', '加入马局', '加入猴局', '加入鸡局', '加入狗局', '加入猪局', '比大小', '老虎机',
  '猜数字', '抽鬼牌', '轮盘', '大富翁', '牛牛', '加道', '扣道'];

function isGameCmd(text) {
  return VALID_CMDS.some(cmd => text.startsWith(cmd));
}

// ─── QQ开放平台 WebSocket ─────────────────────────────
let ws = null;
let heartbeatInterval = null;
let reconnectTimer = null;
let seq = 0;
let sessionId = null;

const INTENTS = {
  GUILDS: 1 << 0,
  GUILD_MEMBERS: 1 << 1,
  GUILD_MESSAGES: 1 << 9,
  DIRECT_MESSAGE: 1 << 12,
  INTERACTION: 1 << 26,
  MESSAGE_AUDIT: 1 << 27,
  FORUMS_EVENT: 1 << 28,
  AUDIO_ACTION: 1 << 29,
  AT_MESSAGES: 1 << 30
};

async function connectWebSocket() {
  try {
    console.log('[Bot] 获取WebSocket网关...');
    const gatewayRes = await axios.get('https://api.sgroup.qq.com/gateway', {
      headers: { Authorization: getBotToken() }
    });
    const wsUrl = gatewayRes.data.url;
    console.log(`[Bot] 网关地址: ${wsUrl}`);

    ws = new WebSocket(wsUrl);

    ws.on('open', () => {
      console.log('[WebSocket] 已连接');
    });

    ws.on('message', (data) => {
      try {
        handleWSMessage(JSON.parse(data.toString()));
      } catch (e) {
        console.error('[WebSocket] 消息解析失败:', e.message);
      }
    });

    ws.on('close', (code, reason) => {
      console.log(`[WebSocket] 断开 code=${code} reason=${reason || '无'}`);
      clearInterval(heartbeatInterval);
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWebSocket, 5000);
    });

    ws.on('error', (err) => {
      console.error('[WebSocket] 错误:', err.message);
      ws.close();
    });

  } catch (err) {
    console.error('[连接失败]', err.response?.status, err.response?.data || err.message);
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connectWebSocket, 10000);
  }
}

function handleWSMessage(msg) {
  const { op, d, t, s } = msg;
  if (s) seq = s;

  switch (op) {
    case 0: handleEvent(t, d); break;
    case 7: console.log('[WebSocket] 要求重连'); ws.close(); break;
    case 9:
      console.log('[WebSocket] Session无效，重新识别');
      clearInterval(heartbeatInterval);
      identify();
      break;
    case 10:
      console.log('[WebSocket] Hello收到，开始心跳');
      const heartbeat_interval = d.heartbeat_interval;
      clearInterval(heartbeatInterval);
      heartbeatInterval = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ op: 1, d: seq }));
        }
      }, heartbeat_interval);
      identify();
      break;
    case 11: break;
  }
}

function identify() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({
    op: 2,
    d: {
      token: getBotToken(),
      intents: INTENTS.AT_MESSAGES,
      shard: [0, 1],
      properties: { $os: 'linux', $browser: 'qclaw_game_bot', $device: 'railway' }
    }
  }));
  console.log('[Bot] 已发送身份识别');
}

function handleEvent(t, d) {
  switch (t) {
    case 'READY':
      sessionId = d.session_id;
      console.log(`[Bot] 已就绪! session_id=${sessionId}`);
      console.log(`[Bot] Bot用户: ${d.user?.username}`);
      break;
    case 'RESUMED':
      console.log('[Bot] 已恢复连接');
      break;
    case 'AT_MESSAGE_CREATE':
      handleAtMessage(d);
      break;
  }
}

// ─── @消息处理 ───────────────────────────────────────
async function handleAtMessage(d) {
  const { content, author, channel_id, guild_id, id: msgId } = d;
  if (!content || !author) return;
  if (author.bot) return;

  const userId = author.id;
  const nickname = author.username || `用户${userId}`;

  // 去掉@占位符
  const cleanText = content
    .replace(/<@!\d+>/g, '')
    .replace(/<@\d+>/g, '')
    .trim();

  if (!cleanText) return;

  console.log(`[消息] ${nickname}(${userId}): ${cleanText}`);

  // 非游戏指令，忽略
  if (!isGameCmd(cleanText)) return;

  // 处理游戏指令
  const reply = processGameCommand(cleanText, userId, nickname, guild_id);
  if (!reply) return;

  // 判断是否需要私密回复
  const needsPrivate = PRIVATE_GAMES.some(g => cleanText.startsWith(g));

  if (needsPrivate) {
    // 先尝试私信
    const dmSent = await sendDirectMessage(userId, guild_id, reply);
    if (dmSent) {
      // 私信成功 → 频道里只回一句
      await sendMessage(channel_id, `📨 ${nickname}，游戏结果已私信发送给你`, msgId);
    } else {
      // 私信失败 → 频道里显示结果
      await sendMessage(channel_id, `⚠️ 无法私信你，结果展示如下：\n${reply}`, msgId);
    }
  } else {
    // 公开回复 → 频道里直接回
    await sendMessage(channel_id, reply, msgId);
  }
}

// ─── 发送频道消息 ─────────────────────────────────────
async function sendMessage(channelId, content, replyId = null) {
  try {
    const body = { content };
    if (replyId) body.msg_id = replyId;
    await axios.post(
      `https://api.sgroup.qq.com/channels/${channelId}/messages`,
      body,
      { headers: { Authorization: getBotToken() } }
    );
    console.log(`[发送] 到 ${channelId}: ${content.substring(0, 30)}...`);
  } catch (err) {
    console.error('[发送失败]', err.response?.status, JSON.stringify(err.response?.data || err.message));
  }
}

// ─── Health Check ─────────────────────────────────────
const app = express();
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    appid: APP_ID || '未设置',
    admin_uid: ADMIN_UID || '未设置',
    ws_connected: ws?.readyState === WebSocket.OPEN ? '是' : '否',
    session_id: sessionId,
    dm_cache: dmChannelCache.size,
    uptime: process.uptime().toFixed(0) + 's'
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 QClaw游戏机器人 [QQ开放平台版]`);
  console.log(`🌐 端口: ${PORT}`);
  console.log(`🤖 AppID: ${APP_ID || '未设置'}`);
  console.log(`🔐 管理员: ${ADMIN_UID ? '已设置' : '未设置（加道/扣道不可用）'}`);
});

// ─── 启动 ────────────────────────────────────────────
if (!APP_ID || !APP_SECRET) {
  console.error('❌ 请设置环境变量 APP_ID 和 APP_SECRET');
  process.exit(1);
}

console.log('[Bot] 启动中...');
connectWebSocket();

// ─── 优雅退出 ────────────────────────────────────────
process.on('SIGTERM', () => {
  clearInterval(heartbeatInterval);
  clearTimeout(reconnectTimer);
  if (ws) ws.close();
  process.exit(0);
});
