/**
 * 数据库连接管理器
 * 
 * 支持多种数据源类型：
 * - sqlite: SQLite 文件数据库
 * - mysql: MySQL 数据库
 * - postgresql: PostgreSQL 数据库
 * - csv: CSV 文件（内存数据库）
 * 
 * 数据源配置存储在 config/datasources.json
 */

const sqlite3 = require('sqlite3').verbose();
const mysql = require('mysql2/promise');
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const XLSX = require('xlsx');

// 配置文件的绝对路径（无论在哪个目录启动服务都能正确找到）
const CONFIG_PATH = path.resolve(__dirname, '..', 'datasources.json');

// 当前活跃的数据源缓存
let activeSource = null;
let csvDataCache = {}; // CSV 数据源的内存缓存

// 内存配置缓存（沙箱环境下文件写入可能受限，优先使用内存缓存）
let inMemoryConfig = null;

// ============================================
// 配置文件读写
// ============================================

function loadConfig() {
  // 优先返回内存缓存
  if (inMemoryConfig) return JSON.parse(JSON.stringify(inMemoryConfig));

  // 尝试从文件读取
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      inMemoryConfig = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return JSON.parse(JSON.stringify(inMemoryConfig));
    }
  } catch (e) {
    console.warn('[CONFIG] 文件读取失败，使用内存默认配置:', e.message);
  }

  // 使用默认配置
  const defaultConfig = [
    {
      id: 'sqlite-default',
      name: 'SQLite 默认数据库',
      type: 'sqlite',
      active: true,
      config: { path: './database/bi_dashboard.db' }
    }
  ];
  inMemoryConfig = defaultConfig;
  saveConfig(defaultConfig);
  return JSON.parse(JSON.stringify(defaultConfig));
}

