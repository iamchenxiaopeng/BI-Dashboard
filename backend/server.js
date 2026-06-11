/**
 * AI BI Dashboard 后端服务入口
 * 
 * 功能说明：
 * - 提供 RESTful API 服务
 * - 集成自然语言转 SQL (NL2SQL) 能力
 * - 支持数据查询和图表类型推荐
 * 
 * 依赖技术：Express + SQLite + OpenAI
 */

// 引入环境变量配置模块（必须放在最前面）
require('dotenv').config();

// 引入 Express 框架
const express = require('express');
// 引入 CORS 中间件（解决跨域问题）
const cors = require('cors');
// 引入 path 模块（处理文件路径）
const path = require('path');

// 创建 Express 应用实例
const app = express();
// 从环境变量读取端口，未配置则默认 3001
const PORT = process.env.PORT || 3001;

// ============================================
// 中间件配置
// ============================================

// 启用 CORS（允许前端跨域访问 API）
app.use(cors());

// 解析 JSON 请求体
app.use(express.json());

// 静态文件服务 - 托管前端构建产物（Vue/React 打包后的 dist 目录）
app.use(express.static(path.join(__dirname, '..', 'frontend', 'dist')));

// ============================================
// 请求日志中间件
// 记录每个请求的时间、方法、URL
// ============================================
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);
  next();
});

// ============================================
// API 路由定义
// ============================================

/**
 * 健康检查接口
 * GET /api/health
 * 用于监控服务状态、K8s 存活探测等
 */
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

/**
 * AI 查询接口
 * POST /api/query
 * 接收自然语言问题，返回 SQL 查询结果和图表推荐
 */
app.use('/api/query', require('./routes/query'));

/**
 * 数据源管理接口
 * 支持添加/删除/切换/测试多数据源（SQLite/MySQL/PostgreSQL/CSV）
 */
app.use('/api/datasources', require('./routes/datasource'));

// ============================================
// 前端路由 fallback
// 生产模式下所有未知路径返回 index.html（支持 SPA 路由）
// ============================================
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'dist', 'index.html'));
});

// ============================================
// 全局错误处理中间件
// ============================================
app.use((err, req, res, next) => {
  console.error('[SERVER ERROR]', err.stack || err.message);
  res.status(500).json({ success: false, error: err.message || '服务器内部错误' });
});

// 防止未捕获的 Promise 异常导致进程崩溃
process.on('unhandledRejection', (reason, promise) => {
  console.error('[UNHANDLED REJECTION]', reason?.stack || reason);
});

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err.stack);
});

// ============================================
// 启动服务器（带端口冲突处理）
// ============================================
const server = app.listen(PORT, () => {
  console.log(`🚀 AI BI Dashboard Backend running on http://localhost:${PORT}`);
  console.log(`📊 Health check: http://localhost:${PORT}/api/health`);
  console.log(`🤖 Query API: POST http://localhost:${PORT}/api/query`);
});

// 处理 EADDRINUSE 等启动错误，避免 uncaughtException 导致静默崩溃
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`⚠️ 端口 ${PORT} 已被占用，请先释放端口后再启动。`);
    console.error(`   可执行: npx kill-port ${PORT}`);
  } else {
    console.error('[SERVER START ERROR]', err.stack || err.message);
  }
  process.exit(1);
});

// 导出 app 实例（用于单元测试）
module.exports = app;
