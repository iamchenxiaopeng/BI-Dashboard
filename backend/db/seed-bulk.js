/**
 * 批量生成大量测试数据脚本
 * 
 * 功能说明：
 * - 在现有数据基础上追加生成大量测试数据
 * - 用于性能测试和压力测试
 * 
 * 生成数据量：
 * - 新增 200 个用户（带真实姓名）
 * - 新增 100 个产品（覆盖10个品类）
 * - 新增 4500 条订单（覆盖过去2年）
 * 
 * 特点：
 * - 使用批量插入（Prepared Statement）提升性能
 * - 分批插入避免 JavaScript 堆栈溢出
 * - 订单时间采用指数分布（近期数据更多）
 * 
 * 使用方法：node db/seed-bulk.js
 */

// 引入 path 模块
const path = require('path');
// 引入 fs 模块
const fs = require('fs');

// 复用 database.js 中已创建的数据库连接
const { db } = require('./database');

// ============================================
// 辅助函数：随机数据生成器
// ============================================

/**
 * 从数组中随机选择一个元素
 * @param {Array} arr - 源数组
 * @returns {*} - 随机元素
 */
function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

/**
 * 生成指定范围内的随机整数
 * @param {number} min - 最小值
 * @param {number} max - 最大值
 * @returns {number} - 随机整数
 */
function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }

/**
 * 数字补零（用于生成产品编号等）
 * @param {number} n - 数字
 * @returns {string} - 补零后的字符串
 */
function pad(n) { return n < 10 ? '0' + n : '' + n; }

// ============================================
// 数据配置
// ============================================

/**
 * 城市 → 区域映射表
 * 用于根据用户所在城市自动确定销售区域
 */
const CITY_REGION = {
  '北京': '华北', '天津': '华北', '石家庄': '华北', '太原': '华北', '呼和浩特': '华北',
  '上海': '华东', '南京': '华东', '杭州': '华东', '合肥': '华东', '济南': '华东', '苏州': '华东',
  '广州': '华南', '深圳': '华南', '福州': '华南', '厦门': '华南', '南宁': '华南',
  '成都': '西南', '重庆': '西南', '昆明': '西南', '贵阳': '西南',
  '武汉': '华中', '长沙': '华中', '郑州': '华中',
  '沈阳': '东北', '大连': '东北', '哈尔滨': '东北', '长春': '东北',
  '西安': '西北', '兰州': '西北', '乌鲁木齐': '西北', '银川': '西北'
};

// 所有城市列表
const CITIES = Object.keys(CITY_REGION);

// 销售渠道列表
const CHANNELS = ['线上商城', '线下门店', '微信小程序', '天猫旗舰店', '京东旗舰店', '抖音直播', '拼多多'];

/**
 * 订单状态列表（带权重）
 * 已完成出现3次，概率更高（约43%）
 */
const STATUSES = ['已完成', '已取消', '退款中', '待发货', '已完成', '已完成', '已完成'];

// 产品分类列表（扩展到10个）
const CATEGORIES = ['电子产品', '服装鞋帽', '家居用品', '食品饮料', '美妆护肤', '运动户外', '图书文具', '母婴用品', '汽车用品', '宠物用品'];

/**
 * 产品名称模板
 * 每个分类下有15个具体产品名称
 */
