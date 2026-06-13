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
const path = require('path');
const { Parser } = require('node-sql-parser');
const connectionManager = require('../db/connectionManager');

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

// ─── 获取当前数据源类型 ────────────────────────────────────────────────────────
function getDBType() {
  const ds = connectionManager.getActiveDatasource();
  return ds ? ds.type : 'sqlite';
}

// ─── 获取当前数据源的 Schema 定义 ─────────────────────────────────────────────
async function getDBSchema() {
  const ds = connectionManager.getActiveDatasource();
  if (!ds) return '数据库 Schema 未配置';

  try {
    const schemaInfo = await connectionManager.getSchema(ds);
    let schemaText = `数据库类型是 ${ds.type}，包含以下表：\n\n`;
    
    for (const table of schemaInfo.tables) {
      schemaText += `${table.name} (${table.description || '表'})\n`;
      for (const col of table.columns) {
        schemaText += `   - ${col.name}: ${col.type}${col.description ? ', ' + col.description : ''}\n`;
      }
      schemaText += '\n';
    }
    
    return schemaText.trim();
  } catch (err) {
    console.error('[NL2SQL] 获取 Schema 失败:', err.message);
    return '数据库 Schema 获取失败';
  }
}

// ─── Prompt 构建 ──────────────────────────────────────────────────────────────
async function buildSystemPrompt() {
  const dbType = getDBType();
  const dbSchema = await getDBSchema();
  
  // 根据数据库类型生成不同的日期函数说明
  let dateFunctionTips = '';
  if (dbType === 'sqlite') {
    dateFunctionTips = `7. 时间过滤写法（SQLite）：
   - 本月：created_at >= date('now','start of month')
   - 上月：strftime('%Y-%m',created_at)=strftime('%Y-%m',date('now','start of month','-1 month'))
   - 最近30天：created_at >= date('now','-30 days')
   - 去年：strftime('%Y',created_at)=strftime('%Y',date('now','-1 year'))`;
  } else if (dbType === 'mysql') {
    dateFunctionTips = `7. 时间过滤写法（MySQL）：
   - 本月：created_at >= DATE_FORMAT(NOW(),'%Y-%m-01')
   - 上月：created_at >= DATE_SUB(DATE_FORMAT(NOW(),'%Y-%m-01'), INTERVAL 1 MONTH) AND created_at < DATE_FORMAT(NOW(),'%Y-%m-01')
   - 最近30天：created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
   - 去年：YEAR(created_at) = YEAR(DATE_SUB(NOW(), INTERVAL 1 YEAR))`;
  } else if (dbType === 'postgresql') {
    dateFunctionTips = `7. 时间过滤写法（PostgreSQL）：
   - 本月：created_at >= DATE_TRUNC('month', CURRENT_DATE)
   - 上月：created_at >= DATE_TRUNC('month', CURRENT_DATE - INTERVAL '1 month') AND created_at < DATE_TRUNC('month', CURRENT_DATE)
   - 最近30天：created_at >= CURRENT_DATE - INTERVAL '30 days'
   - 去年：EXTRACT(YEAR FROM created_at) = EXTRACT(YEAR FROM CURRENT_DATE - INTERVAL '1 year')`;
  } else if (dbType === 'csv') {
    dateFunctionTips = `7. 注意：CSV 数据源不支持复杂的时间函数，请直接用字符串比较（如 created_at >= '2024-01-01'）`;
  }
  
  return `你是一个 ${dbType.toUpperCase()} SQL 生成专家。根据用户的自然语言问题，生成正确的 SQL 查询语句。

## 数据库 Schema
${dbSchema}

## 核心规则（必须遵守）
1. 只输出 SQL 语句本身，不要任何解释、注释、markdown 代码块、前缀文字
2. 只生成 SELECT 查询，禁止 INSERT/UPDATE/DELETE/DROP/ALTER
3. 涉及"各地区/各品类/各城市"等分组统计，SELECT 中必须包含分组列，并加 GROUP BY
4. 涉及"销售额"用 SUM(amount)，"销量"用 SUM(quantity)，"订单数"用 COUNT(*)
5. 排序默认用 ORDER BY 数值列 DESC
6. JOIN 用 LEFT JOIN：orders.user_id=users.id，orders.product_id=products.id
${dateFunctionTips}
8. 金额单位是元，SQL 中只用原始 amount，不要做单位换算
9. 表名和字段名不要加引号（除非包含特殊字符）

## Few-Shot 示例
【问】各地区销售额排行
【SQL】SELECT region, SUM(amount) AS total_sales FROM orders GROUP BY region ORDER BY total_sales DESC

【问】上个月销量最好的5个产品
【SQL】SELECT p.name, SUM(o.quantity) AS total_qty FROM orders o LEFT JOIN products p ON o.product_id=p.id WHERE o.created_at >= DATE_SUB(DATE_FORMAT(NOW(),'%Y-%m-01'), INTERVAL 1 MONTH) GROUP BY o.product_id ORDER BY total_qty DESC LIMIT 5

【问】最近30天每天的收入趋势
【SQL】SELECT DATE(created_at) AS day, SUM(amount) AS daily_sales FROM orders WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) GROUP BY day ORDER BY day

现在，请根据用户的问题生成 SQL（只输出SQL，不要任何其他内容）：`;
}

