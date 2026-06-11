# AI BI 智能看板

> 用自然语言查询数据，秒出图表 —— 让数据分析触手可及

![Node.js](https://img.shields.io/badge/Node.js-18%2B-brightgreen)
![React](https://img.shields.io/badge/React-18-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)
![License](https://img.shields.io/badge/license-MIT-green)

---

## 简介

**AI BI 智能看板**是一个基于 NL2SQL 技术的数据分析平台。只需用自然语言描述你想查询的内容，系统会自动生成 SQL、执行查询并渲染成可交互的图表，无需任何 SQL 基础。

## 功能特性

- **🗣️ 自然语言查询** — 输入"各地区销售额排行"，自动转为 SQL 并出图
- **🛡️ SQL 安全防火墙** — 四道防线（关键词过滤 → AST 解析 → 危险操作拦截 → 行数限制），只执行 SELECT 查询
- **🔄 Self-Repair 机制** — SQL 执行失败时自动将报错信息反馈给 AI，最多重试 2 次修正
- **📊 智能图表映射** — 根据数据形状自动选择折线图、柱状图、饼图或数值卡片
- **🌊 SSE 流式进度** — 查询各阶段（理解问题 → 生成 SQL → 执行 → 渲染）实时推送，告别等待焦虑
- **📂 历史查询记录** — 本地存储查询历史，一键重载历史结果
- **📋 Schema 侧边栏** — 内置数据库结构说明，帮助用户准确提问

---

## 快速开始

### 环境要求

- Node.js 18+
- npm 8+
- OpenAI 兼容的 LLM API（OpenAI / 通义千问 / DeepSeek / 自部署模型均可）

### 1. 克隆并安装依赖

```bash
git clone <repo-url>
cd ai-bi-dashboard

# 安装后端依赖
cd backend && npm install

# 安装前端依赖
cd ../frontend && npm install
```

### 2. 配置环境变量

复制并编辑 `backend/.env`：

```env
# LLM API 配置
OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxx
OPENAI_BASE_URL=https://api.openai.com/v1   # 通义千问：https://dashscope.aliyuncs.com/compatible-mode/v1
OPENAI_MODEL=gpt-4o-mini                    # 通义千问：qwen-turbo

# 服务端口
PORT=3001

# 数据库路径（可选）
DB_PATH=./database/bi_dashboard.db
```

> **💡 免费方案**：注册阿里云，使用通义千问 `qwen-turbo`，将 `OPENAI_BASE_URL` 改为通义千问的兼容接口即可，每月有免费额度。

### 3. 初始化数据库

```bash
cd backend

# 初始化基础数据（100用户 + 43产品 + 500订单）
node db/seed.js

# 可选：追加批量测试数据（+200用户 + 100产品 + 4500订单，覆盖近2年）
node db/seed-bulk.js
```

### 4. 启动服务

**后端**（端口 3001）：
```bash
cd backend
node server.js
# 或使用 nodemon 热重载：npx nodemon server.js
```

验证：访问 [http://localhost:3001/api/health](http://localhost:3001/api/health)

**前端**（端口 3000）：
```bash
cd frontend
npx vite
```

打开浏览器访问 [http://localhost:3000](http://localhost:3000)

---

## 使用示例

在输入框中直接输入自然语言问题，例如：

| 问题 | 描述 |
|------|------|
| `各地区销售额排行` | 按区域分组，柱状图展示 |
| `今年每个月的收入趋势` | 时间维度，折线图展示 |
| `各品类销售额占比` | 比例分析，饼图展示 |
| `销量最好的前10个产品` | TOP N 排行，横向柱状图 |
| `各渠道订单量和平均客单价` | 多维聚合分析 |
| `上个月华东区已完成的订单数` | 多条件过滤 |

---

## 项目结构

```
ai-bi-dashboard/
├── backend/
│   ├── server.js              # Express 服务入口
│   ├── .env                   # 环境变量配置
│   ├── package.json
│   ├── db/
│   │   ├── database.js        # SQLite 连接与查询封装
│   │   ├── seed.js            # 基础种子数据
│   │   └── seed-bulk.js       # 批量测试数据
│   ├── services/
│   │   ├── nl2sql.js          # NL2SQL 核心（五层容错管道）
│   │   ├── sqlGuard.js        # SQL 安全防火墙
│   │   └── chartMapper.js     # 图表类型智能映射
│   └── routes/
│       └── query.js           # 查询 API 路由（含 SSE）
└── frontend/
    ├── index.html
    ├── vite.config.ts
    ├── package.json
    └── src/
        ├── App.tsx             # 主应用布局
        ├── App.css
        ├── api/
        │   └── queryApi.ts     # API 调用封装（支持 SSE）
        └── components/
            ├── QueryInput.tsx   # 查询输入框
            ├── ChartPanel.tsx   # 图表与数据表格
            ├── HistoryPanel.tsx # 历史查询记录
            └── SchemaPanel.tsx  # 数据库结构说明
```

---

## 架构说明

### NL2SQL 五层容错管道

```
用户输入自然语言
       │
  ① LLM 生成 SQL（Schema 注入 + Few-Shot 示例）
       │
  ② extractSQL：格式清洗（剥除代码块、提取 SELECT 片段）
       │
  ③ AST 语法验证：确保只有 SELECT，禁止写操作
       │
  ④ 执行 & Self-Repair：报错时将错误信息反馈 LLM，最多重试 2 次
       │
  ⑤ 降级提示：三次失败后返回推荐问题，不崩溃
       │
  图表映射 → ECharts 渲染
```

### SQL 安全防火墙

| 防线 | 机制 | 作用 |
|------|------|------|
| 第 1 道 | 关键词黑名单 | 快速拦截 DROP / DELETE / UPDATE / INSERT |
| 第 2 道 | AST 类型校验 | 确认根节点为 SELECT |
| 第 3 道 | 危险函数检测 | 拦截 load_extension 等系统函数 |
| 第 4 道 | 自动 LIMIT | 追加行数上限，防止全表扫描 |

---

## 技术栈

| 层 | 技术 |
|---|---|
| 前端框架 | React 18 + TypeScript + Vite |
| UI 组件 | Ant Design 5 |
| 数据可视化 | Apache ECharts 5 |
| 后端框架 | Node.js + Express 4 |
| 数据库 | SQLite3（可扩展至 MySQL / PostgreSQL） |
| AI 接入 | OpenAI SDK（兼容任意 OpenAI 格式接口） |
| SQL 解析 | node-sql-parser（AST 级安全校验） |
| 实时通信 | Server-Sent Events（SSE） |

---

## 路线图

- [x] NL2SQL 核心查询
- [x] SQL 安全防火墙
- [x] Self-Repair 自修复机制
- [x] 智能图表映射
- [x] SSE 流式进度推送
- [x] 历史查询记录
- [x] 多数据源切换（MySQL / PostgreSQL / CSV）
- [x] 自定义 Schema 上传
- [x] 图表导出（PNG / Excel）
- [ ] 用户权限与数据隔离
- [x] Docker 一键部署（详见 [DOCKER_DEPLOYMENT.md](./DOCKER_DEPLOYMENT.md)）

---

## License

[MIT](./LICENSE)
