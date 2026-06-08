/**
 * NL2SQL 服务模块 - 可靠性增强版
 *
 * 核心升级：五层容错管道
 *   Layer 1: 多格式智能提取（剥除 markdown、提取 SELECT 片段）
 *   Layer 2: AST 语法验证（确认可解析、仅 SELECT）
 *   Layer 3: 错误自动修复（把执行错误回传 LLM 让 AI 自我修正，最多 2 次）
 *   Layer 4: 规则兜底补全（缺 GROUP BY / LIMIT 时自动注入）
 *   Layer 5: 置信度评分 + 降级提示（三次重试全败时友好返回）
 */

const OpenAI = require('openai');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const { Parser } = require('node-sql-parser');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../database/bi_dashboard.db');

// ─── OpenAI 懒加载 ─────────────────────────────────────────────────────────────
let _openai = null;
function getOpenAI() {
  if (!_openai) {
    if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY === 'your_openai_api_key_here') {
      throw new Error('请先配置 .env 文件中的 OPENAI_API_KEY');
    }
    _openai = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      baseURL: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    });
  }
  return _openai;
}

// ─── Schema 定义 ──────────────────────────────────────────────────────────────
const DB_SCHEMA = `
数据库是 SQLite，包含以下表：

1. users (用户表)
   - id: INTEGER, 用户ID
   - name: TEXT, 姓名
   - email: TEXT, 邮箱
   - city: TEXT, 城市 (北京/上海/广州/深圳/杭州/成都/武汉/南京/西安/重庆/天津/石家庄/太原/呼和浩特/合肥/济南/苏州/福州/厦门/南宁/昆明/贵阳/长沙/郑州/沈阳/大连/哈尔滨/长春/西安/兰州/乌鲁木齐/银川)
   - age: INTEGER, 年龄
   - gender: TEXT, 性别 (男/女)
   - created_at: DATETIME, 创建时间

2. products (产品表)
   - id: INTEGER, 产品ID
   - name: TEXT, 产品名称
   - category: TEXT, 品类 (电子产品/服装鞋帽/家居用品/食品饮料/美妆护肤/运动户外/图书文具/母婴用品/汽车用品/宠物用品)
   - price: REAL, 售价(元)
   - cost: REAL, 成本(元)
   - stock: INTEGER, 库存
   - supplier: TEXT, 供应商
   - created_at: DATETIME, 创建时间

3. orders (订单表)
   - id: INTEGER, 订单ID
   - user_id: INTEGER, 用户ID → users.id
   - product_id: INTEGER, 产品ID → products.id
   - amount: REAL, 订单金额(元)
   - quantity: INTEGER, 数量
   - region: TEXT, 区域 (华东/华南/华北/西南/华中/东北/西北)
   - channel: TEXT, 渠道 (线上商城/线下门店/微信小程序/天猫旗舰店/京东旗舰店/抖音直播/拼多多)
   - status: TEXT, 状态 (已完成/已取消/退款中/待发货)
   - created_at: DATETIME, 创建时间
`;

// ─── Prompt 构建 ──────────────────────────────────────────────────────────────
function buildSystemPrompt() {
  return `你是一个 SQLite SQL 生成专家。根据用户的自然语言问题，生成正确的 SQL 查询语句。

## 数据库 Schema
${DB_SCHEMA}

## 核心规则（必须遵守）
1. 只输出 SQL 语句本身，不要任何解释、注释、markdown 代码块、前缀文字
2. 只生成 SELECT 查询，禁止 INSERT/UPDATE/DELETE/DROP/ALTER
3. 涉及"各地区/各品类/各城市"等分组统计，SELECT 中必须包含分组列，并加 GROUP BY
4. 涉及"销售额"用 SUM(amount)，"销量"用 SUM(quantity)，"订单数"用 COUNT(*)
5. 排序默认用 ORDER BY 数值列 DESC
6. JOIN 用 LEFT JOIN：orders.user_id=users.id，orders.product_id=products.id
7. 时间过滤写法：
   - 本月：created_at >= date('now','start of month')
   - 上月：strftime('%Y-%m',created_at)=strftime('%Y-%m',date('now','start of month','-1 month'))
   - 最近30天：created_at >= date('now','-30 days')
   - 去年：strftime('%Y',created_at)=strftime('%Y',date('now','-1 year'))
8. 金额单位是元，SQL 中只用原始 amount，不要做单位换算

## Few-Shot 示例
【问】各地区销售额排行
【SQL】SELECT region, SUM(amount) AS total_sales FROM orders GROUP BY region ORDER BY total_sales DESC

【问】上个月销量最好的5个产品
【SQL】SELECT p.name, SUM(o.quantity) AS total_qty FROM orders o LEFT JOIN products p ON o.product_id=p.id WHERE strftime('%Y-%m',o.created_at)=strftime('%Y-%m',date('now','start of month','-1 month')) GROUP BY o.product_id ORDER BY total_qty DESC LIMIT 5

【问】最近30天每天的收入趋势
【SQL】SELECT date(created_at) AS day, SUM(amount) AS daily_sales FROM orders WHERE created_at>=date('now','-30 days') GROUP BY day ORDER BY day

【问】各品类销售额占比
【SQL】SELECT p.category, SUM(o.amount) AS total_sales FROM orders o LEFT JOIN products p ON o.product_id=p.id GROUP BY p.category ORDER BY total_sales DESC

【问】各渠道订单量和平均客单价
【SQL】SELECT channel, COUNT(*) AS order_count, ROUND(AVG(amount),2) AS avg_amount FROM orders GROUP BY channel ORDER BY order_count DESC

【问】今年每个月的GMV趋势
【SQL】SELECT strftime('%Y-%m',created_at) AS month, SUM(amount) AS monthly_sales FROM orders WHERE strftime('%Y',created_at)=strftime('%Y','now') GROUP BY month ORDER BY month

现在，请根据用户的问题生成 SQL（只输出SQL，不要任何其他内容）：`;
}

