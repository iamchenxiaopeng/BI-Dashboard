/**
 * 图表智能映射器模块
 * 
 * 功能说明：
 * - 根据查询结果的数据形状自动选择最佳图表类型
 * - 为前端 ECharts 提供配置参数
 * 
 * 图表选择规则：
 * - 1列分类 + 1列数值(少) → 饼图
 * - 1列分类 + 1列数值(多) → 柱状图
 * - 1列时间 + 1列数值     → 折线图
 * - 多列数值              → 折线图(多条线)
 * - 2列数值(不分类)       → 散点图
 * - 1列分类 + 2+列数值    → 堆叠柱状图
 * - 单数值或KPI           → 指标卡
 * 
 * 支持的图表类型：
 * - bar: 柱状图
 * - line: 折线图
 * - pie: 饼图
 * - stat: 指标卡
 * - table: 表格
 * - empty: 空数据
 */

// ============================================
/**
 * 分析数据形状并推荐图表类型
 * 
 * 算法逻辑：
 * 1. 分析每列的数据类型（时间/分类/数值）
 * 2. 根据数据类型组合判断最佳图表类型
 * 3. 生成 ECharts 配置参数
 * 
 * @param {Array<Object>} rows - 查询结果数组
 * @param {string} sql - 原始 SQL（用于辅助判断是否有时间维度）
 * @returns {Object} 图表推荐结果
 * @returns {string} .chartType - 图表类型
 * @returns {string} .title - 图表标题
 * @returns {Array} .dimensions - 维度字段
 * @returns {Array} .measures - 度量字段
 * @returns {Object} .options - ECharts 配置选项
 */
function analyzeChartType(rows, sql = '') {
  // ----------------------------------------
  // 空数据处理
  // ----------------------------------------
  if (!rows || rows.length === 0) {
    return {
      chartType: 'empty',
      title: '暂无数据',
      dimensions: [],
      measures: [],
      options: {},
    };
  }

  const columns = Object.keys(rows[0]);
  const numColumns = columns.length;

  // ----------------------------------------
  // 单行单列 → 指标卡
  // 用于展示单个统计值（如"总销售额"）
  // ----------------------------------------
  if (rows.length === 1 && numColumns === 1) {
    return {
      chartType: 'stat',
      title: '统计指标',
      dimensions: [],
      measures: [{ name: columns[0], value: rows[0][columns[0]] }],
      options: {},
    };
  }

  // ----------------------------------------
  // 分析每列的数据类型
  // ----------------------------------------
  const columnTypes = analyzeColumnTypes(rows, columns);

  // 分类：时间维度列
  const timeColumns = columnTypes.filter(c => c.type === 'time');
  // 分类：分类维度列（如城市、产品名）
  const categoryColumns = columnTypes.filter(c => c.type === 'category');
  // 分类：数值列
  const numberColumns = columnTypes.filter(c => c.type === 'number');

  const totalNumberCols = numberColumns.length;
  const totalCategoryCols = categoryColumns.length;

  // ----------------------------------------
  // 规则1：有时间维度 + 数值 → 折线图
  // 适用于展示趋势变化
  // ----------------------------------------
  if (timeColumns.length >= 1 && totalNumberCols >= 1) {
    return {
      chartType: 'line',
      title: '趋势图',
      dimensions: [timeColumns[0].name],
      measures: numberColumns.map(c => c.name),
      options: {
        smooth: true,      // 平滑曲线
        areaStyle: {},     // 填充面积
      },
    };
  }

  // ----------------------------------------
  // 规则2：有分类维度 + 数值
  // ----------------------------------------
  if (totalCategoryCols >= 1 && totalNumberCols >= 1) {
    const rowCount = rows.length;

    // ----------------------------------------
    // 饼图：类别 ≤ 10 且只有1个数值列
    // 适用于展示占比分布
    // ----------------------------------------
    if (rowCount <= 10 && totalNumberCols === 1) {
      return {
        chartType: 'pie',
        title: '占比分布',
        dimensions: [categoryColumns[0].name],
        measures: numberColumns.map(c => c.name),
        options: {
          radius: ['40%', '70%'],  // 环形饼图
          label: { show: true, formatter: '{b}: {d}%' },  // 显示百分比
        },
      };
    }

    // ----------------------------------------
    // 堆叠柱状图：多列数值
    // 适用于多维度对比
    // ----------------------------------------
    if (totalNumberCols >= 2) {
      return {
        chartType: 'bar',
        title: '对比分析',
        dimensions: [categoryColumns[0].name],
        measures: numberColumns.map(c => c.name),
        options: {
          yAxis: { type: 'value' },
        },
      };
    }

    // ----------------------------------------
    // 柱状图：标准分类-数值组合
    // 适用于排行分析
    // ----------------------------------------
    return {
      chartType: 'bar',
      title: '排行分析',
      dimensions: [categoryColumns[0].name],
      measures: numberColumns.map(c => c.name),
      options: {
        yAxis: { type: 'value' },
      },
    };
  }

  // ----------------------------------------
  // 规则3：多列数值（无明确分类/时间）
  // 默认使用柱状图
  // ----------------------------------------
  if (totalNumberCols >= 2) {
    return {
      chartType: 'bar',
      title: '数据分析',
      dimensions: [],
      measures: numberColumns.map(c => c.name),
      options: {},
    };
  }

  // ----------------------------------------
  // 规则4：单列数值
  // 默认使用柱状图
  // ----------------------------------------
  if (totalNumberCols === 1) {
    return {
      chartType: 'bar',
      title: '数据分析',
      dimensions: [columns[0]],
      measures: [columns[0]],
      options: {},
    };
  }

  // ----------------------------------------
  // 降级方案：表格展示
  // 当无法确定图表类型时使用
  // ----------------------------------------
  return {
    chartType: 'table',
    title: '数据明细',
    dimensions: columns,
    measures: [],
    options: {},
  };
}

