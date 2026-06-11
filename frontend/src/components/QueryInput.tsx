import React, { useState, useEffect, useMemo } from 'react';
import { Input, Button, Space, Card, Tag } from 'antd';
import { SendOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { Datasource, SchemaInfo } from '../api/queryApi';

interface Props {
  onSubmit: (question: string) => void;
  loading: boolean;
  datasource?: Datasource | null;
  schema?: SchemaInfo | null;
  dsVersion?: number;
}

// 根据 schema 动态生成推荐问题
function generateQuestions(schema: SchemaInfo | null | undefined, datasource: Datasource | null | undefined): string[] {
  // 优先使用后端生成的 sampleQuestions
  if (schema?.sampleQuestions && schema.sampleQuestions.length > 0) {
    return schema.sampleQuestions.slice(0, 8);
  }

  const questions = new Set<string>();

  // 如果有表结构，根据字段名智能生成
  if (schema?.tables?.length) {
    const tables = schema.tables;
    const allColumns = tables.flatMap(t => t.columns?.map(c => c.name.toLowerCase()) || []);
    const colSet = new Set(allColumns);
    const tableName = tables[0]?.name || '数据';

    // 通用推荐
    questions.add('显示所有数据');
    questions.add(`查看 ${tableName} 表的所有字段`);
    questions.add(`共有多少条记录`);

    // 根据字段名推断
    const hasSales = colSet.has('sales') || colSet.has('amount') || colSet.has('price') || colSet.has('total') || colSet.has('revenue');
    const hasProduct = colSet.has('product') || colSet.has('product_name') || colSet.has('item');
    const hasRegion = colSet.has('region') || colSet.has('area') || colSet.has('city') || colSet.has('province');
    const hasDate = colSet.has('date') || colSet.has('created_at') || colSet.has('order_date');
    const hasCategory = colSet.has('category') || colSet.has('type');
    const hasAge = colSet.has('age');
    const hasName = colSet.has('name') || colSet.has('username');
    const hasStatus = colSet.has('status') || colSet.has('state');

    if (hasSales) {
      if (hasRegion) questions.add('各地区销售额排行');
      if (hasProduct) questions.add('销量最好的5个产品');
      if (hasCategory) questions.add('各品类销售额占比');
      if (hasDate) questions.add('最近30天收入趋势');
      questions.add('总销售额是多少');
    }
    if (hasAge) {
      questions.add('年龄最大的是谁');
      questions.add('年龄分布统计');
    }
    if (hasName && hasRegion) questions.add('按地区统计人数');
    if (hasStatus) questions.add('各状态数量统计');

    // 兜底：用前几列生成
    if (questions.size <= 3) {
      const firstFew = allColumns.slice(0, 3);
      if (firstFew.length >= 2) {
        questions.add(`按 ${firstFew.join('、')} 查看数据`);
      }
    }
  } else if (datasource) {
    // 只有数据源信息，没有 schema
    questions.add('显示所有数据');
    questions.add(`查看 ${datasource.name} 的数据`);
    questions.add('统计总行数');
  }

  return Array.from(questions).slice(0, 8);
}

const QueryInput: React.FC<Props> = ({ onSubmit, loading, datasource, schema, dsVersion }) => {
  const [value, setValue] = useState('');

  const exampleQuestions = useMemo(
    () => generateQuestions(schema, datasource),
    [schema, datasource, dsVersion]
  );

  // 数据源变化时，如果当前输入框中的问题是旧推荐问题之一，清空它
  useEffect(() => {
    setValue('');
  }, [dsVersion]);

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

  // 数据源类型中文名
  const dsTypeName = useMemo(() => {
    if (!datasource) return '';
    const map: Record<string, string> = {
      sqlite: 'SQLite',
      mysql: 'MySQL',
      postgresql: 'PostgreSQL',
      csv: 'CSV',
    };
    return map[datasource.type] || datasource.type.toUpperCase();
  }, [datasource]);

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
          {datasource && (
            <Tag style={{ background: '#2a2a4a', color: '#a0a0d0', border: 'none', fontSize: 12 }}>
              当前: {datasource.name} ({dsTypeName})
            </Tag>
          )}
        </Space>
      </div>

      <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
        <Input
          size="large"
          value={value}
          onChange={e => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={`输入你的问题，如「${exampleQuestions[0] || '显示所有数据'}」`}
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
        <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>
          {datasource ? `💡 试试关于「${datasource.name}」的问题：` : '💡 试试这些问题：'}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {exampleQuestions.map(q => (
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