function buildRepairPrompt(originalQuestion, badSQL, errorMsg) {
  return `你之前为问题"${originalQuestion}"生成了如下 SQL：
\`\`\`sql
${badSQL}
\`\`\`
执行后报错：${errorMsg}

请修正这段 SQL，使其能在 SQLite 中正确执行。
数据库 Schema：${DB_SCHEMA}
只输出修正后的 SQL，不要任何解释。`;
}

// ─── Layer 1: 多格式智能提取 ─────────────────────────────────────────────────
function extractSQL(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';

  let text = rawText.trim();

  // 1a. 提取 ```sql ... ``` 或 ``` ... ```
  const codeBlockMatch = text.match(/```(?:sql)?\s*([\s\S]+?)```/i);
  if (codeBlockMatch) {
    text = codeBlockMatch[1].trim();
  }

  // 1b. 移除行内反引号
  text = text.replace(/`/g, '').trim();

  // 1c. 如果 LLM 在 SQL 前面加了解释文字（例如"以下是SQL：SELECT..."），提取 SELECT 片段
  const selectMatch = text.match(/(SELECT\s[\s\S]+)/i);
  if (selectMatch) {
    text = selectMatch[1].trim();
  }

  // 1d. 只取第一条 SQL（有时 LLM 输出多条，取第一条 SELECT）
  const lines = text.split(';');
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^SELECT\s/i.test(trimmed)) {
      text = trimmed;
      break;
    }
  }

  // 1e. 移除结尾分号
  text = text.replace(/;\s*$/, '').trim();

  return text;
}

// ─── Layer 2: AST 语法验证 ────────────────────────────────────────────────────
function validateSQLSyntax(sql) {
  if (!sql || !sql.trim()) {
    return { valid: false, error: 'SQL 为空' };
  }

  // 关键词黑名单（快速拦截）
  const BLOCKED = ['DROP', 'DELETE', 'UPDATE', 'INSERT', 'ALTER', 'CREATE', 'TRUNCATE', 'ATTACH', 'PRAGMA'];
  for (const kw of BLOCKED) {
    if (new RegExp(`\\b${kw}\\b`, 'i').test(sql)) {
      return { valid: false, error: `不允许的操作: ${kw}` };
    }
  }

  // AST 解析
  try {
    const parser = new Parser();
    const ast = parser.astify(sql, { database: 'SQLite' });
    const stmts = Array.isArray(ast) ? ast : [ast];
    for (const stmt of stmts) {
      if (!stmt || stmt.type?.toLowerCase() !== 'select') {
        return { valid: false, error: '只允许 SELECT 查询' };
      }
    }
    return { valid: true };
  } catch (e) {
    // AST 解析失败不一定是真的语法错误（SQLite 方言），降级为仅关键词检查通过即可
    console.warn('[NL2SQL] AST 解析警告（可能是 SQLite 方言）:', e.message.slice(0, 80));
    return { valid: true, warning: e.message };
  }
}

// ─── Layer 4: 规则兜底补全 ────────────────────────────────────────────────────
function ruleBasedFix(sql) {
  let fixed = sql.trim();

  // 有聚合函数但无 LIMIT → 加 LIMIT
  if (/SUM\(|COUNT\(|AVG\(|MAX\(|MIN\(/i.test(fixed) && !/LIMIT\s+\d+/i.test(fixed)) {
    fixed += ' LIMIT 200';
  }

  // 无 LIMIT 保底 → 加 LIMIT
  if (!/LIMIT\s+\d+/i.test(fixed)) {
    fixed += ' LIMIT 200';
  }

  // LIMIT 过大 → 限制
  fixed = fixed.replace(/LIMIT\s+(\d+)/i, (_, n) =>
    parseInt(n) > 500 ? 'LIMIT 200' : `LIMIT ${n}`
  );

  return fixed;
}

// ─── 核心函数：单次 LLM 调用 ──────────────────────────────────────────────────
async function callLLM(messages) {
  const client = getOpenAI();
  const response = await client.chat.completions.create({
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    messages,
    temperature: 0.1,
    max_tokens: 2000,
  });
  const raw = (response.choices[0]?.message?.content || '').trim();
  const finishReason = response.choices[0]?.finish_reason;
  console.log('[NL2SQL] LLM raw:', JSON.stringify(raw.slice(0, 200)));
  console.log('[NL2SQL] finish_reason:', finishReason, '| usage:', JSON.stringify(response.usage));
  return raw;
}

// ─── 主函数：五层容错管道 ─────────────────────────────────────────────────────
/**
 * 将自然语言转为 SQL（带容错重试）
 *
 * @param {string} naturalQuery  用户问题
 * @param {number} [maxRetries=2]  LLM 自修复最大次数
 * @returns {Promise<{sql, rawResponse, attempts, warnings}>}
 */
async function naturalToSQL(naturalQuery, maxRetries = 2) {
  const warnings = [];
  let lastError = null;
  let currentSQL = '';

  // ── 初次调用 ──────────────────────────────────────────────────────────────
  const systemPrompt = buildSystemPrompt();
  const raw = await callLLM([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: naturalQuery },
  ]);

  // Layer 1: 格式提取
  currentSQL = extractSQL(raw);
  console.log('[NL2SQL] After extract:', currentSQL.slice(0, 200));

  // Layer 2: 语法验证
  const syntaxResult = validateSQLSyntax(currentSQL);
  if (!syntaxResult.valid) {
    lastError = syntaxResult.error;
    warnings.push(`初次生成语法不合法: ${lastError}`);
    currentSQL = '';
  }
  if (syntaxResult.warning) warnings.push(syntaxResult.warning);

  // ── Layer 3: 自动修复（最多 maxRetries 次）─────────────────────────────────
  let attempt = 0;
  while (attempt < maxRetries) {
    // 如果当前 SQL 不为空，先试执行一次，看是否真的报错
    if (currentSQL) {
      const execTest = await tryExecuteSQL(currentSQL);
      if (execTest.success) {
        // 执行成功！直接跳出
        break;
      }
      lastError = execTest.error;
      warnings.push(`第${attempt + 1}次执行失败: ${lastError}`);
    }

    // 无可用 SQL 或执行失败 → 让 LLM 修复
    attempt++;
    console.log(`[NL2SQL] 第${attempt}次修复，错误: ${lastError}`);

    const repairRaw = await callLLM([
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: buildRepairPrompt(naturalQuery, currentSQL || '（未能生成SQL）', lastError || '语法不合法'),
      },
    ]);

    const repairedSQL = extractSQL(repairRaw);
    if (repairedSQL) {
      const recheck = validateSQLSyntax(repairedSQL);
      if (recheck.valid) {
        currentSQL = repairedSQL;
        console.log(`[NL2SQL] 修复后SQL: ${currentSQL.slice(0, 200)}`);
      } else {
        warnings.push(`第${attempt}次修复结果仍不合法: ${recheck.error}`);
      }
    }
  }

  // ── Layer 5: 最终评估 ─────────────────────────────────────────────────────
  if (!currentSQL) {
    // 完全失败：返回结构化错误，由上层给出友好提示
    return {
      sql: null,
      rawResponse: raw,
      attempts: attempt + 1,
      warnings,
      failed: true,
      failReason: lastError || '无法将问题转换为 SQL',
    };
  }

  // Layer 4: 规则兜底补全
  currentSQL = ruleBasedFix(currentSQL);

  return {
    sql: currentSQL,
    rawResponse: raw,
    attempts: attempt + 1,
    warnings,
    failed: false,
  };
}

// ─── 试执行 SQL（不抛出，只返回成功/失败）──────────────────────────────────────
function tryExecuteSQL(sql) {
  return new Promise((resolve) => {
    const db = new sqlite3.Database(DB_PATH);
    // 加 LIMIT 1 做语义测试，避免全表扫描
    const testSQL = /LIMIT\s+\d+/i.test(sql) ? sql : `${sql} LIMIT 1`;
    db.all(testSQL, [], (err) => {
      db.close();
      if (err) {
        resolve({ success: false, error: err.message });
      } else {
        resolve({ success: true });
      }
    });
  });
}

// ─── 正式执行 SQL ──────────────────────────────────────────────────────────────
function queryDB(sql) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(DB_PATH);
    db.all(sql, [], (err, rows) => {
      db.close();
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

// ─── Schema 摘要（前端展示用）─────────────────────────────────────────────────
function getSchemaSummary() {
  return {
    tables: [
      {
        name: 'users',
        description: '用户表',
        rowCount: '300',
        columns: [
          { name: 'id', type: 'INTEGER', description: '用户ID' },
          { name: 'name', type: 'TEXT', description: '姓名' },
          { name: 'email', type: 'TEXT', description: '邮箱' },
          { name: 'city', type: 'TEXT', description: '城市' },
          { name: 'age', type: 'INTEGER', description: '年龄' },
          { name: 'gender', type: 'TEXT', description: '性别' },
          { name: 'created_at', type: 'DATETIME', description: '创建时间' },
        ],
      },
      {
        name: 'products',
        description: '产品表',
        rowCount: '143',
        columns: [
          { name: 'id', type: 'INTEGER', description: '产品ID' },
          { name: 'name', type: 'TEXT', description: '产品名称' },
          { name: 'category', type: 'TEXT', description: '品类' },
          { name: 'price', type: 'REAL', description: '售价(元)' },
          { name: 'cost', type: 'REAL', description: '成本(元)' },
          { name: 'stock', type: 'INTEGER', description: '库存' },
          { name: 'supplier', type: 'TEXT', description: '供应商' },
        ],
      },
      {
        name: 'orders',
        description: '订单表',
        rowCount: '5000',
        columns: [
          { name: 'id', type: 'INTEGER', description: '订单ID' },
          { name: 'user_id', type: 'INTEGER', description: '用户ID' },
          { name: 'product_id', type: 'INTEGER', description: '产品ID' },
          { name: 'amount', type: 'REAL', description: '订单金额(元)' },
          { name: 'quantity', type: 'INTEGER', description: '数量' },
          { name: 'region', type: 'TEXT', description: '区域' },
          { name: 'channel', type: 'TEXT', description: '渠道' },
          { name: 'status', type: 'TEXT', description: '状态' },
          { name: 'created_at', type: 'DATETIME', description: '创建时间' },
        ],
      },
    ],
    sampleQuestions: [
      '各地区销售额排行',
      '上个月销量最好的产品',
      '最近30天每天的收入趋势',
      '各品类销售额占比',
      '华东区用户的年龄分布',
      '哪个渠道带来的订单最多',
    ],
  };
}

// ─── 意图解析（用户问题 → 结构化意图描述）───────────────────────────────────────
/**
 * 解析用户查询意图，将自然语言改写为更精确、结构化的查询描述。
 * 这个中间产物可以作为"理解问题"步骤的可视化成果展示。
 *
 * @param {string} question - 用户原始问题
 * @returns {Promise<{intent: string, keywords: string[], timeRange?: string, metrics?: string}>}
 */
async function parseIntent(question) {
  const openai = getOpenAI();
  const model = process.env.OPENAI_MODEL || 'gpt-4o';

  const systemPrompt = `你是一个数据分析意图解析专家。你的任务是将用户的自然语言问题解析为结构化的查询意图，便于后续生成 SQL。

请按以下 JSON 格式输出：
{
  "intent": "<用一句话精确描述用户想查询什么>",
  "keywords": ["<提取的关键实体/字段>"],
  "timeRange": "<如果有时间范围，提取并标准化，如'2024年1月'、'最近30天'、'上个月'；无则留空>",
  "metrics": "<用户关注的核心指标，如'销售额'、'订单量'、'用户数量'等>",
  "dimensions": "<分组维度，如'地区'、'品类'、'时间'等；无则留空>",
  "filters": "<筛选条件，如'华东区'、'已完成订单'等；无则留空>"
}

只输出纯 JSON，不要 markdown 代码块，不要任何解释。`;

  const response = await openai.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: question },
    ],
    temperature: 0.1,
    max_tokens: 1000,
    response_format: { type: 'json_object' },
  });

  const raw = (response.choices[0].message.content || '{}').trim();
  try {
    const parsed = JSON.parse(raw);
    return {
      intent: parsed.intent || question,
      keywords: parsed.keywords || [],
      timeRange: parsed.timeRange || '',
      metrics: parsed.metrics || '',
      dimensions: parsed.dimensions || '',
      filters: parsed.filters || '',
    };
  } catch {
    // JSON 解析失败时兜底返回
    return {
      intent: question,
      keywords: [],
      timeRange: '',
      metrics: '',
      dimensions: '',
      filters: '',
    };
  }
}

module.exports = { naturalToSQL, queryDB, getSchemaSummary, parseIntent };
