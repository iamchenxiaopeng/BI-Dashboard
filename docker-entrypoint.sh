#!/bin/sh
# ============================================
# AI BI Dashboard Docker 入口脚本
#
# 功能：
# 1. 检测并初始化 SQLite 数据库
# 2. 可选加载批量测试数据
# 3. 启动 Express 服务
# ============================================

set -e

echo "============================================"
echo "  AI BI Dashboard - Docker 启动"
echo "============================================"

# 数据库文件路径
DB_DIR="/app/backend/database"
DB_FILE="${DB_DIR}/bi_dashboard.db"

# --------------------------------------------
# 1. 检测并初始化数据库
# --------------------------------------------
if [ ! -f "$DB_FILE" ]; then
  echo "[init] 未检测到数据库文件，开始初始化..."

  # 确保目录存在
  mkdir -p "$DB_DIR"

  # 执行基础种子数据（100用户 + 48产品 + 500订单）
  echo "[init] 正在写入基础数据..."
  node /app/backend/db/seed.js

  # 如果环境变量 SEED_BULK=true，追加批量测试数据
  if [ "${SEED_BULK}" = "true" ]; then
    echo "[init] 正在追加批量测试数据（+200用户 + 100产品 + 4500订单）..."
    node /app/backend/db/seed-bulk.js
  fi

  echo "[init] 数据库初始化完成 ✓"
else
  echo "[init] 检测到已有数据库，跳过初始化"
fi

# --------------------------------------------
# 2. 打印配置信息
# --------------------------------------------
echo ""
echo "配置信息："
echo "  端口:        ${PORT:-3001}"
echo "  API Base:    ${OPENAI_BASE_URL:-https://api.openai.com/v1}"
echo "  模型:        ${OPENAI_MODEL:-gpt-4o-mini}"
echo "  API Key:     $(echo "${OPENAI_API_KEY}" | sed 's/\(.\{8\}\).*/\1***/')"
echo ""

# --------------------------------------------
# 3. 启动服务
# --------------------------------------------
echo "[start] 正在启动 AI BI Dashboard 服务..."
exec node /app/backend/server.js