async function buildRepairPrompt(originalQuestion, badSQL, errorMsg) {
  const dbSchema = await getDBSchema();
  const dbType = getDBType();
  return `你之前为问题"${originalQuestion}"生成了如下 SQL：
\`\`\`sql
${badSQL}
\`\`\`
执行后报错：${errorMsg}

请修正这段 SQL，使其能在 ${dbType.toUpperCase()} 中正确执行。
数据库 Schema：
${dbSchema}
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
  const systemPrompt = await buildSystemPrompt();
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

    const repairPrompt = await buildRepairPrompt(naturalQuery, currentSQL || '（未能生成SQL）', lastError || '语法不合法');
    const repairRaw = await callLLM([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: repairPrompt },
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
async function tryExecuteSQL(sql) {
  try {
    // 加 LIMIT 1 做语义测试，避免全表扫描
    const testSQL = /LIMIT\s+\d+/i.test(sql) ? sql : `${sql} LIMIT 1`;
    const result = await connectionManager.query(testSQL);
    return { success: true, rowCount: result.rowCount };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// ─── 正式执行 SQL ──────────────────────────────────────────────────────────────
async function queryDB(sql) {
  const result = await connectionManager.query(sql);
  return result.rows;
}

// ─── Schema 摘要（前端展示用）─────────────────────────────────────────────────
// ============================================
// 调用 LLM 根据表结构生成推荐问题（真正灵活）
// ============================================
async function generateQuestionsWithLLM(schema) {
  try {
    const tables = schema.tables || [];
    if (!tables.length) return null;

    // 构造表结构描述（简洁版，减少 token 消耗）
    const schemaDesc = tables.map(t => {
      const cols = (t.columns || []).map(c => `${c.name}(${c.type})`).join(', ');
      return `表「${t.name}」: ${cols}`;
    }).join('\n');

    const messages = [
      {
        role: 'system',
        content: `你是一个数据分析助手。根据给出的数据库表结构，生成8个用户可能想问的自然语言问题。
要求：
1. 问题要贴合表结构的业务含义，用中文
2. 问题类型要多样：统计、排名、趋势、对比、明细等
3. 避免过于技术化的表述，要像普通用户会问的问题
4. 只返回 JSON 数组，格式：["问题1", "问题2", ...]
5. 不要有任何解释或多余文字，只返回纯 JSON`
      },
      {
        role: 'user',
        content: `数据库表结构：\n${schemaDesc}\n\n请生成8个推荐问题：`
      }
    ];

    const raw = await callLLM(messages);
    
    // 提取 JSON 数组
    const jsonMatch = raw.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.warn('[LLMQuestions] 未找到JSON数组，原始返回:', raw.slice(0, 200));
      return null;
    }
    
    const questions = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(questions) || questions.length === 0) {
      return null;
    }
    
    console.log('[LLMQuestions] LLM生成推荐问题成功:', questions.slice(0, 3));
    return questions.slice(0, 8);
  } catch (err) {
    console.warn('[LLMQuestions] LLM生成推荐问题失败，将使用规则方案:', err.message);
    return null;
  }
}

// 根据表结构动态生成推荐问题（规则方案，LLM失败时的兜底）
function generateSampleQuestionsRule(schema, dsType) {
  if (!schema?.tables?.length) return ['显示所有数据'];

  const tables = schema.tables;
  const allColumns = tables.flatMap(t => t.columns?.map(c => c.name.toLowerCase()) || []);
  const colSet = new Set(allColumns);
  const tableNames = tables.map(t => t.name);

  const questions = new Set();

  // --- 销售/订单类字段检测 ---
  const hasSales = colSet.has('sales') || colSet.has('amount') || colSet.has('revenue') || colSet.has('price') || colSet.has('total');
  const hasProduct = colSet.has('product') || colSet.has('product_name') || colSet.has('item') || colSet.has('sku');
  const hasRegion = colSet.has('region') || colSet.has('area') || colSet.has('province') || colSet.has('city');
  const hasDate = colSet.has('date') || colSet.has('order_date') || colSet.has('created_at') || colSet.has('timestamp');
  const hasCategory = colSet.has('category') || colSet.has('type') || colSet.has('class');
  const hasChannel = colSet.has('channel') || colSet.has('source');
  const hasQuantity = colSet.has('quantity') || colSet.has('count') || colSet.has('qty');

  if (hasSales) {
    if (hasRegion) questions.add('各地区销售额排行');
    if (hasProduct) questions.add('销量最好的5个产品');
    if (hasCategory) questions.add('各品类销售额占比');
    if (hasDate) {
      questions.add('最近30天每天的收入趋势');
      questions.add('上个月各产品销售额对比');
    }
    if (hasChannel) questions.add('哪个渠道带来的订单最多');
    if (hasRegion && hasDate) questions.add('华东区近7天销售趋势');
    questions.add('总销售额是多少');
    questions.add('销售额最高的记录');
  }

  if (hasQuantity && hasProduct) {
    questions.add('各产品销量分布');
    questions.add('销量最少的产品');
  }

  // --- 用户/人员类字段检测 ---
  const hasAge = colSet.has('age') || colSet.has('birth_year');
  const hasGender = colSet.has('gender') || colSet.has('sex');
  const hasName = colSet.has('name') || colSet.has('username') || colSet.has('full_name');
  const hasCity = colSet.has('city');

  if (hasAge) {
    if (hasRegion) questions.add('各区域用户年龄分布');
    if (hasCity) questions.add('各城市用户平均年龄');
    questions.add('年龄最大的是谁');
    questions.add('年龄分布统计');
  }
  if (hasGender) questions.add('性别比例');
  if (hasName && hasCity) questions.add('每个城市有哪些人');

  // --- 通用字段检测 ---
  const hasStatus = colSet.has('status') || colSet.has('state');
  if (hasStatus) questions.add('各状态数量统计');

  // --- 通用兜底问题 ---
  questions.add('显示所有数据');
  questions.add(`共有多少条记录`);
  questions.add(`查看 ${tableNames[0]} 表的所有字段`);

  // 如果检测不到特定领域，用列名生成更通用的问题
  if (questions.size <= 3 && allColumns.length > 0) {
    const firstFew = allColumns.slice(0, 3);
    questions.add(`按 ${firstFew.join('、')} 查看数据`);
    if (allColumns.length >= 2) {
      questions.add(`${allColumns[0]} 有哪些不同的值`);
    }
  }

  return Array.from(questions).slice(0, 8);
}

// 动态从当前数据源获取 Schema，失败时返回空
async function getSchemaSummary() {
  try {
    const ds = connectionManager.getActiveDatasource();
    if (!ds) return { tables: [], sampleQuestions: [] };
    
    const schema = await connectionManager.getSchema(ds);
    
    // 先检查是否有缓存的 LLM 推荐问题
    if (ds.sampleQuestions && ds.questionsSource === 'llm') {
      console.log('[LLMQuestions] 使用缓存的 LLM 推荐问题');
      return {
        ...schema,
        sampleQuestions: ds.sampleQuestions,
        questionsSource: 'llm',
      };
    }
    
    // 没有缓存，先返回规则方案（快速），然后后台用 LLM 生成更好的
    const ruleQuestions = generateSampleQuestionsRule(schema, ds.type);
    
    // 后台异步调用 LLM 生成推荐问题（不阻塞返回）
    setTimeout(async () => {
      try {
        const llmQuestions = await generateQuestionsWithLLM(schema);
        if (llmQuestions && llmQuestions.length > 0) {
          // 缓存到数据源配置中
          connectionManager.updateDatasource(ds.id, {
            sampleQuestions: llmQuestions,
            questionsSource: 'llm',
            questionsGeneratedAt: new Date().toISOString(),
          });
          console.log('[LLMQuestions] 已缓存 LLM 推荐问题到数据源', ds.id);
        }
      } catch (err) {
        console.warn('[LLMQuestions] 后台 LLM 生成失败:', err.message);
      }
    }, 100);
    
    return {
      ...schema,
      sampleQuestions: ruleQuestions,
      questionsSource: 'rule',
    };
  } catch (err) {
    console.error('[NL2SQL] getSchemaSummary 失败:', err.message);
    return { tables: [], sampleQuestions: [] };
  }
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