// ============================================
/**
 * 分析每列的数据类型
 * 
 * 检测逻辑：
 * 1. 时间类型：列名包含 date/time/created 等关键词，或值匹配日期格式
 * 2. 数值类型：所有样本值都是数字
 * 3. 分类类型：默认归类为分类
 * 
 * @param {Array<Object>} rows - 查询结果
 * @param {Array<string>} columns - 列名数组
 * @returns {Array<Object>} 每列的类型信息
 * @returns {string} .name - 列名
 * @returns {string} .type - 类型 ('time' | 'category' | 'number')
 */
function analyzeColumnTypes(rows, columns) {
  return columns.map(col => {
    // 取前5行样本值（排除 null 和 undefined）
    const samples = rows.slice(0, 5).map(r => r[col]).filter(v => v !== null && v !== undefined);

    // 检测是否是时间类型
    if (isTimeColumn(col, samples)) {
      return { name: col, type: 'time' };
    }

    // 检测是否是数值类型
    // 所有样本都能转为数字且不为空字符串
    if (samples.every(v => !isNaN(Number(v)) && v !== '')) {
      return { name: col, type: 'number' };
    }

    // 默认归类为分类类型
    return { name: col, type: 'category' };
  });
}

// ============================================
/**
 * 判断某列是否是时间类型
 * 
 * 判断依据：
 * 1. 列名匹配时间相关关键词
 * 2. 列值匹配日期格式（YYYY-MM-DD 或 YYYY-MM-DD HH:MM:SS）
 * 
 * @param {string} colName - 列名
 * @param {Array} samples - 样本值
 * @returns {boolean} 是否为时间类型
 */
function isTimeColumn(colName, samples) {
  // 时间相关的列名关键词（中英文）
  const timePatterns = [
    /date/i, /time/i, /created/i, /updated/i,
    /日期/, /时间/, /创建/, /更新/,
  ];

  // 规则1：列名匹配
  if (timePatterns.some(p => p.test(colName))) {
    return true;
  }

  // 规则2：值匹配日期格式
  // 匹配格式：2024-01-01 或 2024-01-01 12:30:00
  if (samples.length > 0) {
    const dateRegex = /^\d{4}-\d{2}(-\d{2})?/;
    return samples.some(s => s && dateRegex.test(String(s)));
  }

  return false;
}

// ============================================
// 导出模块
// ============================================
module.exports = { analyzeChartType, analyzeColumnTypes };
