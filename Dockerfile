FROM node:18-alpine

WORKDIR /app

# 安装依赖
COPY package.json ./
RUN npm install --production

# 复制代码
COPY . .

# 创建数据目录
RUN mkdir -p /app/data

# 暴露端口（健康检查用）
EXPOSE 3000

# 启动机器人
CMD ["node", "bot.js"]
