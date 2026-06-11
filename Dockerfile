# ============================================
# AI BI Dashboard - 多阶段构建 Dockerfile
#
# Stage 1: 构建前端（React + Vite）
# Stage 2: 生产镜像（Express + 静态前端）
#
# 基础镜像: node:18-alpine（轻量级，约 50MB）
# 最终镜像大小: ~200MB
# ============================================

# --------------------------------------------
# Stage 1: 构建前端
# --------------------------------------------
FROM node:18-alpine AS frontend-builder

WORKDIR /build/frontend

# 先复制 package 文件，利用 Docker 缓存层加速构建
COPY frontend/package.json frontend/package-lock.json ./

# 安装前端依赖
RUN npm ci

# 复制前端源码
COPY frontend/ ./

# 构建前端（TypeScript 编译 + Vite 打包）
RUN npm run build

# --------------------------------------------
# Stage 2: 生产镜像
# --------------------------------------------
FROM node:18-alpine AS production

# 安装 sqlite3 编译依赖（Alpine Python 3.12 需 py3-setuptools 提供 distutils，供 node-gyp 使用）
RUN sed -i 's/dl-cdn.alpinelinux.org/mirrors.aliyun.com/g' /etc/apk/repositories \
    && apk add --no-cache python3 py3-setuptools make g++

WORKDIR /app

# 先复制后端 package 文件，利用缓存层
COPY backend/package.json backend/package-lock.json ./backend/

# 安装后端生产依赖（不含 devDependencies）
RUN cd backend && npm ci --omit=dev

# 复制后端源码
COPY backend/ ./backend/

# 从 Stage 1 复制前端构建产物到后端期望的位置
# server.js 中: path.join(__dirname, '..', 'frontend', 'dist')
COPY --from=frontend-builder /build/frontend/dist ./frontend/dist

# 复制入口脚本
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

# 创建数据库目录（数据卷挂载点）
RUN mkdir -p /app/backend/database

# 环境变量默认值
ENV PORT=3001
ENV NODE_ENV=production

# 暴露服务端口
EXPOSE 3001

# 健康检查
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:${PORT}/api/health || exit 1

# 使用入口脚本启动（自动初始化数据库）
ENTRYPOINT ["/app/docker-entrypoint.sh"]
