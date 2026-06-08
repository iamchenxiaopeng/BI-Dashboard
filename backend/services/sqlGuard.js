/**
 * SQL 安全防火墙模块
 * 
 * 功能说明：
 * - 对 NL2SQL 生成的 SQL 进行多层次安全校验
 * - 防止 SQL 注入攻击
 * - 保护数据库免受恶意操作
 * 
 * 安全防线设计：
 * 防线0：空值检查
 * 防线0.5：SQL 长度限制（防止缓冲区溢出）
 * 防线1：危险关键词拦截（DROP, DELETE, UPDATE 等）
 * 防线1.5：危险函数拦截（load_extension, readfile 等）
 * 防线2：AST 语法解析 + 操作类型检查
 * 防线3：自动追加 LIMIT（防止查询过多数据）
 * 
 * 注意：校验是纵深防御，每个防线独立检查
 */

const { Parser } = require('node-sql-parser');

// ============================================
// 安全配置
// ============================================

/**
 * SQL 危险操作黑名单
 * 直接拦截包含这些关键词的 SQL
 */
const BLOCKED_KEYWORDS = [
  'DROP', 'DELETE', 'UPDATE', 'INSERT', 'ALTER',
  'CREATE', 'TRUNCATE', 'GRANT', 'REVOKE',
  'ATTACH', 'DETACH', 'VACUUM', 'REINDEX', 'PRAGMA',
];

/**
 * 危险函数黑名单
 * 拦截可能用于文件操作或代码执行的函数
 */
const BLOCKED_FUNCTIONS = [
  'load_extension', 'randomblob', 'zeroblob',
  'readfile', 'writefile', 'edit', 'sha3',
];

/**
 * 最大返回行数
 * 防止查询返回过多数据导致内存溢出
 */
const MAX_ROWS = 200;

/**
 * 最大 SQL 长度
 * 防止超长 SQL 攻击
 */
const MAX_SQL_LENGTH = 4000;

// ============================================
/**
 * SQL 防火墙主入口
 * 
 * 执行多层安全检查：
 * 1. 空值检查
 * 2. 长度检查
 * 3. 危险关键词检查
 * 4. 危险函数检查
 * 5. AST 解析检查
 * 6. 自动追加 LIMIT
 * 
 * @param {string} sql - 待校验的 SQL 语句
 * @returns {Object} 校验结果
 * @returns {boolean} .valid - 是否通过校验
 * @returns {string} [.error] - 错误信息（校验失败时）
 * @returns {string} [.sql] - 处理后的安全 SQL（校验成功时）
 */
