/**
 * 数据源管理面板
 * 
 * 功能：
 * - 查看当前数据源和 Schema
 * - 切换数据源（SQLite/MySQL/PostgreSQL/CSV）
 * - 添加新数据源（数据库配置 / 文件上传）
 * - 测试连接
 * - Schema 预览
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Drawer, Button, List, Tag, message, Form, Input, Select,
  InputNumber, Space, Typography, Divider, Popconfirm,
  Card, Descriptions, Tooltip, Badge, Spin,
} from 'antd';
import {
  DatabaseOutlined, PlusOutlined, DeleteOutlined,
  CheckOutlined, LinkOutlined, UploadOutlined,
  ReloadOutlined, SwapOutlined,
  TableOutlined, EyeOutlined, SettingOutlined,
  LoadingOutlined, CloudServerOutlined, FileTextOutlined,
} from '@ant-design/icons';
import {
  getDatasources, getActiveDatasource, switchDatasource,
  addDatasource, removeDatasource, testConnection, uploadFile,
  getSchema,
} from '../api/queryApi';
import type { Datasource, SchemaInfo } from '../api/queryApi';

const { Text } = Typography;
const { Option } = Select;

// 数据源类型配置
const DB_TYPE_CONFIG: Record<string, { label: string; icon: React.ReactNode }> = {
  sqlite: { label: 'SQLite', icon: <FileTextOutlined /> },
  mysql: { label: 'MySQL', icon: <CloudServerOutlined /> },
  postgresql: { label: 'PostgreSQL', icon: <CloudServerOutlined /> },
  csv: { label: 'CSV 文件', icon: <FileTextOutlined /> },
};

interface Props {
  onSchemaChange?: () => void;
}

const DataSourcePanel: React.FC<Props> = ({ onSchemaChange }) => {
  const [open, setOpen] = useState(false);
  const [datasources, setDatasources] = useState<Datasource[]>([]);
  const [activeDs, setActiveDs] = useState<Datasource | null>(null);
  const [schema, setSchema] = useState<SchemaInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);

  // 添加表单
  const [addForm] = Form.useForm();
  const [addType, setAddType] = useState<string>('mysql');
  const [addOpen, setAddOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [allDs, active, schemaData] = await Promise.all([
        getDatasources(),
        getActiveDatasource(),
        getSchema(),
      ]);
      setDatasources(allDs);
      setActiveDs(active);
      setSchema(schemaData);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) loadData();
  }, [open, loadData]);

  const handleSwitch = useCallback(async (id: string) => {
    try {
      await switchDatasource(id);
      message.success('数据源已切换');
      await loadData();
      onSchemaChange?.();
    } catch (err: any) {
      message.error(err.response?.data?.error || '切换失败');
    }
  }, [loadData, onSchemaChange]);

  const handleDelete = useCallback(async (id: string) => {
    try {
      await removeDatasource(id);
      message.success('数据源已删除');
      await loadData();
      onSchemaChange?.();
    } catch (err: any) {
      message.error(err.response?.data?.error || '删除失败');
    }
  }, [loadData, onSchemaChange]);

  const handleTest = useCallback(async (type: string, config: Record<string, any>) => {
    const key = JSON.stringify({ type, config });
    setTesting(key);
    try {
      const result = await testConnection({ type, config });
      if (result.success) message.success(result.message);
      else message.error(result.message);
    } catch (err: any) {
      message.error('测试连接失败');
    } finally {
      setTesting(null);
    }
  }, []);

  const handleAdd = useCallback(async () => {
    try {
      const values = await addForm.validateFields();
      const id = `${values.type}-${Date.now()}`;
      await addDatasource({ id, name: values.name, type: values.type, config: values.config || {} });
      message.success('数据源添加成功');
      setAddOpen(false);
      addForm.resetFields();
      await loadData();
      onSchemaChange?.();
    } catch (err: any) {
      if (err.errorFields) return; // 表单验证错误
      message.error(err.response?.data?.error || '添加失败');
    }
  }, [addForm, loadData, onSchemaChange]);

  const handleUpload = useCallback(async (file: File) => {
    try {
      const result = await uploadFile(file);
      message.success(`文件上传成功：${result.tableName}`);
      await handleSwitch(result.datasource.id);
    } catch (err: any) {
      message.error(err.response?.data?.error || '上传失败');
    }
  }, [handleSwitch]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleUpload(file);
    e.target.value = ''; // 清空，允许重复选择同一文件
  }, [handleUpload]);

  // 刷新 Schema
  const handleRefreshSchema = useCallback(async () => {
    setSchemaLoading(true);
    try {
      const schemaData = await getSchema();
      setSchema(schemaData);
    } catch {
      // ignore
    } finally {
      setSchemaLoading(false);
    }
  }, []);

  return (
    <>
      <Button
        icon={<SettingOutlined />}
        onClick={() => setOpen(true)}
        style={{
          background: 'rgba(255,255,255,0.15)',
          border: '1px solid rgba(255,255,255,0.2)',
          color: '#fff',
        }}
      >
        数据源
      </Button>

      <Drawer
        title={
          <Space>
            <DatabaseOutlined />
            <span>数据源管理</span>
          </Space>
        }
        open={open}
        onClose={() => setOpen(false)}
        width={520}
        styles={{ body: { background: '#16161e', padding: 16 } }}
        extra={
          <Button
            icon={<ReloadOutlined />}
            onClick={loadData}
            loading={loading}
            type="text"
            style={{ color: '#888' }}
          />
        }
      >
        <Spin spinning={loading}>
          {/* 当前数据源状态 */}
          {activeDs && (
            <Card
              size="small"
              style={{
                background: '#1e1e2e',
                border: '1px solid #6366f1',
                borderRadius: 10,
                marginBottom: 16,
              }}
              title={
                <Space>
                  <Tag color="green" style={{ margin: 0 }}>当前</Tag>
                  <span style={{ color: '#c0c0d0' }}>{activeDs.name}</span>
                  <Tag>{DB_TYPE_CONFIG[activeDs.type]?.label || activeDs.type}</Tag>
                </Space>
              }
            >
              {activeDs.type === 'sqlite' && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  路径: {activeDs.config?.path || './database/bi_dashboard.db'}
                </Text>
              )}
              {activeDs.type === 'mysql' && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {activeDs.config?.host}:{activeDs.config?.port}/{activeDs.config?.database}
                </Text>
              )}
              {activeDs.type === 'postgresql' && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {activeDs.config?.host}:{activeDs.config?.port}/{activeDs.config?.database}
                </Text>
              )}
              {activeDs.type === 'csv' && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  文件: {activeDs.config?.path || activeDs.name}
                </Text>
              )}
            </Card>
          )}

          {/* 数据源列表 */}
          <div style={{ fontSize: 14, fontWeight: 600, color: '#888', marginBottom: 8 }}>
            全部数据源
          </div>
          <List
            dataSource={datasources}
            locale={{ emptyText: <Text type="secondary">暂未配置数据源</Text> }}
            renderItem={(ds) => (
              <List.Item
                style={{
                  padding: '8px 12px',
                  background: ds.active ? 'rgba(99,102,241,0.08)' : 'transparent',
                  borderRadius: 8,
                  border: ds.active ? '1px solid rgba(99,102,241,0.2)' : '1px solid transparent',
                  marginBottom: 4,
                }}
              >
                <List.Item.Meta
                  avatar={
                    <span style={{ fontSize: 18 }}>
                      {DB_TYPE_CONFIG[ds.type]?.icon}
                    </span>
                  }
                  title={
                    <Space>
                      <span style={{ color: '#c0c0d0', fontSize: 13 }}>{ds.name}</span>
                      <Tag style={{ fontSize: 10 }}>{DB_TYPE_CONFIG[ds.type]?.label}</Tag>
                      {ds.active && <Badge status="processing" color="green" />}
                    </Space>
                  }
                />
                <Space>
                  {!ds.active && (
                    <Tooltip title="切换到此数据源">
                      <Button
                        size="small"
                        type="link"
                        icon={<SwapOutlined />}
                        onClick={() => handleSwitch(ds.id)}
                        style={{ color: '#6366f1' }}
                      />
                    </Tooltip>
                  )}
                  <Popconfirm
                    title="确定删除此数据源吗？"
                    onConfirm={() => handleDelete(ds.id)}
                    okText="删除"
                    cancelText="取消"
                  >
                    <Button
                      size="small"
                      type="link"
                      danger
                      icon={<DeleteOutlined />}
                      style={{ color: ds.active ? '#888' : undefined }}
                      disabled={ds.active && datasources.length === 1}
                    />
                  </Popconfirm>
                </Space>
              </List.Item>
            )}
          />

          <Divider style={{ borderColor: '#2a2a4a', margin: '12px 0' }} />

          {/* 添加数据源 */}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button
              icon={<PlusOutlined />}
              onClick={() => setAddOpen(!addOpen)}
              block
              type="dashed"
              style={{ borderColor: '#3a3a5a', color: '#888' }}
            >
              {addOpen ? '取消添加' : '添加数据源'}
            </Button>

            <>
              <Button
                icon={<UploadOutlined />}
                type="dashed"
                block
                onClick={() => fileInputRef.current?.click()}
                style={{ borderColor: '#3a3a5a', color: '#6366f1' }}
              >
                上传 CSV/SQL
              </Button>
              <input
                type="file"
                ref={fileInputRef}
                style={{ display: 'none' }}
                accept=".csv,.xlsx,.xls,.sql"
                onChange={handleFileChange}
              />
            </>
          </div>

          {/* 添加表单 */}
          {addOpen && (
            <Card
              size="small"
              style={{
                background: '#1e1e2e',
                border: '1px solid #2a2a4a',
                borderRadius: 10,
                marginTop: 12,
              }}
              title={<span style={{ color: '#c0c0d0', fontSize: 13 }}>新增数据源</span>}
            >
              <Form form={addForm} layout="vertical" size="small">
                <Form.Item label="数据源名称" name="name" rules={[{ required: true, message: '请输入名称' }]}>
                  <Input placeholder="例如：生产MySQL数据库" />
                </Form.Item>
                <Form.Item label="类型" name="type" rules={[{ required: true }]}>
                  <Select onChange={(v) => setAddType(v)}>
                    <Option value="mysql">MySQL</Option>
                    <Option value="postgresql">PostgreSQL</Option>
                    <Option value="sqlite">SQLite</Option>
                    <Option value="csv">CSV 文件路径</Option>
                  </Select>
                </Form.Item>

                {(addType === 'mysql' || addType === 'postgresql') && (
                  <>
                    <Form.Item label="主机地址" name={['config', 'host']} rules={[{ required: true }]}>
                      <Input placeholder="localhost" />
                    </Form.Item>
                    <Form.Item label="端口" name={['config', 'port']}>
                      <InputNumber placeholder={addType === 'mysql' ? '3306' : '5432'} style={{ width: '100%' }} />
                    </Form.Item>
                    <Form.Item label="用户名" name={['config', 'user']} rules={[{ required: true }]}>
                      <Input placeholder="root" />
                    </Form.Item>
                    <Form.Item label="密码" name={['config', 'password']}>
                      <Input.Password placeholder="数据库密码" />
                    </Form.Item>
                    <Form.Item label="数据库名" name={['config', 'database']} rules={[{ required: true }]}>
                      <Input placeholder="mydb" />
                    </Form.Item>
                    <Button
                      type="link"
                      icon={testing === JSON.stringify({ type: addType, config: addForm.getFieldValue('config') }) ?
                        <LoadingOutlined /> : <LinkOutlined />}
                      onClick={() => handleTest(addType, addForm.getFieldValue('config'))}
                      style={{ color: '#6366f1', marginBottom: 8 }}
                    >
                      测试连接
                    </Button>
                  </>
                )}

                {addType === 'sqlite' && (
                  <Form.Item label="文件路径" name={['config', 'path']} rules={[{ required: true }]}>
                    <Input placeholder="./database/my.db" />
                  </Form.Item>
                )}

                {addType === 'csv' && (
                  <Form.Item label="文件路径" name={['config', 'path']} rules={[{ required: true }]}>
                    <Input placeholder="D:/data/myfile.csv" />
                  </Form.Item>
                )}

                <Form.Item>
                  <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd} block>
                    添加
                  </Button>
                </Form.Item>
              </Form>
            </Card>
          )}

          <Divider style={{ borderColor: '#2a2a4a', margin: '12px 0' }} />

          {/* Schema 预览 */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: '#888' }}>
              <TableOutlined style={{ marginRight: 6 }} />Schema 预览
            </div>
            <Button
              size="small"
              type="text"
              icon={<ReloadOutlined />}
              onClick={handleRefreshSchema}
              loading={schemaLoading}
              style={{ color: '#888' }}
            />
          </div>

          <Spin spinning={schemaLoading}>
            {schema?.tables?.length ? (
              schema.tables.map((table) => (
                <Card
                  key={table.name}
                  size="small"
                  style={{
                    background: '#1e1e2e',
                    border: '1px solid #2a2a4a',
                    borderRadius: 8,
                    marginBottom: 8,
                  }}
                  title={
                    <Space>
                      <TableOutlined style={{ color: '#7ec699' }} />
                      <span style={{ color: '#c0c0d0', fontSize: 13 }}>{table.name}</span>
                      {table.rowCount && (
                        <Tag style={{ fontSize: 10 }}>{table.rowCount} 行</Tag>
                      )}
                    </Space>
                  }
                >
                  {table.columns?.length ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 8px' }}>
                      {table.columns.map((col) => (
                        <Tooltip key={col.name} title={col.description || col.name}>
                          <Tag
                            style={{
                              background: '#2a2a3e',
                              border: '1px solid #3a3a5a',
                              color: '#aaa',
                              fontSize: 11,
                              margin: 0,
                            }}
                          >
                            {col.name}
                            <span style={{ color: '#6366f1', marginLeft: 4 }}>{col.type}</span>
                          </Tag>
                        </Tooltip>
                      ))}
                    </div>
                  ) : (
                    <Text type="secondary" style={{ fontSize: 12 }}>无列信息</Text>
                  )}
                </Card>
              ))
            ) : (
              <Text type="secondary" style={{ fontSize: 12 }}>
                暂无 Schema 数据，请检查数据源连接
              </Text>
            )}
          </Spin>

          {/* 示例问题 */}
          {(schema?.sampleQuestions?.length ?? 0) > 0 && (
            <>
              <Divider style={{ borderColor: '#2a2a4a', margin: '12px 0' }} />
              <div style={{ fontSize: 14, fontWeight: 600, color: '#888', marginBottom: 8 }}>
                💡 示例问题
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {schema?.sampleQuestions?.map((q, i) => (
                  <Tag
                    key={i}
                    style={{
                      background: '#2a2a3e',
                      border: '1px solid #3a3a5a',
                      color: '#a5b4fc',
                      fontSize: 12,
                      cursor: 'default',
                    }}
                  >
                    {q}
                  </Tag>
                ))}
              </div>
            </>
          )}
        </Spin>
      </Drawer>
    </>
  );
};

export default DataSourcePanel;
