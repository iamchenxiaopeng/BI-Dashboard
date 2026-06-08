/**
 * 数据库种子数据脚本
 * 
 * 功能说明：
 * - 向数据库插入初始测试数据
 * - 用于开发和测试环境
 * 
 * 数据规模：
 * - 100 个用户
 * - 48 个产品（8个品类，每品类6个）
 * - 500 条订单（时间跨度：2024-01 至 2025-12）
 * 
 * 使用方法：node db/seed.js
 */

const { db, initDatabase } = require('./database');

// ============================================
// 辅助函数：随机数据生成器
// ============================================

/**
 * 生成指定范围内的随机整数
 * @param {number} min - 最小值（包含）
 * @param {number} max - 最大值（包含）
 * @returns {number} - 随机整数
 */
function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * 生成指定范围内的随机浮点数
 * @param {number} min - 最小值
 * @param {number} max - 最大值
 * @param {number} decimals - 小数位数，默认为2
 * @returns {number} - 随机浮点数
 */
function randomFloat(min, max, decimals = 2) {
  return parseFloat((Math.random() * (max - min) + min).toFixed(decimals));
}

/**
 * 从数组中随机选择一个元素
 * @param {Array} arr - 源数组
 * @returns {*} - 随机元素
 */
function randomPick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ============================================
// 种子数据配置
// ============================================

// 支持的城市列表
const CITIES = ['北京', '上海', '广州', '深圳', '杭州', '成都', '武汉', '南京', '西安', '重庆'];

// 产品分类列表
const CATEGORIES = ['电子产品', '服装鞋帽', '家居用品', '食品饮料', '美妆护肤', '运动户外', '图书文具', '母婴用品'];

// 销售区域列表
const REGIONS = ['华东', '华南', '华北', '西南', '华中', '东北', '西北'];

// 销售渠道列表
const CHANNELS = ['线上商城', '线下门店', '微信小程序', '天猫旗舰店', '京东旗舰店'];

// 订单状态列表
const STATUSES = ['已完成', '已取消', '退款中', '待发货'];

// 供应商列表
const SUPPLIERS = ['供应商A', '供应商B', '供应商C', '供应商D', '供应商E'];

/**
 * 各品类的产品名称映射
 * 每个分类下有多个具体产品名称
 */
const PRODUCT_NAMES = {
  '电子产品': ['iPhone 15', 'MacBook Pro', 'AirPods Pro', 'iPad Air', '小米14', '华为Mate60', '索尼耳机', '戴尔显示器'],
  '服装鞋帽': ['耐克跑鞋', '优衣库外套', 'ZARA连衣裙', '李宁运动服', '阿迪达斯T恤', '匡威帆布鞋'],
  '家居用品': ['宜家沙发', '无印良品台灯', '飞利浦吸尘器', '戴森吹风机', '小米空气净化器'],
  '食品饮料': ['茅台酒', '农夫山泉', '三只松鼠坚果', '良品铺子零食', '蒙牛牛奶', '可口可乐'],
  '美妆护肤': ['兰蔻精华', '雅诗兰黛眼霜', 'SK-II面膜', '资生堂防晒', '欧莱雅洗发水'],
  '运动户外': ['始祖鸟冲锋衣', '迪卡侬帐篷', 'Keep瑜伽垫', '威尔胜篮球', '哥伦比亚徒步鞋'],
  '图书文具': ['得到电子书会员', '晨光笔记本', '得力订书机', 'Kindle Paperwhite', '文具套装'],
  '母婴用品': ['帮宝适纸尿裤', '贝亲奶瓶', '费雪玩具', '婴儿推车', '奶粉一段']
};

// ============================================
/**
 * 异步包装 db.run() 方法
 * 将回调式 API 转为 Promise 形式，便于 async/await 使用
 * 
 * @param {string} sql - SQL 语句
 * @param {Array} params - 参数数组
 * @returns {Promise} - 执行完成后的 Promise
 */
function runAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve(this);  // this 包含 lastID, changes 等信息
    });
  });
}

/**
 * 在指定日期范围内生成随机日期
 * @param {Date} start - 开始日期
 * @param {Date} end - 结束日期
 * @returns {Date} - 随机日期
 */
function randomDate(start, end) {
  return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
}

// ============================================
/**
 * 主函数：执行种子数据导入
 * 依次插入用户、产品、订单数据
 */
async function seed() {
  console.log('🌱 开始种子数据导入...');

  // ----------------------------------------
  // 步骤1：清空现有数据
  // 使用 DELETE 而非 TRUNCATE（SQLite 不支持）
  // ----------------------------------------
  await runAsync('DELETE FROM orders');
  await runAsync('DELETE FROM products');
  await runAsync('DELETE FROM users');
  console.log('🗑️  已清空旧数据');

  // ----------------------------------------
  // 步骤2：插入用户数据（100个）
  // 用户编号：用户1 ~ 用户100
  // 城市、年龄、性别随机分配
  // ----------------------------------------
  console.log('👤 导入用户数据...');
  for (let i = 1; i <= 100; i++) {
    await runAsync(
      'INSERT INTO users (name, email, city, age, gender) VALUES (?, ?, ?, ?, ?)',
      [`用户${i}`, `user${i}@example.com`, randomPick(CITIES), randomInt(18, 65), randomPick(['男', '女'])]
    );
  }
  console.log('✅ 用户数据导入完成（100条）');

  // ----------------------------------------
  // 步骤3：插入产品数据（约48个）
  // 每个品类取6个产品，共8个品类
  // 价格、成本、库存随机生成
  // ----------------------------------------
  console.log('📦 导入产品数据...');
  let productId = 1;
  for (const category of CATEGORIES) {
    const names = PRODUCT_NAMES[category] || ['产品A', '产品B', '产品C', '产品D', '产品E', '产品F'];
    for (const name of names.slice(0, 6)) {  // 每个品类6个产品
      await runAsync(
        'INSERT INTO products (name, category, price, cost, stock, supplier) VALUES (?, ?, ?, ?, ?, ?)',
        [name, category, randomFloat(50, 5000), randomFloat(20, 2000), randomInt(10, 500), randomPick(SUPPLIERS)]
      );
      productId++;
    }
  }
  console.log('✅ 产品数据导入完成（约48条）');

  // ----------------------------------------
  // 步骤4：插入订单数据（500个）
  // 时间跨度：2024-01-01 至 2025-12-31
  // 用户ID和产品ID在已有范围内随机选择
  // ----------------------------------------
  console.log('🛒 导入订单数据...');
  for (let i = 1; i <= 500; i++) {
    const date = randomDate(new Date('2024-01-01'), new Date('2025-12-31'));
    await runAsync(
      'INSERT INTO orders (user_id, product_id, amount, quantity, region, channel, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        randomInt(1, 100),      // user_id: 1~100
        randomInt(1, 48),       // product_id: 1~48
        randomFloat(50, 5000),  // amount: 订单金额
        randomInt(1, 10),       // quantity: 数量
        randomPick(REGIONS),    // region: 区域
        randomPick(CHANNELS),   // channel: 渠道
        randomPick(STATUSES),   // status: 状态
        date.toISOString().slice(0, 19).replace('T', ' ')  // created_at: 格式化日期
      ]
    );
  }
  console.log('✅ 订单数据导入完成（500条）');

  console.log('🎉 种子数据导入全部完成！');
  process.exit(0);  // 正常退出
}

// ============================================
// 脚本入口
// 先初始化数据库表结构，再执行种子数据导入
// ============================================
initDatabase().then(() => {
  seed().catch(err => {
    console.error('❌ 种子数据导入失败:', err);
    process.exit(1);  // 异常退出
  });
});