function saveConfig(config) {
  // 始终更新内存缓存
  inMemoryConfig = config;

  // 尝试写入文件（沙箱环境下可能失败，静默处理）
  try {
    const dir = path.dirname(CONFIG_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
  } catch (e) {
    console.warn('[CONFIG] 文件写入失败（将使用内存缓存）:', e.message);
  }
}

// ============================================
// 获取所有数据源
// ============================================
function getDatasources() {
  return loadConfig();
}

// ============================================
// 获取当前活跃数据源
// ============================================
function getActiveDatasource() {
  const config = loadConfig();
  return config.find(ds => ds.active) || config[0] || null;
}

// ============================================
// 切换数据源（设置 active）
// ============================================
function setActiveDatasource(id) {
  const config = loadConfig();
  let found = false;
  for (const ds of config) {
    if (ds.id === id) {
      ds.active = true;
      found = true;
    } else {
      ds.active = false;
    }
  }
  if (!found) throw new Error(`数据源 ${id} 不存在`);
  saveConfig(config);
  activeSource = null; // 清除缓存，下次查询时重新连接
  return config.find(ds => ds.id === id);
}

// ============================================
// 添加数据源
// ============================================
function addDatasource(ds) {
  const config = loadConfig();
  if (config.find(d => d.id === ds.id)) {
    throw new Error(`数据源 ID ${ds.id} 已存在`);
  }
  config.push(ds);
  saveConfig(config);
  return ds;
}

// ============================================
// 删除数据源
// ============================================
function removeDatasource(id) {
  const config = loadConfig();
  const idx = config.findIndex(d => d.id === id);
  if (idx === -1) throw new Error(`数据源 ${id} 不存在`);
  if (config[idx].active && config.length > 1) {
    // 如果删除的是活跃数据源，激活第一个剩下的
    const next = config.find((_, i) => i !== idx);
    if (next) next.active = true;
  }
  config.splice(idx, 1);
  saveConfig(config);
  activeSource = null;
}

// ============================================
// 更新数据源配置（用于缓存 LLM 生成的推荐问题等）
// ============================================
function updateDatasource(id, updates) {
  const config = loadConfig();
  const idx = config.findIndex(d => d.id === id);
  if (idx === -1) {
    console.warn(`[CONFIG] 更新数据源失败：ID ${id} 不存在`);
    return null;
  }
  // 合并更新
  config[idx] = { ...config[idx], ...updates };
  saveConfig(config);
  // 如果更新的是当前活跃数据源，同步更新缓存
  if (config[idx].active) {
    activeSource = config[idx];
  }
  return config[idx];
}

// ============================================
// 测试数据源连接
// ============================================
async function testConnection(ds) {
  try {
    switch (ds.type) {
      case 'sqlite': {
        const dbPath = path.resolve(__dirname, '..', ds.config.path || './database/bi_dashboard.db');
        await new Promise((resolve, reject) => {
          const db = new sqlite3.Database(dbPath, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
        return { success: true, message: 'SQLite 连接成功' };
      }
      case 'mysql': {
        const conn = await mysql.createConnection({
          host: ds.config.host,
          port: ds.config.port || 3306,
          user: ds.config.user,
          password: ds.config.password,
          database: ds.config.database,
          connectTimeout: 5000,
        });
        await conn.ping();
        await conn.end();
        return { success: true, message: 'MySQL 连接成功' };
      }
      case 'postgresql': {
        const pool = new Pool({
          host: ds.config.host,
          port: ds.config.port || 5432,
          user: ds.config.user,
          password: ds.config.password,
          database: ds.config.database,
          connectionTimeoutMillis: 5000,
        });
        await pool.query('SELECT 1');
        await pool.end();
        return { success: true, message: 'PostgreSQL 连接成功' };
      }
      case 'csv': {
        // CSV 数据源：检查文件是否存在
        const filePath = ds.config.path;
        if (!fs.existsSync(filePath)) {
          return { success: false, message: `CSV 文件不存在: ${path.basename(filePath)}` };
        }
        return { success: true, message: 'CSV 文件可访问' };
      }
      default:
        return { success: false, message: `不支持的数据源类型: ${ds.type}` };
    }
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ============================================
// 执行查询（统一接口）
// ============================================
async function query(sql, params = []) {
  const ds = getActiveDatasource();
  if (!ds) throw new Error('没有配置数据源');

  console.log(`[DB] 数据源: ${ds.name} (${ds.type}), SQL: ${sql.slice(0, 100)}`);

  switch (ds.type) {
    case 'sqlite':
      return querySQLite(ds, sql, params);
    case 'mysql':
      return queryMySQL(ds, sql, params);
    case 'postgresql':
      return queryPostgreSQL(ds, sql, params);
    case 'csv':
      return queryCSV(ds, sql);
    default:
      throw new Error(`不支持的数据源类型: ${ds.type}`);
  }
}

// ============================================
// SQLite 查询
// ============================================
function querySQLite(ds, sql, params) {
  return new Promise((resolve, reject) => {
    const dbPath = path.resolve(__dirname, '..', ds.config.path || './database/bi_dashboard.db');
    const db = new sqlite3.Database(dbPath);
    db.all(sql, params, (err, rows) => {
      db.close();
      if (err) reject(err);
      else resolve({ rows, rowCount: rows.length });
    });
  });
}

// ============================================
// MySQL 查询
// ============================================
async function queryMySQL(ds, sql, params) {
  const conn = await mysql.createConnection({
    host: ds.config.host,
    port: ds.config.port || 3306,
    user: ds.config.user,
    password: ds.config.password,
    database: ds.config.database,
  });
  try {
    const [rows] = await conn.execute(sql, params);
    return { rows, rowCount: rows.length };
  } finally {
    await conn.end();
  }
}

// ============================================
// PostgreSQL 查询
// ============================================
async function queryPostgreSQL(ds, sql, params) {
  const pool = new Pool({
    host: ds.config.host,
    port: ds.config.port || 5432,
    user: ds.config.user,
    password: ds.config.password,
    database: ds.config.database,
  });
  try {
    const result = await pool.query(sql, params);
    return { rows: result.rows, rowCount: result.rowCount };
  } finally {
    await pool.end();
  }
}

// ============================================
// CSV 查询（简易 SQL 解析器）
// 支持文件模式和内存模式（config.content 存在时使用内存模式）
// ============================================
async function queryCSV(ds, sql) {
  // 简易实现：支持 SELECT * FROM <table> [WHERE ...] [LIMIT ...]
  // 完整实现需要解析 SQL，这里先做简单版本
  
  const tableName = ds.config.tableName || 'data';
  
  // 解析 SQL 获取 LIMIT
  const limitMatch = sql.match(/LIMIT\s+(\d+)/i);
  const limit = limitMatch ? parseInt(limitMatch[1]) : 1000;
  
  // 读取 CSV 数据（文件模式或内存模式）
  let rows;
  if (ds.config.content) {
    // 内存模式：从 base64 内容解码
    const csvText = Buffer.from(ds.config.content, 'base64').toString('utf8');
    rows = await new Promise((resolve, reject) => {
      const results = [];
      const { Readable } = require('stream');
      Readable.from(csvText)
        .pipe(csv())
        .on('data', (data) => results.push(data))
        .on('end', () => resolve(results))
        .on('error', reject);
    });
  } else {
    // 文件模式：从文件读取
    const filePath = ds.config.path;
    rows = await new Promise((resolve, reject) => {
      const results = [];
      fs.createReadStream(filePath)
        .pipe(csv())
        .on('data', (data) => results.push(data))
        .on('end', () => resolve(results))
        .on('error', reject);
    });
  }
  
  // 返回限制行数
  const limitedRows = rows.slice(0, limit);
  return { rows: limitedRows, rowCount: limitedRows.length };
}

// ============================================
// 获取数据源的 Schema 信息
// ============================================
async function getSchema(ds) {
  switch (ds.type) {
    case 'sqlite':
      return getSQLiteSchema(ds);
    case 'mysql':
      return getMySQLSchema(ds);
    case 'postgresql':
      return getPostgreSQLSchema(ds);
    case 'csv':
      return getCSVSchema(ds);
    default:
      throw new Error(`不支持的数据源类型: ${ds.type}`);
  }
}

async function getSQLiteSchema(ds) {
  const dbPath = path.resolve(__dirname, '..', ds.config.path || './database/bi_dashboard.db');
  const tables = await new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbPath);
    db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'", [], (err, rows) => {
      db.close();
      if (err) reject(err);
      else resolve(rows.map(r => r.name));
    });
  });
  
  const schema = { tables: [] };
  for (const tableName of tables) {
    const columns = await new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      db.all(`PRAGMA table_info(${tableName})`, [], (err, rows) => {
        db.close();
        if (err) reject(err);
        else resolve(rows);
      });
    });
    
    const countResult = await new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      db.get(`SELECT COUNT(*) as cnt FROM ${tableName}`, [], (err, row) => {
        db.close();
        if (err) resolve({ cnt: '?' });
        else resolve(row);
      });
    });
    
    schema.tables.push({
      name: tableName,
      rowCount: String(countResult.cnt),
      columns: columns.map(col => ({
        name: col.name,
        type: col.type,
        description: col.name,
      })),
    });
  }
  return schema;
}

