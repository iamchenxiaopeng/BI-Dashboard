import React, { useState } from 'react';
import { Drawer, List, Button, Popconfirm, Empty, Tag, Tooltip, Typography, Space } from 'antd';
import {
  HistoryOutlined,
  DeleteOutlined,
  ClearOutlined,
  BarChartOutlined,
  LineChartOutlined,
  PieChartOutlined,
  NumberOutlined,
} from '@ant-design/icons';
import { getHistory, clearHistory, deleteHistoryItem } from '../api/queryApi';
import type { HistoryRecord } from '../api/queryApi';

const { Text } = Typography;

const CHART_ICON: Record<string, React.ReactNode> = {
  bar: <BarChartOutlined />,
  line: <LineChartOutlined />,
  pie: <PieChartOutlined />,
  stat: <NumberOutlined />,
};

const CHART_COLOR: Record<string, string> = {
  bar: '#6366f1',
  line: '#22c55e',
  pie: '#f59e0b',
  stat: '#06b6d4',
};

interface Props {
  onRestore: (record: HistoryRecord) => void;
}

const HistoryPanel: React.FC<Props> = ({ onRestore }) => {
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState<HistoryRecord[]>([]);

  const refresh = () => setRecords(getHistory());

  const handleOpen = () => {
    refresh();
    setOpen(true);
  };

  const handleDelete = (id: string) => {
    deleteHistoryItem(id);
    refresh();
  };

  const handleClear = () => {
    clearHistory();
    refresh();
  };

  const formatTime = (ts: number) => {
    const d = new Date(ts);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return '刚刚';
    if (diffMin < 60) return `${diffMin} 分钟前`;
    if (diffMin < 1440) return `${Math.floor(diffMin / 60)} 小时前`;
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  return (
    <>
      <Tooltip title="历史查询记录">
        <Button
          icon={<HistoryOutlined />}
          onClick={handleOpen}
          style={{
            background: 'rgba(99,102,241,0.15)',
            border: '1px solid rgba(99,102,241,0.4)',
            color: '#a5b4fc',
          }}
        >
          历史
        </Button>
      </Tooltip>

      <Drawer
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HistoryOutlined style={{ color: '#6366f1' }} />
            <span>历史查询</span>
            <Tag style={{ marginLeft: 4, background: '#1e1e3e', border: '1px solid #3a3a6a', color: '#a0a0d0' }}>
              {records.length} 条
            </Tag>
          </div>
        }
        open={open}
        onClose={() => setOpen(false)}
        width={400}
        styles={{
          body: { padding: '12px 16px', background: '#16161e' },
          header: { background: '#1a1a2e', borderBottom: '1px solid #2a2a4a', color: '#c0c0e0' },
          wrapper: { background: '#16161e' },
        }}
        extra={
          records.length > 0 ? (
            <Popconfirm
              title="确定清空全部历史记录？"
              okText="清空"
              cancelText="取消"
              onConfirm={handleClear}
              okButtonProps={{ danger: true }}
            >
              <Button
                size="small"
                icon={<ClearOutlined />}
                danger
                style={{ borderColor: '#ef4444', color: '#ef4444', background: 'transparent' }}
              >
                清空
              </Button>
            </Popconfirm>
          ) : null
        }
      >
        {records.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={<span style={{ color: '#555' }}>暂无历史查询记录</span>}
            style={{ paddingTop: 60 }}
          />
        ) : (
          <List
            dataSource={records}
            renderItem={(record) => (
              <List.Item
                style={{
                  padding: '10px 12px',
                  marginBottom: 8,
                  background: '#1e1e2e',
                  borderRadius: 8,
                  border: '1px solid #2a2a4a',
                  cursor: 'pointer',
                  transition: 'border-color 0.2s',
                }}
                onClick={() => {
                  onRestore(record);
                  setOpen(false);
                }}
                onMouseEnter={e => (e.currentTarget.style.borderColor = '#6366f1')}
                onMouseLeave={e => (e.currentTarget.style.borderColor = '#2a2a4a')}
                actions={[
                  <Popconfirm
                    key="del"
                    title="删除这条记录？"
                    okText="删除"
                    cancelText="取消"
                    onConfirm={(e) => { e?.stopPropagation(); handleDelete(record.id); }}
                    okButtonProps={{ danger: true }}
                  >
                    <Button
                      size="small"
                      type="text"
                      icon={<DeleteOutlined />}
                      danger
                      onClick={e => e.stopPropagation()}
                      style={{ color: '#666', minWidth: 0, padding: '0 4px' }}
                    />
                  </Popconfirm>,
                ]}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* 问题 */}
                  <div
                    style={{
                      color: '#c0c0e0',
                      fontWeight: 500,
                      fontSize: 14,
                      marginBottom: 6,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={record.question}
                  >
                    {record.question}
                  </div>

                  {/* 元信息行 */}
                  <Space size={6} style={{ flexWrap: 'wrap' }}>
                    <Tag
                      icon={CHART_ICON[record.chartType] || <BarChartOutlined />}
                      style={{
                        background: 'transparent',
                        border: `1px solid ${CHART_COLOR[record.chartType] || '#6366f1'}`,
                        color: CHART_COLOR[record.chartType] || '#6366f1',
                        fontSize: 11,
                      }}
                    >
                      {record.chartType}
                    </Tag>
                    <Text style={{ color: '#555', fontSize: 11 }}>
                      {record.rowCount} 条
                    </Text>
                    <Text style={{ color: '#555', fontSize: 11 }}>
                      {record.took}ms
                    </Text>
                    <Text style={{ color: '#444', fontSize: 11 }}>
                      {formatTime(record.timestamp)}
                    </Text>
                  </Space>

                  {/* SQL 预览 */}
                  <div
                    style={{
                      marginTop: 6,
                      padding: '4px 8px',
                      background: '#111122',
                      borderRadius: 4,
                      fontSize: 11,
                      color: '#7ec699',
                      fontFamily: 'monospace',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={record.sql}
                  >
                    {record.sql}
                  </div>
                </div>
              </List.Item>
            )}
          />
        )}
      </Drawer>
    </>
  );
};

export default HistoryPanel;