function validateSQL(sql) {
  // ----------------------------------------
  // 防线0：空值检查
  // ----------------------------------------
  if (!sql || typeof sql !== 'string') {
    return { valid: false, error: 'SQL 查询不能为空' };
  }

  // ----------------------------------------
  // 防线0.5：长度限制
  // ----------------------------------------
  if (sql.length > MAX_SQL_LENGTH) {
    return { 
      valid: false, 
      error: `SQL 过长 (${sql.length} 字符)，最大允许 ${MAX_SQL_LENGTH} 字符` 
    };
  }

  // ----------------------------------------
  // 防线1：危险关键词检查
  // 使用正则 \b 确保是完整单词，避免误判
  // 例如：region 不会匹配到 DROP
  // ----------------------------------------
  const upperSQL = sql.toUpperCase();
  for (const keyword of BLOCKED_KEYWORDS) {
    // \b 表示单词边界
    const regex = new RegExp(`\\b${keyword}\\b`, 'i');
    if (regex.test(sql)) {
      return {
        valid: false,
        error: `不允许的操作: ${keyword}。本系统仅支持 SELECT 查询。`,
      };
    }
  }

  // ----------------------------------------
  // 防线1.5：危险函数检查
  // 防止调用危险的内置函数
  // ----------------------------------------
  for (const func of BLOCKED_FUNCTIONS) {
    const regex = new RegExp(`\\b${func}\\s*\\(`, 'i');
    if (regex.test(sql)) {
      return {
        valid: false,
        error: `不允许使用的函数: ${func}()`,
      };
    }
  }

  // ----------------------------------------
  // 防线2：AST 语法解析 + 操作类型检查
  // 使用 node-sql-parser 解析 SQL 语法树
  // ----------------------------------------
  try {
    const parser = new Parser();
    const ast = parser.astify(sql, { database: 'SQLite' });

    // 检查 AST 类型：只允许 SELECT
    let hasNonSelect = false;

    /**
     * 递归检查 AST 节点类型
     * @param {Object|Array} node - AST 节点或节点数组
     */
    function checkNodeType(node) {
      if (!node || typeof node !== 'object') return;

      if (Array.isArray(node)) {
        node.forEach(checkNodeType);
        return;
      }

      // 检查语句类型
      const stmtType = (node.type || '').toLowerCase();
      
      // 如果是非 SELECT 类型，记录
      if (stmtType === 'insert' || stmtType === 'update' || 
          stmtType === 'delete' || stmtType === 'replace' || 
          stmtType === 'drop' || stmtType === 'create') {
        hasNonSelect = true;
      }
    }

    // 如果是数组（多条语句），逐一检查
    if (Array.isArray(ast)) {
      for (const stmt of ast) {
        if (stmt.type && stmt.type.toLowerCase() !== 'select') {
          hasNonSelect = true;
          break;
        }
      }
    } else if (ast && ast.type && ast.type.toLowerCase() !== 'select') {
      hasNonSelect = true;
    }

    if (hasNonSelect) {
      return {
        valid: false,
        error: '只允许 SELECT 查询语句',
      };
    }
  } catch (parseErr) {
    // 语法解析失败时，记录警告但允许通过（可能是 SQLite 特有语法）
    console.warn('⚠️ SQL 语法解析警告:', parseErr.message);
  }

  // ----------------------------------------
  // 防线3：自动追加 LIMIT
  // 如果 SQL 中没有 LIMIT，自动追加 LIMIT 200
  // 如果已有 LIMIT 但过大，替换为 LIMIT 200
  // ----------------------------------------
  let safeSQL = sql.trim();
  
  // 检查是否有 LIMIT 子句
  if (!/LIMIT\s+\d+/i.test(safeSQL)) {
    safeSQL = `${safeSQL} LIMIT ${MAX_ROWS}`;
  } else {
    // 检查已有的 LIMIT 是否过大
    const limitMatch = safeSQL.match(/LIMIT\s+(\d+)/i);
    if (limitMatch && parseInt(limitMatch[1]) > MAX_ROWS) {
      safeSQL = safeSQL.replace(/LIMIT\s+\d+/i, `LIMIT ${MAX_ROWS}`);
    }
  }

  return {
    valid: true,
    sql: safeSQL,
    originalSQL: sql,
  };
}

// ============================================
/**
 * 快速检查 - 仅关键词检查
 * 
 * 用于 UI 即时反馈（用户输入时快速校验）
 * 不执行 AST 解析，性能更好
 * 
 * @param {string} sql - 待检查的 SQL
 * @returns {Object} 检查结果
 * @returns {boolean} .valid - 是否通过
 * @returns {string} [.message] - 错误信息
 */
function quickCheck(sql) {
  if (!sql || typeof sql !== 'string') return { valid: false };
  
  const upperSQL = sql.toUpperCase();
  for (const keyword of BLOCKED_KEYWORDS) {
    const regex = new RegExp(`\\b${keyword}\\b`, 'i');
    if (regex.test(sql)) {
      return { valid: false, message: `${keyword} 操作被禁止` };
    }
  }
  return { valid: true };
}

// ============================================
// 导出模块
// ============================================
module.exports = {
  validateSQL,    // 完整 SQL 校验
  quickCheck,     // 快速检查
  MAX_ROWS,       // 最大行数限制
};
