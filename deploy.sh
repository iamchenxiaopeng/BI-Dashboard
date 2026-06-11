#!/bin/bash
# ============================================
# AI BI Dashboard - 一键部署脚本
#
# 适用系统：Ubuntu 20.04 LTS
# 功能：
#   1. 自动检测并安装 Docker
#   2. 自动检测并安装 Docker Compose
#   3. 交互式配置环境变量
#   4. 构建并启动服务
# ============================================

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 打印带颜色的信息
info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }

# ============================================
# 检查命令是否存在
# ============================================
command_exists() {
  command -v "$1" >/dev/null 2>&1
}

# ============================================
# 安装 Docker（Ubuntu 20.04，仅在未安装时调用）
# ============================================
install_docker() {
  info "正在安装 Docker..."

  # 更新包索引
  sudo apt-get update -qq

  # 安装依赖
  sudo apt-get install -y -qq \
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

  # 安装 Docker Engine
  sudo apt-get update -qq
  sudo apt-get install -y -qq docker-ce docker-ce-cli containerd.io

  # 启动 Docker
  sudo systemctl start docker
  sudo systemctl enable docker

  # 将当前用户加入 docker 组（免 sudo）
  sudo usermod -aG docker "$USER"

  ok "Docker 安装完成"
}

# ============================================
# 安装 Docker Compose
# ============================================
install_docker_compose() {
  info "正在安装 Docker Compose..."

  # 下载 Docker Compose（兼容 Ubuntu 20.04 的稳定版本）
  sudo curl -L "https://github.com/docker/compose/releases/download/v2.24.5/docker-compose-linux-$(uname -m)" \
    -o /usr/local/bin/docker-compose

  sudo chmod +x /usr/local/bin/docker-compose

  # 创建软链接（兼容部分系统）
  sudo ln -sf /usr/local/bin/docker-compose /usr/bin/docker-compose

  ok "Docker Compose 安装完成"
}

# ============================================
# 配置环境变量
# ============================================
configure_env() {
  if [ -f .env ]; then
    warn "检测到已有 .env 文件"
    read -p "是否要重新配置？(y/N): " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
      info "保留现有 .env 配置"
      return 0
    fi
  fi

  info "开始配置环境变量..."

  # API Key（必填）
  echo ""
  echo -e "${YELLOW}请输入 LLM API Key（必填）：${NC}"
  echo "  支持: OpenAI / 通义千问 / DeepSeek / 智谱 GLM 等 OpenAI 兼容接口"
  read -p "  API Key: " api_key

  if [ -z "$api_key" ]; then
    error "API Key 不能为空"
  fi

  # API Base URL
  echo ""
  echo -e "${YELLOW}请选择 LLM 服务商：${NC}"
  echo "  1) OpenAI 官方 (https://api.openai.com/v1)"
  echo "  2) 通义千问 (https://dashscope.aliyuncs.com/compatible-mode/v1)"
  echo "  3) DeepSeek (https://api.deepseek.com/v1)"
  echo "  4) 智谱 GLM (https://open.bigmodel.cn/api/paas/v4)"
  echo "  5) 自定义地址"
  read -p "  请选择 [1-5]: " provider_choice

  case "$provider_choice" in
    1) base_url="https://api.openai.com/v1"; model="gpt-4o-mini" ;;
    2) base_url="https://dashscope.aliyuncs.com/compatible-mode/v1"; model="qwen-turbo" ;;
    3) base_url="https://api.deepseek.com/v1"; model="deepseek-chat" ;;
    4) base_url="https://open.bigmodel.cn/api/paas/v4"; model="glm-4-flash" ;;
    5)
      read -p "  请输入 API Base URL: " base_url
      read -p "  请输入模型名称: " model
      ;;
    *) base_url="https://api.openai.com/v1"; model="gpt-4o-mini" ;;
  esac

  # 端口
  echo ""
  read -p "  服务端口 (默认 3001): " port
  port="${port:-3001}"

  # 是否加载批量数据
  echo ""
  read -p "  是否加载批量测试数据？(Y/n): " -n 1 -r
  echo
  seed_bulk="true"
  if [[ $REPLY =~ ^[Nn]$ ]]; then
    seed_bulk="false"
  fi

  # 写入 .env 文件
  cat > .env << EOF
# ============================================
# AI BI Dashboard 环境配置
# 由 deploy.sh 自动生成 - $(date '+%Y-%m-%d %H:%M:%S')
# ============================================

# LLM API 配置
OPENAI_API_KEY=${api_key}
OPENAI_BASE_URL=${base_url}
OPENAI_MODEL=${model}

# 服务端口
PORT=${port}

# 数据库初始化选项
SEED_BULK=${seed_bulk}
EOF

  ok ".env 配置文件已生成"
}

# ============================================
# 主流程
# ============================================
main() {
  echo ""
  echo "============================================"
  echo "  AI BI Dashboard - 一键部署"
  echo "  适用系统: Ubuntu 20.04 LTS"
  echo "============================================"
  echo ""

  # 1. 检查系统
  if ! grep -q "Ubuntu" /etc/os-release 2>/dev/null; then
    warn "当前系统非 Ubuntu，脚本可能不完全兼容"
  fi

  # 2. 检测 Docker（已安装则跳过）
  if command_exists docker; then
    ok "Docker 已安装，跳过安装: $(docker --version)"
  else
    install_docker
  fi

  # 3. 检测 Docker Compose（已安装则跳过）
  if command_exists docker-compose; then
    ok "Docker Compose 已安装，跳过安装: $(docker-compose --version)"
  elif docker compose version >/dev/null 2>&1; then
    ok "Docker Compose (插件) 已安装，跳过安装: $(docker compose version)"
  else
    install_docker_compose
  fi

  # 4. 检查 Docker 服务是否运行
  if ! sudo docker info >/dev/null 2>&1; then
    info "正在启动 Docker 服务..."
    sudo systemctl start docker
  fi
  ok "Docker 服务运行中"

  # 5. 配置环境变量
  configure_env

  # 6. 构建并启动
  echo ""
  info "正在构建 Docker 镜像（首次构建约需 2-5 分钟）..."

  # 检测使用哪种 compose 命令
  if command_exists docker-compose; then
    sudo docker-compose up -d --build
  else
    sudo docker compose up -d --build
  fi

  # 7. 读取端口
  port=$(grep "^PORT=" .env 2>/dev/null | cut -d'=' -f2)
  port="${port:-3001}"

  # 8. 等待健康检查
  echo ""
  info "等待服务启动..."
  sleep 5

  # 获取本机 IP
  local_ip=$(hostname -I | awk '{print $1}')
  local_ip="${local_ip:-localhost}"

  echo ""
  echo "============================================"
  echo -e "  ${GREEN}部署完成！${NC}"
  echo "============================================"
  echo ""
  echo "  访问地址:"
  echo "    本机:   http://localhost:${port}"
  echo "    局域网: http://${local_ip}:${port}"
  echo ""
  echo "  健康检查: http://localhost:${port}/api/health"
  echo ""
  echo "  常用命令:"
  echo "    查看日志:   docker-compose logs -f"
  echo "    停止服务:   docker-compose down"
  echo "    重启服务:   docker-compose restart"
  echo "    查看状态:   docker-compose ps"
  echo ""
  echo "============================================"
}

# 执行主流程
main "$@"
