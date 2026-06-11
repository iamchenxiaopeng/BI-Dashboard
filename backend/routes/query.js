/**
 * AI 查询路由模块
 * 
 * 功能说明：
 * - 处理自然语言查询请求
 * - 协调 NL2SQL 转换、SQL 安全校验、查询执行、图表推荐
 * 
 * 核心流程：
 * 1. 接收用户自然语言问题
 * 2. 调用 NL2SQL 服务转换为 SQL
 * 3. SQL 安全校验（防火墙）
 * 4. 执行查询
 * 5. 智能推荐图表类型
 * 6. 返回结果给前端
 */

const express = require('express');
const router = express.Router();

// 引入 NL2SQL 服务
const { naturalToSQL, queryDB } = require('../services/nl2sql');
// 引入 SQL 安全校验模块
const { validateSQL } = require('../services/sqlGuard');
// 引入图表类型推荐模块
const { analyzeChartType } = require('../services/chartMapper');

// ============================================
/**
 * POST /api/query
 * 
 * 核心查询接口
 * 
 * 请求体：
 * {
 *   question: "上月华东区各品类销售额"
 * }
 * 
 * 返回：
 * {
 *   success: true,
 *   question: "...",
 *   sql: "SELECT ...",
 *   data: [...],
 *   chartType: "bar",
 *   chartOptions: {...},
 *   took: 1234
 * }
 */
router.post('/', async (req, res) => {
  // 记录请求开始时间（用于计算耗时）
  const startTime = Date.now();
  // 从请求体中获取自然语言问题
  const { question } = req.body;

  // ----------------------------------------
  // 参数校验
  // ----------------------------------------

  // 检查问题是否为空
  if (!question || typeof question !== 'string' || question.trim().length === 0) {
    return res.status(400).json({
      success: false,
      error: '请输入您想查询的问题',
      code: 'EMPTY_QUESTION',
    });
  }

  // 检查问题长度限制（防止恶意输入）
  if (question.trim().length > 500) {
    return res.status(400).json({
      success: false,
      error: '问题不能超过500个字符',
      code: 'QUESTION_TOO_LONG',
    });
  }

  try {
    // ----------------------------------------
    // 步骤 1: NL2SQL - 自然语言 → SQL
    // 调用 AI 服务将用户问题转换为 SQL
    // ----------------------------------------
    // naturalToSQL 现在内置五层容错，自动重试
    const nlResult = await naturalToSQL(question.trim());
    console.log(`📝 问题: ${question}`);
    console.log(`🔄 重试次数: ${nlResult.attempts}`);
    if (nlResult.warnings?.length) {
      console.log(`⚠️  警告: ${nlResult.warnings.join(' | ')}`);
    }

    // Layer 5: 完全失败时返回友好提示
    if (nlResult.failed || !nlResult.sql) {
      const SUGGEST = [
        '各地区销售额排行',
        '最近30天每天的收入趋势',
        '各品类销售额占比',
        '销量最好的前10个产品',
        '各渠道订单量和平均客单价',
      ];
      return res.status(422).json({
        success: false,
        error: `无法理解这个问题：${nlResult.failReason || '请尝试换一种表达方式'}`,
        code: 'NL2SQL_FAILED',
        suggestions: SUGGEST,
        attempts: nlResult.attempts,
        warnings: nlResult.warnings,
      });
    }

    const sql = nlResult.sql;
    console.log(`🔧 SQL: ${sql}`);

    // ----------------------------------------
    // 步骤 2: SQL 安全防火墙
    // ----------------------------------------
    const guardResult = validateSQL(sql);
    if (!guardResult.valid) {
      return res.status(400).json({
        success: false,
        error: guardResult.error,
        code: 'SQL_BLOCKED',
        sql: sql,
      });
    }
    const safeSQL = guardResult.sql;
    console.log(`🛡️  安全校验通过`);

    // ----------------------------------------
    // 步骤 3: 执行查询
    // ----------------------------------------
    const data = await queryDB(safeSQL);
    console.log(`📊 返回 ${data.length} 行数据`);

    // ----------------------------------------
    // 步骤 4: 图表智能推荐
    // 根据数据形状推荐最适合的图表类型
    // ----------------------------------------
    const chartRecommendation = analyzeChartType(data, safeSQL);

    // 计算总耗时（毫秒）
    const took = Date.now() - startTime;

    // ----------------------------------------
    // 返回完整结果
    // ----------------------------------------
    res.json({
      success: true,
      question: question.trim(),
      sql: safeSQL,
      rawSQL: sql,
      data: data,
      rowCount: data.length,
      chartType: chartRecommendation.chartType,
      chartTitle: chartRecommendation.title,
      chartDimensions: chartRecommendation.dimensions,
      chartMeasures: chartRecommendation.measures,
      chartOptions: chartRecommendation.options,
      took: took,
      // 调试用：重试次数和警告
      meta: {
        attempts: nlResult.attempts,
        warnings: nlResult.warnings,
      },
    });

  } catch (err) {
    console.error('❌ 查询失败:', err);

    // ----------------------------------------
    // 错误处理
    // ----------------------------------------

    // OpenAI API 错误（401 未授权、429 请求过多）
    if (err.status === 401 || err.status === 429) {
      return res.status(502).json({
        success: false,
        error: 'AI 服务暂时不可用，请检查 API Key 或稍后重试',
        code: 'AI_SERVICE_ERROR',
      });
    }

    // 数据库执行错误（处理多种数据库类型）
    if (err.code === 'SQLITE_ERROR' || err.code === 'ER_PARSE_ERROR' || err.code === '42601') {
      return res.status(400).json({
        success: false,
        error: `SQL 执行错误: ${err.message}`,
        code: 'DB_EXEC_ERROR',
      });
    }

    // 未知错误
    return res.status(500).json({
      success: false,
      error: `查询失败: ${err.message}`,
      code: 'UNKNOWN_ERROR',
    });
  }
});

