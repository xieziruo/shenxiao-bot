#!/usr/bin/env node
/**
 * QClaw QQ频道游戏桥接器
 * 接收 QClaw 消息，转发给 game.js 处理
 */

const { execSync } = require('child_process');
const path = require('path');

const GAME_DIR = __dirname;
const GAME_JS = path.join(GAME_DIR, 'game.js');

// 处理消息
function processMessage(text, userId, nickname) {
  // 清理消息
  let cmd = text.trim()
    .replace(/@\S+\s*/g, '')  // 去掉@提及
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

// MCP 工具定义
const TOOLS = {
  handle_qq_message: {
    description: '处理QQ频道游戏消息',
    parameters: {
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
};

// 主入口
async function main() {
  const args = process.argv.slice(2);
  
  // 检查是否是 MCP 调用
  if (args[0] === '--mcp') {
    // MCP 模式：读取 stdin 的 JSON-RPC 请求
    const chunks = [];
    process.stdin.on('data', chunk => chunks.push(chunk));
    process.stdin.on('end', () => {
      const input = Buffer.concat(chunks).toString();
      try {
        const req = JSON.parse(input);
        
        if (req.method === 'tools/list') {
          console.log(JSON.stringify({
            jsonrpc: '2.0',
            id: req.id,
            result: { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, ...t })) }
          }));
        } else if (req.method === 'tools/call') {
          const { name, arguments: args } = req.params;
          if (name === 'handle_qq_message') {
            const { content, user_id, nickname, channel_id } = args;
            
            // 只处理指定频道的消息
            if (channel_id && channel_id !== 'pd21664958') {
              console.log(JSON.stringify({
                jsonrpc: '2.0',
                id: req.id,
                result: { content: [{ type: 'text', text: '' }] }
              }));
              return;
            }
            
            // 只处理游戏指令
            if (!isGameCommand(content)) {
              console.log(JSON.stringify({
                jsonrpc: '2.0',
                id: req.id,
                result: { content: [{ type: 'text', text: '' }] }
              }));
              return;
            }
            
            const reply = processMessage(content, user_id, nickname);
            console.log(JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result: { content: [{ type: 'text', text: reply }] }
            }));
          }
        }
      } catch (err) {
        console.error('MCP 错误:', err);
        process.exit(1);
      }
    });
    return;
  }
  
  // 直接调用模式
  const [text, userId, nickname] = args;
  if (!text) {
    console.log('用法: node qclaw-bridge.js "<消息>" "<用户ID>" "<昵称>"');
    console.log('   或: node qclaw-bridge.js --mcp  (MCP 模式)');
    process.exit(1);
  }
  
  const result = processMessage(text, userId || 'unknown', nickname || '玩家');
  console.log(result);
}

main().catch(console.error);