const PRODUCT_NAME_TEMPLATES = {
  '电子产品': ['无线蓝牙耳机', '智能手表', '移动电源', 'USB-C数据线', '机械键盘', '电竞鼠标', '4K显示器', '便携投影仪', '降噪耳机', '智能音箱', '平板电脑', '笔记本电脑', '路由器', '摄像头', '充电底座'],
  '服装鞋帽': ['纯棉T恤', '休闲牛仔裤', '连帽卫衣', '运动外套', '羽绒服', '西装外套', '针织衫', '短裙', '运动鞋', '帆布鞋', '马丁靴', '拖鞋', '棒球帽', '围巾', '手套'],
  '家居用品': ['北欧台灯', '记忆枕头', '四件套床品', '收纳盒套装', '空气净化器', '加湿器', '扫地机器人', '咖啡机', '不粘锅套装', '保温杯', '电动牙刷', '体重秤', '晾衣架', '浴室置物架'],
  '食品饮料': ['进口巧克力', '有机坚果', '挂耳咖啡', '红茶礼盒', '能量蛋白棒', '燕麦片', '牛轧糖', '芒果干', '气泡水', '酸奶', '冷冻披萨', '速溶奶茶', '黑芝麻糊', '螺蛳粉'],
  '美妆护肤': ['保湿精华液', '防晒霜SPF50', '卸妆油', '口红唇釉', '粉底液', '眼影盘', '眉笔', '面膜10片装', '洁面乳', '爽肤水', '面霜', '身体乳', '香水', '男士洗面奶'],
  '运动户外': ['瑜伽垫', '哑铃套装', '跑步机', '登山包', '帐篷', '睡袋', '防晒衣', '速干裤', '骑行手套', '篮球', '羽毛球拍', '游泳镜', '跳绳', '拉力带'],
  '图书文具': ['笔记本套装', '中性笔12支', '背包', '荧光笔', '便利贴', '文件袋', '计算器', '订书机', '胶水', '剪刀', '尺子套装', '橡皮', '铅笔', '马克笔'],
  '母婴用品': ['婴儿湿巾', '纸尿裤', '奶瓶', '婴儿推车', '安全座椅', '婴儿床', '安抚玩具', '磨牙棒', '婴儿奶粉', '辅食工具', '温奶器', '婴儿浴盆'],
  '汽车用品': ['车载充电器', '行车记录仪', '手机支架', '车载吸尘器', '玻璃水', '脚垫', '座套', '胎压监测', '应急电源', '车载冰箱'],
  '宠物用品': ['猫粮5kg', '狗粮10kg', '猫砂', '宠物玩具', '牵引绳', '宠物衣服', '猫爬架', '狗窝', '宠物碗', '除味剂']
};

// 供应商列表
const SUPPLIERS = ['深圳华强科技有限公司', '杭州衣语服饰集团', '佛山家乐家居用品', '成都味源食品', '上海美尚化妆品', '北京动感体育用品', '南京文教用品厂', '广州母婴乐', '重庆车品汇', '武汉宠乐供应链'];

/**
 * 生成日期字符串（过去 N 天内）
 * @param {number} daysBack - 往前推的天数
 * @returns {string} - 格式化日期字符串 'YYYY-MM-DD HH:MM:SS'
 */
function randomDate(daysBack) {
  const now = new Date();
  const past = new Date(now.getTime() - randInt(0, daysBack) * 86400000);
  return past.toISOString().slice(0, 19).replace('T', ' ');
}

// ============================================
/**
 * 获取指定表的最大 ID
 * 用于确定新插入数据的起始 ID
 * 
 * @param {string} table - 表名
 * @param {string} col - ID 列名
 * @returns {Promise<number>} - 最大 ID，未找到返回 0
 */
const getMaxId = (table, col) => new Promise((res, rej) => {
  db.get(`SELECT MAX(${col}) as maxId FROM ${table}`, (e, r) => e ? rej(e) : res(r.maxId || 0));
});

// ============================================
/**
 * 主函数：批量生成数据
 */
