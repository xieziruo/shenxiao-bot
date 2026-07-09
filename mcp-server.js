#!/usr/bin/env node
/**
 * MCP Server for QClaw QQ Channel Game Bot
 * 通过 MCP 协议与 QClaw 通信，处理 QQ 频道游戏消息
 */

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { execSync } = require('child_process');
const path = require('path');

const GAME_DIR = __dirname;
const GAME_JS = path.join(GAME_DIR, 'game.js');

// 处理游戏消息
function processGameMessage(content, userId, nickname) {
  // 清理消息
  let cmd = content.trim()
    .replace(/@\S+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 提取押注金额
  let bet = 0;
  const betMatch = cmd.match(/(\d+)道/);
  if (betMatch) bet = parseInt(betMatch[1]);

  try {
    const result = execSync(`node "${GAME_JS}" "${cmd}" "${nickname}" ${bet}`, {
      cwd: GAME_DIR,
      encoding: 'utf8',
      timeout: 5000,
    });
    return result.trim();
  } catch (err) {
    console.error('游戏引擎错误:', err.message);
    return '❌ 游戏引擎出错，请稍后重试';
  }
}

// 判断是否是游戏指令
function isGameCommand(text) {
  const gameCmds = [
    '签到', '查道', '我的积分', '我的战绩', '道榜', '排行榜', '段位', '帮助',
    '鼠局', '牛局', '虎局', '兔局', '龙局', '蛇局', '马局', '羊局', '猴局', '鸡局', '狗局', '猪局',
    '掷骰子', '猜拳', '比大小', '21点', '老虎机', '猜数字', '抽鬼牌', '轮盘', '牛牛',
    '加入', '开始', '结束'
  ];
  
  const cmd = text.trim().replace(/@\S+\s*/g, '').trim();
  return gameCmds.some(c => cmd.startsWith(c));
}

// 创建 MCP Server
const server = new Server(
  {
    name: 'shenxiao-game-bot',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// 注册工具
server.setRequestHandler('tools/list', async () => {
  return {
    tools: [
      {
        name: 'handle_qq_message',
        description: '处理QQ频道游戏消息',
        inputSchema: {
          type: 'object',
          properties: {
            content: { type: 'string', description: '消息内容' },
            user_id: { type: 'string', description: '用户ID' },
            nickname: { type: 'string', description: '用户昵称' },
            channel_id: { type: 'string', description: '频道ID' }
          },
          required: ['content', 'user_id', 'nickname']
        }
      }
    ]
  };
});

// 处理工具调用
server.setRequestHandler('tools/call', async (request) => {
  if (request.params.name === 'handle_qq_message') {
    const { content, user_id, nickname, channel_id } = request.params.arguments;
    
    // 只处理指定频道的消息
    if (channel_id && channel_id !== 'pd21664958') {
      return { content: [{ type: 'text', text: '' }] };
    }
    
    // 只处理游戏指令
    if (!isGameCommand(content)) {
      return { content: [{ type: 'text', text: '' }] };
    }
    
    const reply = processGameMessage(content, user_id, nickname);
    return { content: [{ type: 'text', text: reply }] };
  }
  
  throw new Error(`未知工具: ${request.params.name}`);
});

// 启动服务器
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('🎮 生肖游戏 MCP Server 已启动');
}

main().catch(console.error);
