import React, { useState, useEffect } from 'react';
import { Drawer, Tag, Collapse, Typography, Button, Space } from 'antd';
import {
  DatabaseOutlined,
  QuestionCircleOutlined,
  MenuOutlined,
} from '@ant-design/icons';
import { getSchema } from '../api/queryApi';
import type { SchemaInfo } from '../api/queryApi';

const { Text, Title } = Typography;

const SchemaPanel: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [schema, setSchema] = useState<SchemaInfo | null>(null);

  useEffect(() => {
    getSchema()
      .then(setSchema)
      .catch(console.error);
  }, []);

  return (
    <>
      <Button
        type="text"
        icon={<MenuOutlined />}
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed',
          right: 16,
          top: 72,
          zIndex: 100,
          color: '#a0a0d0',
          background: '#1a1a2e',
          border: '1px solid #3a3a6a',
          borderRadius: 8,
        }}
      >
        数据表结构
      </Button>

      <Drawer
        title={
          <Space>
            <DatabaseOutlined style={{ color: '#6366f1' }} />
            <span style={{ color: '#c0c0d0' }}>数据库 Schema</span>
          </Space>
        }
        placement="right"
        onClose={() => setOpen(false)}
        open={open}
        width={420}
        styles={{
          body: { background: '#16161e', padding: 16 },
          header: { background: '#1a1a2e', borderBottom: '1px solid #2a2a4a' },
        }}
      >
        {schema && (
          <div>
            <Collapse
              ghost
              defaultActiveKey={schema.tables.map(t => t.name)}
              items={schema.tables.map(table => ({
                key: table.name,
                label: (
                  <span style={{ color: '#c0c0d0' }}>
                    <DatabaseOutlined style={{ marginRight: 8, color: '#6366f1' }} />
                    {table.name} ({table.description})
                    <Tag style={{ marginLeft: 8, background: '#2a2a4a', color: '#888', border: 'none' }}>
                      {table.rowCount} 行
                    </Tag>
                  </span>
                ),
                children: (
                  <div>
                    {table.columns.map(col => (
                      <div
                        key={col.name}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          padding: '4px 0',
                          borderBottom: '1px solid #1e1e3a',
                          fontSize: 13,
                        }}
                      >
                        <code
                          style={{
                            color: '#818cf8',
                            minWidth: 100,
                            fontFamily: 'monospace',
                          }}
                        >
                          {col.name}
                        </code>
                        <Tag
                          style={{
                            background: '#2a2a4a',
                            color: '#a0a0d0',
                            border: 'none',
                            fontSize: 11,
                            minWidth: 50,
                            textAlign: 'center',
                          }}
                        >
                          {col.type}
                        </Tag>
                        <span style={{ color: '#888', marginLeft: 8 }}>{col.description}</span>
                      </div>
                    ))}
                  </div>
                ),
              }))}
            />

            {/* 示例问题 */}
            <div style={{ marginTop: 24 }}>
              <Title level={5} style={{ color: '#c0c0d0' }}>
                <QuestionCircleOutlined style={{ marginRight: 8, color: '#a855f7' }} />
                试试这些问题
              </Title>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {schema.sampleQuestions.map(q => (
                  <Tag
                    key={q}
                    style={{
                      background: '#1e1e3e',
                      border: '1px solid #3a3a6a',
                      color: '#a0a0d0',
                      padding: '4px 12px',
                      borderRadius: 16,
                    }}
                  >
                    {q}
                  </Tag>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
};

export default SchemaPanel;
