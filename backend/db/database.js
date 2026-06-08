/**
 * 数据库管理模块
 * 
 * 功能说明：
 * - 管理 SQLite 数据库连接
 * - 初始化数据库表结构（users、products、orders）
 * - 提供统一的查询和执行接口
 * 
 * 数据库文件路径：通过 DB_PATH 环境变量配置，默认为 ../database/bi_dashboard.db
 */

// 引入 SQLite3 数据库驱动（verbose 模式开启详细错误信息）
const sqlite3 = require('sqlite3').verbose();
// 引入 path 模块（处理文件路径）
const path = require('path');
// 引入 fs 模块（文件系统操作，用于创建目录）
const fs = require('fs');

// 数据库文件路径配置
// 环境变量 DB_PATH 优先，否则使用默认路径
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../database/bi_dashboard.db');

// ============================================
// 数据库目录初始化
// 确保数据库文件所在目录存在
// ============================================
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  // recursive: true 表示递归创建多层目录
  fs.mkdirSync(dbDir, { recursive: true });
}

// ============================================
// 创建数据库连接
// 使用 sqlite3.Database 创建同步连接
// ============================================
const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    // 连接失败时输出错误信息
    console.error('❌ 数据库连接失败:', err.message);
  } else {
    console.log('✅ 数据库连接成功:', DB_PATH);
  }
});

// ============================================
/**
 * 初始化数据库表结构
 * 
 * 创建以下表：
 * 1. users - 用户表：存储用户基本信息
 * 2. products - 产品表：存储产品信息（名称、分类、价格、库存等）
 * 3. orders - 订单表：存储订单信息（关联用户和产品）
 * 
 * @returns {Promise} - 初始化完成后 resolve
 */
function initDatabase() {
  return new Promise((resolve, reject) => {
    // serialize() 确保多个 SQL 语句顺序执行
    db.serialize(() => {
      
      // ----------------------------------------
      // 用户表 (users)
      // 字段说明：
      // - id: 主键，自增
      // - name: 姓名
      // - email: 邮箱，唯一约束
      // - city: 所在城市
      // - age: 年龄
      // - gender: 性别
      // - created_at: 创建时间，默认为当前时间戳
      // ----------------------------------------
      db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE,
        city TEXT,
        age INTEGER,
        gender TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`, (err) => {
        if (err) console.error('创建 users 表失败:', err.message);
      });

      // ----------------------------------------
      // 产品表 (products)
      // 字段说明：
      // - id: 主键，自增
      // - name: 产品名称
      // - category: 产品分类
      // - price: 售价（元）
      // - cost: 成本（元）
      // - stock: 库存数量
      // - supplier: 供应商名称
      // - created_at: 创建时间
      // ----------------------------------------
      db.run(`CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT,
        price REAL,
        cost REAL,
        stock INTEGER,
        supplier TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`, (err) => {
        if (err) console.error('创建 products 表失败:', err.message);
      });

      // ----------------------------------------
      // 订单表 (orders)
      // 字段说明：
      // - id: 主键，自增
      // - user_id: 用户ID，外键关联 users.id
      // - product_id: 产品ID，外键关联 products.id
      // - amount: 订单金额（元）
      // - quantity: 购买数量
      // - region: 销售区域（华东/华南/华北等）
      // - channel: 销售渠道
      // - status: 订单状态
      // - created_at: 下单时间
      // ----------------------------------------
      db.run(`CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        product_id INTEGER,
        amount REAL,
        quantity INTEGER,
        region TEXT,
        channel TEXT,
        status TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (product_id) REFERENCES products(id)
      )`, (err) => {
        if (err) console.error('创建 orders 表失败:', err.message);
        // 最后一个表创建完成后 resolve
        else resolve();
      });
    });
  });
}

// ============================================
/**
 * 通用查询方法
 * 执行 SELECT 查询并返回所有匹配的行
 * 
 * @param {string} sql - SQL 查询语句（参数化查询）
 * @param {Array} params - 查询参数（防止 SQL 注入）
 * @returns {Promise<Array>} - 返回查询结果数组
 * 
 * @example
 * const rows = await query('SELECT * FROM users WHERE age > ?', [18]);
 */
function query(sql, params = []) {
  return new Promise((resolve, reject) => {
    // db.all() 执行查询并返回所有结果行
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

// ============================================
/**
 * 执行单条 SQL（带安全限制）
 * 用于执行不需要参数的查询
 * 
 * @param {string} sql - SQL 语句
 * @returns {Promise<{rows: Array, rowCount: number}>} - 返回查询结果和行数
 */
function executeSQL(sql) {
  return new Promise((resolve, reject) => {
    db.all(sql, [], (err, rows) => {
      if (err) reject(err);
      else resolve({ rows, rowCount: rows.length });
    });
  });
}

// ============================================
// 导出模块
// ============================================
module.exports = {
  db,                    // SQLite 数据库连接实例
  initDatabase,          // 初始化数据库表结构
  query,                 // 通用查询方法
  executeSQL             // 执行单条 SQL
};
