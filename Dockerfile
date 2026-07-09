FROM node:18-alpine

WORKDIR /app

# 安装依赖
COPY package.json ./
RUN npm install --production

# 复制代码
COPY . .

# 创建数据目录（游戏存储用）
RUN mkdir -p /app/data

# 暴露端口
EXPOSE 3000

# 启动机器人 (QQ开放平台版)
CMD ["node", "bot-qqopen.js"]
