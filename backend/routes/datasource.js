/**
 * 数据源管理 API 路由
 * 
 * 提供数据源的增删改查和连接测试功能
 */

const express = require('express');
const router = express.Router();
const connectionManager = require('../db/connectionManager');
const path = require('path');
const fs = require('fs');

// ============================================
// GET /api/datasources - 获取所有数据源
// ============================================
router.get('/', (req, res) => {
  try {
    const sources = connectionManager.getDatasources();
    // 不暴露密码等敏感信息
    const safeSources = sources.map(ds => ({
      ...ds,
      config: { ...ds.config, password: ds.config?.password ? '******' : undefined },
    }));
    res.json({ success: true, data: safeSources });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================
// GET /api/datasources/active - 获取当前活跃数据源
// ============================================
router.get('/active', (req, res) => {
  try {
    const ds = connectionManager.getActiveDatasource();
    if (!ds) return res.json({ success: false, error: '没有配置数据源' });
    const safeDs = {
      ...ds,
      config: { ...ds.config, password: ds.config?.password ? '******' : undefined },
    };
    res.json({ success: true, data: safeDs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================
// POST /api/datasources/switch - 切换活跃数据源
// ============================================
router.post('/switch', (req, res) => {
  try {
    const { id } = req.body;
    if (!id) return res.status(400).json({ success: false, error: '缺少数据源 ID' });
    const ds = connectionManager.setActiveDatasource(id);
    res.json({ success: true, data: ds, message: `已切换到: ${ds.name}` });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ============================================
// POST /api/datasources/add - 添加数据源
// ============================================
router.post('/add', (req, res) => {
  try {
    const { id, name, type, config } = req.body;
    if (!id || !name || !type) {
      return res.status(400).json({ success: false, error: '缺少必要参数: id, name, type' });
    }
    
    // CSV 数据源必须包含 path
    if (type === 'csv' && !config?.path) {
      return res.status(400).json({ success: false, error: 'CSV 数据源需要配置文件路径' });
    }
    
    const newDs = {
      id,
      name,
      type,
      active: false,
      config: config || {},
    };
    
    connectionManager.addDatasource(newDs);
    res.json({ success: true, data: newDs, message: '数据源添加成功' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ============================================
// DELETE /api/datasources/:id - 删除数据源
// ============================================
router.delete('/:id', (req, res) => {
  try {
    connectionManager.removeDatasource(req.params.id);
    res.json({ success: true, message: '数据源已删除' });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ============================================
// POST /api/datasources/test - 测试数据源连接
// ============================================
router.post('/test', async (req, res) => {
  try {
    const { type, config } = req.body;
    if (!type) return res.status(400).json({ success: false, error: '缺少数据源类型' });
    
    const result = await connectionManager.testConnection({ type, config });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ============================================
// POST /api/datasources/upload-content - 上传文件内容（不依赖 multer）
// 前端通过 FileReader 读取文件为 base64，发送到这里
// 支持文件模式和内存模式（文件写入失败时自动降级）
// ============================================
router.post('/upload-content', express.json({ limit: '50mb' }), async (req, res) => {
  try {
    const { filename, content, type } = req.body;
    if (!filename || !content) {
      return res.status(400).json({ success: false, error: '缺少文件名或内容' });
    }

    const ext = path.extname(filename).toLowerCase();
    const tableName = path.basename(filename, ext).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_');
    
    // 根据文件扩展名判断数据源类型
    let dsType = 'csv';
    if (ext === '.sql') {
      dsType = 'sqlite';
    } else if (ext === '.xlsx' || ext === '.xls') {
      dsType = 'csv';
    }

    // 尝试保存文件到 uploads 目录（可能失败，回退到内存模式）
    let filePath = null;
    let useMemoryMode = false;
    try {
      const uploadDir = path.resolve(__dirname, '../uploads');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      filePath = path.join(uploadDir, `${Date.now()}-${filename}`);
      const fileBuffer = Buffer.from(content, 'base64');
      fs.writeFileSync(filePath, fileBuffer);
    } catch (fileErr) {
      console.warn('[UPLOAD] 文件写入失败，使用内存模式:', fileErr.message);
      useMemoryMode = true;
      filePath = null;
    }

    const dsId = `${dsType}-${Date.now()}`;
    const newDs = {
      id: dsId,
      name: filename,
      type: dsType,
      active: false,
      config: useMemoryMode
        ? { content, filename, tableName }  // 内存模式：保存 base64 内容
        : { path: filePath, tableName },     // 文件模式：保存文件路径
    };

    connectionManager.addDatasource(newDs);

    // 尝试获取 CSV schema
    let schema = null;
    try {
      schema = await connectionManager.getSchema(newDs);
    } catch (e) {
      schema = { tables: [{ name: tableName, columns: [] }] };
    }

    res.json({
      success: true,
      data: {
        datasource: newDs,
        schema,
        tableName,
        filePath: useMemoryMode ? '(memory)' : filePath,
        memoryMode: useMemoryMode,
      },
      message: `文件上传成功（${useMemoryMode ? '内存模式' : '文件模式'}），已创建数据源: ${newDs.name}`,
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ============================================
// GET /api/datasources/schema - 获取当前数据源 Schema
// ============================================
router.get('/schema', async (req, res) => {
  try {
    const ds = connectionManager.getActiveDatasource();
    if (!ds) return res.json({ success: false, error: '没有配置数据源' });
    const schema = await connectionManager.getSchema(ds);
    res.json({ success: true, data: schema });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
