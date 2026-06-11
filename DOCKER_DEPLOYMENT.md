# Docker 一键部署指南

> 在 Ubuntu 20.04 LTS 系统上使用 Docker 快速部署 AI BI Dashboard

---

## 目录

- [系统要求](#系统要求)
- [方式一：一键部署（推荐）](#方式一一键部署推荐)
- [方式二：手动部署](#方式二手动部署)
- [环境变量说明](#环境变量说明)
- [数据持久化](#数据持久化)
- [常用运维命令](#常用运维命令)
- [更新部署](#更新部署)
- [常见问题排查](#常见问题排查)
- [架构说明](#架构说明)

---

## 系统要求

| 项目 | 最低要求 |
|------|---------|
| 操作系统 | Ubuntu 20.04 LTS（已验证 20.04.6 focal） |
| GLIBC | 2.31+（`ldd --version` 可查看） |
| Docker | 20.10+（**已安装则无需重复安装**） |
| Docker Compose | v2.0+（**已安装则无需重复安装**） |
| 内存 | 512MB+ |
| 磁盘 | 2GB+（含 Docker 镜像） |
| 网络 | 需要访问 LLM API 服务 |

**已验证部署环境示例：**

```bash
lsb_release -a
# Distributor ID: Ubuntu
# Description:    Ubuntu 20.04.6 LTS
# Release:        20.04
# Codename:       focal

ldd --version | head -1
# ldd (Ubuntu GLIBC 2.31-0ubuntu9.18) 2.31
```

---

## 方式一：一键部署（推荐）

### 1. 下载项目

```bash
git clone <repo-url>
cd ai-bi-dashboard
```

### 2. 运行部署脚本

```bash
chmod +x deploy.sh
./deploy.sh
```

脚本会自动完成以下操作：

1. **检测 Docker** — 已安装则跳过，未安装才自动安装
2. **检测 Docker Compose** — 已安装则跳过，未安装才自动安装
3. **交互式配置** — 引导你选择 LLM 服务商并填写 API Key
4. **构建镜像并启动服务**

> 若服务器上已有 Docker 和 Docker Compose，可直接执行 `./deploy.sh`，脚本会检测到现有环境并跳过安装步骤，仅进行配置与启动。

### 3. 访问应用

部署完成后打开浏览器访问：

- 本机：`http://localhost:3001`
- 局域网：`http://<服务器IP>:3001`

---

## 方式二：手动部署

> **已有 Docker 环境？** 若 `docker --version` 和 `docker compose version`（或 `docker-compose --version`）均可正常输出，可**直接跳到第 3 步「配置环境变量」**，无需重复安装 Docker。

### 1. 安装 Docker（Ubuntu 20.04，可选）

仅在未安装 Docker 时执行：

```bash
# 更新包索引
sudo apt-get update

# 安装依赖
sudo apt-get install -y \
  apt-transport-https \
  ca-certificates \
  curl \
  gnupg \
  lsb-release

# 添加 Docker 官方 GPG 密钥
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | \
  sudo gpg --dearmor -o /usr/share/keyrings/docker-archive-keyring.gpg

# 添加 Docker 仓库
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/docker-archive-keyring.gpg] https://download.docker.com/linux/ubuntu \
  $(lsb_release -cs) stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# 安装 Docker
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io

# 启动并设置开机自启
sudo systemctl start docker
sudo systemctl enable docker

# 将当前用户加入 docker 组（免 sudo）
sudo usermod -aG docker $USER

# 重新登录使 docker 组生效
```

### 2. 安装 Docker Compose（可选）

仅在未安装 Docker Compose 时执行：

```bash
sudo curl -L "https://github.com/docker/compose/releases/download/v2.24.5/docker-compose-linux-$(uname -m)" \
  -o /usr/local/bin/docker-compose

sudo chmod +x /usr/local/bin/docker-compose
```

### 3. 配置环境变量

在项目根目录创建 `.env` 文件：

```bash
cp .env.example .env
```

编辑 `.env`，填写以下内容：

```env
# LLM API 配置（必填）
OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxx

# 选择服务商（取消注释你使用的那个）
# OpenAI 官方
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini

# 通义千问
# OPENAI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
# OPENAI_MODEL=qwen-turbo

# DeepSeek
# OPENAI_BASE_URL=https://api.deepseek.com/v1
# OPENAI_MODEL=deepseek-chat

# 智谱 GLM
# OPENAI_BASE_URL=https://open.bigmodel.cn/api/paas/v4
# OPENAI_MODEL=glm-4-flash

# 服务端口
PORT=3001

# 是否加载批量测试数据（首次部署默认开启）
SEED_BULK=true
```

### 4. 构建并启动

```bash
# 构建镜像并后台启动
docker-compose up -d --build

# 查看启动日志
docker-compose logs -f
```

### 5. 验证部署

```bash
# 检查容器状态
docker-compose ps

# 健康检查
curl http://localhost:3001/api/health
```

预期返回：

```json
{"status":"ok","timestamp":"2026-06-09T..."}
```

---

## 环境变量说明

| 变量名 | 必填 | 默认值 | 说明 |
|--------|------|--------|------|
| `OPENAI_API_KEY` | **是** | — | LLM API 密钥 |
| `OPENAI_BASE_URL` | 否 | `https://api.openai.com/v1` | API 服务地址（支持 OpenAI 兼容接口） |
| `OPENAI_MODEL` | 否 | `gpt-4o-mini` | 使用的模型名称 |
| `PORT` | 否 | `3001` | 服务监听端口 |
| `SEED_BULK` | 否 | `true` | 首次启动时是否加载批量测试数据（+200 用户 + 100 产品 + 4500 订单） |

---

## 数据持久化

项目使用 SQLite 数据库，数据文件通过 **Docker Volume** 持久化存储：

```
Docker Volume: bi-dashboard-db
    ↓ 映射到
容器内路径: /app/backend/database/
```

### 数据持久化说明

| 操作 | 数据是否保留 |
|------|------------|
| `docker-compose restart` | ✅ 保留 |
| `docker-compose down` | ✅ 保留 |
| `docker-compose down -v` | ❌ 删除（`-v` 会删除 Volume） |
| 重新构建镜像 `--build` | ✅ 保留 |

### 数据库操作

```bash
# 查看数据卷
docker volume ls | grep bi-dashboard

# 重置数据库（删除并重建）
docker-compose down
docker volume rm bi-dashboard-db
docker-compose up -d

# 备份数据库
docker cp ai-bi-dashboard:/app/backend/database/bi_dashboard.db ./backup/

# 恢复数据库
docker cp ./backup/bi_dashboard.db ai-bi-dashboard:/app/backend/database/
```

---

## 常用运维命令

```bash
# 启动服务
docker-compose up -d

# 停止服务
docker-compose down

# 重启服务
docker-compose restart

# 查看运行状态
docker-compose ps

# 查看实时日志
docker-compose logs -f

# 查看最近 100 行日志
docker-compose logs --tail 100

# 进入容器
docker exec -it ai-bi-dashboard sh

# 重新构建并启动（代码更新后）
docker-compose up -d --build

# 查看资源使用
docker stats ai-bi-dashboard
```

---

## 更新部署

当代码更新后，执行以下步骤重新部署：

```bash
# 1. 拉取最新代码
git pull

# 2. 重新构建镜像并启动
docker-compose up -d --build

# 3. 查看启动日志确认正常
docker-compose logs -f
```

> 数据库数据不会因重新构建而丢失，Volume 会自动保留。

---

## 常见问题排查

### 1. 端口被占用

**症状**：启动失败，日志显示 `EADDRINUSE`

```bash
# 查看端口占用
sudo lsof -i :3001

# 解决方式一：停止占用进程
sudo kill -9 <PID>

# 解决方式二：修改端口
# 编辑 .env 文件，修改 PORT 为其他值
PORT=8080
```

### 2. 容器启动后立即退出

```bash
# 查看退出日志
docker-compose logs

# 常见原因：
# - API Key 未配置 → 编辑 .env 填写 OPENAI_API_KEY
# - 端口冲突 → 修改 PORT 环境变量
```

### 3. 前端页面无法访问

```bash
# 检查容器状态
docker-compose ps

# 确认服务正在运行
curl http://localhost:3001/api/health

# 如果 API 正常但页面空白，可能是前端构建失败
# 查看构建日志
docker-compose build --no-cache
```

### 4. 数据库查询报错

```bash
# 进入容器检查数据库
docker exec -it ai-bi-dashboard sh

# 在容器内检查数据库文件
ls -la /app/backend/database/

# 如果数据库文件不存在，重启容器会自动初始化
docker-compose restart
```

### 5. API 调用失败（LLM 相关）

```bash
# 检查环境变量是否正确
docker exec ai-bi-dashboard env | grep OPENAI

# 常见原因：
# - API Key 无效或过期
# - API Base URL 配置错误
# - 网络无法访问 LLM 服务（需要代理或白名单）
```

### 6. Docker 权限问题

```bash
# 如果出现 "permission denied"
sudo usermod -aG docker $USER

# 重新登录终端使权限生效
# 或临时使用 sudo
sudo docker-compose up -d --build
```

### 7. Ubuntu 20.04 Docker 安装失败

```bash
# 如果官方源不可用，可使用国内镜像
# 清华镜像源
curl -fsSL https://mirrors.tuna.tsinghua.edu.cn/docker-ce/linux/ubuntu/gpg | \
  sudo gpg --dearmor -o /usr/share/keyrings/docker-archive-keyring.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/docker-archive-keyring.gpg] https://mirrors.tuna.tsinghua.edu.cn/docker-ce/linux/ubuntu \
  $(lsb_release -cs) stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
```

---

## 架构说明

### Docker 部署架构

```
                    ┌─────────────────────────────┐
                    │      Ubuntu 20.04 LTS        │
                    │                              │
                    │  ┌────────────────────────┐  │
                    │  │   Docker Container     │  │
                    │  │                        │  │
 :3001 ◄───────────┼──│  Express (Node.js)     │  │
                    │  │    ├── /api/*  (API)    │  │
                    │  │    └── /*      (SPA)   │  │
                    │  │                        │  │
                    │  │  SQLite Database       │  │
                    │  │    ↕ Volume 持久化      │  │
                    │  └────────────────────────┘  │
                    │           ↕                  │
                    │    Docker Volume             │
                    │    (bi-dashboard-db)         │
                    └─────────────────────────────┘
```

### Dockerfile 多阶段构建

```
Stage 1: frontend-builder (node:18-alpine)
  ├── npm install          # 安装前端依赖
  ├── npm run build        # TypeScript + Vite 构建
  └── 输出: frontend/dist/

Stage 2: production (node:18-alpine)
  ├── npm ci --production  # 仅安装后端生产依赖
  ├── 复制 frontend/dist/  # 从 Stage 1 获取前端产物
  ├── 复制 backend/        # 后端源码
  └── docker-entrypoint.sh # 自动初始化数据库 + 启动服务
```

### 文件清单

| 文件 | 用途 |
|------|------|
| `Dockerfile` | 多阶段构建定义（前端构建 + 生产镜像） |
| `docker-compose.yml` | 服务编排、端口映射、环境变量、数据卷 |
| `docker-entrypoint.sh` | 容器入口脚本（数据库初始化 + 启动服务） |
| `.dockerignore` | Docker 构建排除文件列表 |
| `deploy.sh` | 一键部署脚本（Ubuntu 20.04，已有 Docker 则跳过安装） |
| `.env.example` | 环境变量模板 |
| `DOCKER_DEPLOYMENT.md` | 本文档 |