async function run() {
  console.log('🔄 开始生成批量测试数据...');

  // ----------------------------------------
  // 步骤1：获取现有数据的最大 ID
  // 确保新数据的 ID 与现有数据衔接
  // ----------------------------------------
  const maxUserId = await getMaxId('users', 'id');
  const maxProductId = await getMaxId('products', 'id');
  const maxOrderId = await getMaxId('orders', 'id');

  console.log(`现有数据: users=${maxUserId}, products=${maxProductId}, orders=${maxOrderId}`);

  // ----------------------------------------
  // 步骤2：追加 200 个新用户
  // 使用真实姓名（姓+名组合）
  // 创建时间分布在过去 2 年内
  // ----------------------------------------
  console.log('👤 生成 200 个新用户...');
  const userStmt = db.prepare(`INSERT INTO users (name, email, city, age, gender, created_at) VALUES (?,?,?,?,?,?)`);
  
  // 姓氏列表
  const lastNames = ['张', '李', '王', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗'];
  // 名字列表
  const firstNames = ['伟', '芳', '娜', '秀英', '敏', '静', '磊', '强', '军', '杰', '婷', '明', '超', '秀兰', '霞', '平', '刚', '桂英'];

  for (let i = 1; i <= 200; i++) {
    const name = rand(lastNames) + rand(firstNames);
    const email = `user${maxUserId + i}@example.com`;
    const city = rand(CITIES);
    const age = randInt(18, 65);
    const gender = Math.random() > 0.5 ? '男' : '女';
    const createdAt = randomDate(365 * 2); // 过去2年内
    userStmt.run(name, email, city, age, gender, createdAt);
  }
  userStmt.finalize();
  console.log(`✅ 用户总数: ${maxUserId + 200}`);

  // ----------------------------------------
  // 步骤3：追加 100 个新产品
  // 覆盖10个品类，每个品类约10个产品
  // 价格根据品类设定不同范围
  // ----------------------------------------
  console.log('📦 生成 100 个新产品...');
  const prodStmt = db.prepare(`INSERT INTO products (name, category, price, cost, stock, supplier, created_at) VALUES (?,?,?,?,?,?,?)`);

  for (let i = 1; i <= 100; i++) {
    const category = rand(CATEGORIES);
    const name = rand(PRODUCT_NAME_TEMPLATES[category]) + ` ${pad(randInt(1, 99))}`;
    const price = parseFloat((randInt(10, 5000) / 10).toFixed(2));
    const cost = parseFloat((price * (0.3 + Math.random() * 0.4)).toFixed(2)); // 成本约为售价的 30%~70%
    const stock = randInt(0, 2000);
    const supplier = rand(SUPPLIERS);
    const createdAt = randomDate(365);
    prodStmt.run(name, category, price, cost, stock, supplier, createdAt);
  }
  prodStmt.finalize();
  console.log(`✅ 产品总数: ${maxProductId + 100}`);

  // ----------------------------------------
  // 步骤4：追加 4500 条订单
  // 时间覆盖过去 2 年
  // 采用指数分布：近期数据更多
  // 分 9 批插入，每批 500 条
  // ----------------------------------------
  console.log('🛒 生成 4500 条新订单（覆盖过去2年）...');
  const orderStmt = db.prepare(`INSERT INTO orders (id, user_id, product_id, amount, quantity, region, channel, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)`);

  let orderCount = 0;
  const BATCH_SIZE = 500;  // 每批插入数量

  /**
   * 批量插入订单
   * @param {number} startIdx - 批次起始索引
   * @param {number} batchSize - 本批次数量
   */
  function insertOrderBatch(startIdx, batchSize) {
    return new Promise((resolve, reject) => {
      let completed = 0;
      for (let i = 0; i < batchSize; i++) {
        const orderId = maxOrderId + startIdx + i + 1;
        const userId = randInt(1, maxUserId + 200);
        const productId = randInt(1, maxProductId + 100);
        const quantity = randInt(1, 10);

        // 根据产品类别设定金额范围
        let amount;
        const cat = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
        if (cat === '电子产品') amount = parseFloat((randInt(100, 15000) / 10).toFixed(2));
        else if (cat === '服装鞋帽') amount = parseFloat((randInt(50, 2000) / 10).toFixed(2));
        else if (cat === '家居用品') amount = parseFloat((randInt(30, 5000) / 10).toFixed(2));
        else if (cat === '美妆护肤') amount = parseFloat((randInt(20, 2000) / 10).toFixed(2));
        else amount = parseFloat((randInt(10, 3000) / 10).toFixed(2));

        const city = rand(CITIES);
        const region = CITY_REGION[city];
        const channel = rand(CHANNELS);
        const status = rand(STATUSES);
        // 时间：过去 730 天（2年），近期数据更多（指数分布）
        const daysAgo = Math.floor(Math.random() * Math.random() * 730);
        const createdAt = randomDate(daysAgo);

        orderStmt.run(orderId, userId, productId, amount, quantity, region, channel, status, createdAt, (err) => {
          if (err) console.error('Order insert error:', err.message);
          completed++;
          if (completed === batchSize) resolve();
        });
      }
    });
  }

  // 分 9 批插入（500*9=4500）
  for (let batch = 0; batch < 9; batch++) {
    const batchStart = batch * BATCH_SIZE;
    const batchSize = Math.min(BATCH_SIZE, 4500 - batchStart);
    await insertOrderBatch(batchStart, batchSize);
    orderCount += batchSize;
    console.log(`   进度: ${orderCount}/4500`);
  }
  orderStmt.finalize();

  // ----------------------------------------
  // 步骤5：输出统计信息
  // ----------------------------------------
  db.get('SELECT COUNT(*) as cnt FROM orders', (e, r) => {
    console.log(`\n✅ 订单总数: ${r.cnt}`);
    db.get('SELECT MIN(created_at) as minDate, MAX(created_at) as maxDate FROM orders', (e2, r2) => {
      console.log(`📅 数据时间范围: ${r2.minDate} ~ ${r2.maxDate}`);
      db.close();
      console.log('\n🎉 批量数据生成完成！');
    });
  });
}

// ============================================
// 脚本入口
// 使用 db.serialize() 确保 SQL 执行顺序
// ============================================
db.serialize(() => {
  run().catch(console.error);
});
