import React, { useState } from 'react';
import { Input, Button, Space, Card, Tag } from 'antd';
import { SendOutlined, ThunderboltOutlined } from '@ant-design/icons';

const EXAMPLE_QUESTIONS = [
  '上月华东区各品类销售额',
  '各地区销售额排行',
  '最近30天每天的订单金额趋势',
  '销量最好的5个产品',
  '各渠道订单数量分布',
  '华南区用户年龄分布',
];

interface Props {
  onSubmit: (question: string) => void;
  loading: boolean;
}

const QueryInput: React.FC<Props> = ({ onSubmit, loading }) => {
  const [value, setValue] = useState('');

  const handleSubmit = () => {
    const q = value.trim();
    if (q) {
      onSubmit(q);
      setValue('');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <Card
      style={{
        marginBottom: 24,
        background: 'linear-gradient(135deg, #1e1e3a 0%, #1a1a2e 100%)',
        border: '1px solid #2a2a5a',
        borderRadius: 12,
      }}
      bodyStyle={{ padding: 24 }}
    >
      <div style={{ marginBottom: 16 }}>
        <Space>
          <ThunderboltOutlined style={{ color: '#6366f1' }} />
          <span style={{ color: '#c0c0e0', fontSize: 15 }}>
            用自然语言提问，AI 自动生成 SQL 并展示图表
          </span>
        </Space>
      </div>

      <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
        <Input
          size="large"
          value={value}
          onChange={e => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入你的问题，如「上月各区域销售额排行」"
          disabled={loading}
          style={{
            background: '#111122',
            borderColor: '#3a3a6a',
            color: '#e0e0ff',
          }}
        />
        <Button
          type="primary"
          size="large"
          icon={<SendOutlined />}
          onClick={handleSubmit}
          loading={loading}
          disabled={!value.trim()}
          style={{
            background: 'linear-gradient(135deg, #6366f1, #a855f7)',
            border: 'none',
          }}
        >
          {loading ? '分析中' : '查询'}
        </Button>
      </Space.Compact>

      <div>
        <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>💡 试试这些问题：</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {EXAMPLE_QUESTIONS.map(q => (
            <Tag
              key={q}
              style={{
                cursor: 'pointer',
                background: '#1e1e3e',
                border: '1px solid #3a3a6a',
                color: '#a0a0d0',
                padding: '4px 12px',
                borderRadius: 16,
              }}
              onClick={() => {
                setValue(q);
                onSubmit(q);
              }}
            >
              {q}
            </Tag>
          ))}
        </div>
      </div>
    </Card>
  );
};

export default QueryInput;