async function getMySQLSchema(ds) {
  const conn = await mysql.createConnection({
    host: ds.config.host,
    port: ds.config.port || 3306,
    user: ds.config.user,
    password: ds.config.password,
    database: ds.config.database,
  });
  try {
    const [tables] = await conn.query('SHOW TABLES');
    const tableNameKey = Object.keys(tables[0])[0];
    
    const schema = { tables: [] };
    for (const row of tables) {
      const tableName = row[tableNameKey];
      const [columns] = await conn.query(`SHOW COLUMNS FROM ${tableName}`);
      const [countResult] = await conn.query(`SELECT COUNT(*) as cnt FROM ${tableName}`);
      
      schema.tables.push({
        name: tableName,
        rowCount: String(countResult[0].cnt),
        columns: columns.map(col => ({
          name: col.Field,
          type: col.Type,
          description: col.Field,
        })),
      });
    }
    return schema;
  } finally {
    await conn.end();
  }
}

async function getPostgreSQLSchema(ds) {
  const pool = new Pool({
    host: ds.config.host,
    port: ds.config.port || 5432,
    user: ds.config.user,
    password: ds.config.password,
    database: ds.config.database,
  });
  try {
    const result = await pool.query(`
      SELECT tablename FROM pg_tables 
      WHERE schemaname = 'public'
    `);
    
    const schema = { tables: [] };
    for (const row of result.rows) {
      const tableName = row.tablename;
      const columnsResult = await pool.query(`
        SELECT column_name, data_type 
        FROM information_schema.columns 
        WHERE table_name = $1 AND table_schema = 'public'
      `, [tableName]);
      
      const countResult = await pool.query(`SELECT COUNT(*) as cnt FROM "${tableName}"`);
      schema.tables.push({
        name: tableName,
        rowCount: String(countResult.rows[0].cnt),
        columns: columnsResult.rows.map(col => ({
          name: col.column_name,
          type: col.data_type,
          description: col.column_name,
        })),
      });
    }
    return schema;
  } finally {
    await pool.end();
  }
}

async function getCSVSchema(ds) {
  const tableName = ds.config.tableName || 'data';
  
  // 内存模式或文件模式读取第一行
  let firstRow;
  if (ds.config.content) {
    const csvText = Buffer.from(ds.config.content, 'base64').toString('utf8');
    firstRow = await new Promise((resolve, reject) => {
      let done = false;
      const { Readable } = require('stream');
      Readable.from(csvText)
        .pipe(csv())
        .on('data', (data) => {
          if (!done) {
            done = true;
            resolve(data);
          }
        })
        .on('end', () => resolve(null))
        .on('error', reject);
    });
  } else {
    const filePath = ds.config.path;
    firstRow = await new Promise((resolve, reject) => {
      let done = false;
      fs.createReadStream(filePath)
        .pipe(csv())
        .on('data', (data) => {
          if (!done) {
            done = true;
            resolve(data);
          }
        })
        .on('end', () => resolve(null))
        .on('error', reject);
    });
  }
  
  if (!firstRow) return { tables: [] };
  
  const columns = Object.keys(firstRow).map(key => ({
    name: key,
    type: 'TEXT',
    description: key,
  }));
  
  // 内存模式或文件模式计算行数
  let rowCount;
  if (ds.config.content) {
    const csvText = Buffer.from(ds.config.content, 'base64').toString('utf8');
    rowCount = await new Promise((resolve, reject) => {
      let count = 0;
      const { Readable } = require('stream');
      Readable.from(csvText)
        .pipe(csv())
        .on('data', () => count++)
        .on('end', () => resolve(count))
        .on('error', reject);
    });
  } else {
    const filePath = ds.config.path;
    rowCount = await new Promise((resolve, reject) => {
      let count = 0;
      fs.createReadStream(filePath)
        .pipe(csv())
        .on('data', () => count++)
        .on('end', () => resolve(count))
        .on('error', reject);
    });
  }
  
  return {
    tables: [{
      name: tableName,
      rowCount: String(rowCount),
      columns,
    }]
  };
}

module.exports = {
  getDatasources,
  getActiveDatasource,
  setActiveDatasource,
  addDatasource,
  removeDatasource,
  updateDatasource,
  testConnection,
  query,
  getSchema,
};
