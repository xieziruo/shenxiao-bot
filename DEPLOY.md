# 生肖游戏机器人 - Railway 部署指南

## 快速部署

### 1. 在 Railway 创建项目
- 登录 https://railway.app
- 点击 "New Project" → "Deploy from GitHub repo"
- 选择 `xieziruo/shenxiao-bot`

### 2. 配置环境变量
在项目 Settings → Variables 中添加：

```
APP_ID=1905025331
APP_SECRET=xEVn5Oh1Mh3Pm9XvKj9Z0dHwcJ0iRBwh
PORT=3000
ADMIN_UID=u_10
CHANNEL_ID=pd21664958
```

### 3. 启动服务
保存变量后，Railway 会自动部署。

### 4. 获取 Webhook URL
部署完成后，在 Railway 面板找到域名，例如：
`https://shenxiao-bot.up.railway.app`

Webhook 地址就是：`https://shenxiao-bot.up.railway.app/webhook`

### 5. 配置 QQ 开放平台
在 https://q.qq.com/bot → 生肖游戏 → 消息回调设置：
- 回调地址：`https://你的域名/webhook`
- 点击验证

### 6. 邀请机器人进频道
在 QQ 频道「十日游戏频道」中：
- 右键频道 → 频道管理 → 机器人
- 邀请「生肖游戏」机器人

### 7. 测试
在频道里 @生肖游戏 发「签到」测试！

---

## 文件说明

- `game.js` - 游戏引擎核心
- `server.js` - HTTP Webhook 服务器
- `qclaw-bridge.js` - QClaw 消息桥接器
- `mcp-server.js` - MCP 协议服务器

## 游戏指令

- `签到` - 每日签到领道币
- `查道` - 查看自己的道币
- `道榜` - 查看排行榜
- `段位` - 查看段位信息
- `鼠局 10道` - 创建生肖对局
- `加入鼠局` - 加入对局
- `掷骰子 10道` - 玩掷骰子
- `猜拳 10道` - 玩猜拳
- `21点 10道` - 玩21点
- `帮助` - 查看所有指令