// ============================================
/**
 * GET /api/query/stream?question=xxx
 *
 * SSE 流式进度推送接口
 *
 * 连接后按阶段推送事件：
 *   event: progress   data: { step, label, status }
 *   event: result     data: { ...完整结果 }
 *   event: error      data: { error, code }
 */
router.get('/stream', async (req, res) => {
  const question = (req.query.question || '').trim();

  // SSE 头
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  /** 发送 SSE 事件 */
  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  /** 发送进度步骤 */
  const step = (id, label, status = 'loading') => {
    send('progress', { step: id, label, status });
  };

  if (!question || question.length > 500) {
    send('error', { error: '请输入有效问题（1~500字符）', code: 'INVALID_QUESTION' });
    return res.end();
  }

  const startTime = Date.now();

  try {
    // ────────────────────────────────────────
    // Step 1: 理解问题（意图解析）
    // ────────────────────────────────────────
    step(1, '理解问题中…', 'loading');

    const { parseIntent } = require('../services/nl2sql');
    const intentResult = await parseIntent(question);

    // 推送意图解析结果，前端可展开展示
    send('intent', {
      original: question,
      intent: intentResult.intent,
      keywords: intentResult.keywords,
      timeRange: intentResult.timeRange,
      metrics: intentResult.metrics,
      dimensions: intentResult.dimensions,
      filters: intentResult.filters,
    });

    step(1, '理解问题', 'done');
    // 小延迟：让前端有时间渲染"完成"状态
    await new Promise(r => setTimeout(r, 150));

    // ────────────────────────────────────────
    // Step 2: 生成 SQL
    // ────────────────────────────────────────
    step(2, '生成 SQL…', 'loading');

    const nlResult = await naturalToSQL(question);

    if (nlResult.failed || !nlResult.sql) {
      step(2, '生成 SQL', 'error');
      const SUGGEST = ['各地区销售额排行', '最近30天每天的收入趋势', '各品类销售额占比', '销量最好的前10个产品'];
      send('error', {
        error: `无法生成 SQL：${nlResult.failReason || '请换一种表达方式'}`,
        code: 'NL2SQL_FAILED',
        suggestions: SUGGEST,
      });
      return res.end();
    }

    const guardResult = validateSQL(nlResult.sql);
    if (!guardResult.valid) {
      step(2, '生成 SQL', 'error');
      send('error', { error: guardResult.error, code: 'SQL_BLOCKED' });
      return res.end();
    }

    const safeSQL = guardResult.sql;
    step(2, '生成 SQL', 'done');

    // 推送 SQL（前端用打字机效果逐字展示）
    send('sql', {
      sql: safeSQL,
      meta: { attempts: nlResult.attempts, warnings: nlResult.warnings },
    });

    await new Promise(r => setTimeout(r, 150));

    // ────────────────────────────────────────
    // 执行查询 + 生成图表（合并为第3步，对前端隐藏执行细节）
    // ────────────────────────────────────────
    step(3, '生成图表…', 'loading');

    // 执行查询（内部步骤，不单独展示）
    const data = await queryDB(safeSQL);

    // 生成图表推荐
    const chartRecommendation = analyzeChartType(data, safeSQL);

    await new Promise(r => setTimeout(r, 150));
    step(3, '生成图表', 'done');

    const took = Date.now() - startTime;

    // 推送完整结果
    send('result', {
      success: true,
      question,
      sql: safeSQL,
      data,
      rowCount: data.length,
      chartType: chartRecommendation.chartType,
      chartTitle: chartRecommendation.title,
      chartDimensions: chartRecommendation.dimensions,
      chartMeasures: chartRecommendation.measures,
      chartOptions: chartRecommendation.options,
      took,
      meta: { attempts: nlResult.attempts, warnings: nlResult.warnings },
    });

  } catch (err) {
    console.error('❌ SSE 查询失败:', err);
    send('error', { error: err.message || '服务器内部错误', code: 'SERVER_ERROR' });
  } finally {
    res.end();
  }
});

// ============================================
/**
 * GET /api/query/schema
 */
router.get('/schema', async (req, res) => {
  const { getSchemaSummary } = require('../services/nl2sql');
  const schema = await getSchemaSummary();
  res.json({ success: true, schema });
});

// ============================================
// 导出路由模块
// ============================================
module.exports = router;
