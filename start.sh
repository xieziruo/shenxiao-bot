#!/bin/bash
echo "========================================"
echo "  云端QClaw 游戏机器人 - 启动脚本"
echo "========================================"

# 检查Node.js
if ! command -v node &> /dev/null; then
    echo "[错误] 未检测到Node.js，请先安装！"
    echo "下载地址：https://nodejs.org"
    exit 1
fi

# 安装依赖（首次运行）
if [ ! -d "node_modules" ]; then
    echo "[首次运行] 正在安装依赖..."
    npm install
fi

# 启动服务
echo "[启动] 游戏机器人运行中..."
echo "[提示] 保持此终端不要关闭！"
echo ""
node server.js
