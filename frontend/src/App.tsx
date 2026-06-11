import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Layout, Typography, message, ConfigProvider, theme, Tag, Modal } from 'antd';
import {
  BarChartOutlined,
  LoadingOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  RobotOutlined,
  CodeOutlined,
  PieChartOutlined,
  BulbOutlined,
  ClockCircleOutlined,
  TagOutlined,
  FilterOutlined,
  PartitionOutlined,
} from '@ant-design/icons';
import QueryInput from './components/QueryInput';
import ChartPanel from './components/ChartPanel';
import SchemaPanel from './components/SchemaPanel';
import HistoryPanel from './components/HistoryPanel';
import DataSourcePanel from './components/DataSourcePanel';
import { streamQuery, saveHistory, getActiveDatasource, getSchema } from './api/queryApi';
import type { QueryResponse, ProgressStep, HistoryRecord, IntentData, Datasource, SchemaInfo } from './api/queryApi';

const { Header, Content } = Layout;
const { Title } = Typography;

// ─── 三步定义 ────────────────────────────────────────────────────────────────
const TIMELINE_CONFIG = [
  { label: '理解问题', icon: <RobotOutlined />, color: '#818cf8' },
  { label: '生成 SQL', icon: <CodeOutlined />, color: '#7ec699' },
  { label: '生成图表', icon: <PieChartOutlined />, color: '#f59e0b' },
] as const;

type StepStatus = 'wait' | 'process' | 'finish' | 'error';

// ─── 打字机效果 Hook ─────────────────────────────────────────────────────────
function useTypewriter(text: string, speed: number = 10, trigger: boolean) {
  const [display, setDisplay] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!trigger || !text) { setDisplay(text || ''); setDone(true); return; }
    setDisplay('');
    setDone(false);
    let i = 0;
    const timer = setInterval(() => {
      i++;
      if (i <= text.length) { setDisplay(text.slice(0, i)); }
      else { clearInterval(timer); setDone(true); }
    }, speed);
    return () => clearInterval(timer);
  }, [text, speed, trigger]);

  return { display, done };
}

const App: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<QueryResponse | null>(null);
  const [currentSQL, setCurrentSQL] = useState('');
  const [stepStatus, setStepStatus] = useState<StepStatus[]>(['wait', 'wait', 'wait']);
  const [intent, setIntent] = useState<IntentData | null>(null);
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const cancelRef = useRef<(() => void) | null>(null);

  // 当前数据源和 Schema（数据源切换后同步更新）
  const [currentDatasource, setCurrentDatasource] = useState<Datasource | null>(null);
  const [currentSchema, setCurrentSchema] = useState<SchemaInfo | null>(null);
  const [dsVersion, setDsVersion] = useState(0); // 用于触发子组件重新加载

  // 加载当前数据源和 Schema
  const refreshDatasource = useCallback(async () => {
    try {
      const [ds, schema] = await Promise.all([getActiveDatasource(), getSchema()]);
      setCurrentDatasource(ds);
      setCurrentSchema(schema);
      setDsVersion(v => v + 1);
    } catch (err) {
      console.error('刷新数据源失败:', err);
    }
  }, []);

  // 页面首次加载时获取
  useEffect(() => {
    refreshDatasource();
  }, [refreshDatasource]);

  // SQL 打字机
  const [sqlTrigger, setSqlTrigger] = useState(false);
  const { display: typedSQL, done: sqlTyped } = useTypewriter(currentSQL, 10, sqlTrigger);

  const reset = () => {
    setStepStatus(['wait', 'wait', 'wait']);
    setResult(null);
    setCurrentSQL('');
    setIntent(null);
    setSqlTrigger(false);
  };

  const handleQuery = useCallback((question: string) => {
    if (cancelRef.current) { cancelRef.current(); cancelRef.current = null; }
    setLoading(true);
    reset();

    const cancel = streamQuery(question, {
      onProgress: (step: ProgressStep) => {
        const idx = step.step - 1;
        setStepStatus(prev => {
          const next = [...prev];
          if (step.status === 'loading') next[idx] = 'process';
          else if (step.status === 'done') next[idx] = 'finish';
          else if (step.status === 'error') next[idx] = 'error';
          return next;
        });
      },

      onIntent: (data: IntentData) => {
        setIntent(data);
      },

      onSQL: (sql: string) => {
        setCurrentSQL(sql);
        setSqlTrigger(true);
      },

      onResult: (res: QueryResponse) => {
        setStepStatus(['finish', 'finish', 'finish']);
        setResult(res);
        saveHistory(res);
        setLoading(false);
        message.success(`返回 ${res.rowCount} 条数据，耗时 ${res.took}ms`);
        cancelRef.current = null;
      },

      onError: (err) => {
        setLoading(false);
        message.error(err.error || '查询失败');
        cancelRef.current = null;
      },
    });

    cancelRef.current = cancel;
  }, []);

  const handleRestore = useCallback((record: HistoryRecord) => {
    setResult(record.result);
    setCurrentSQL(record.sql);
    setStepStatus(['finish', 'finish', 'finish']);
    message.info('已加载历史查询结果');
  }, []);

  // ─── 时间轴节点渲染 ───────────────────────────────────────────────────────
  const renderNode = (s: StepStatus, cfg: typeof TIMELINE_CONFIG[number]) => {
    const size = 32;
    const baseStyle: React.CSSProperties = {
      width: size, height: size, borderRadius: '50%',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 14, flexShrink: 0, zIndex: 1,
      transition: 'all 0.35s ease',
    };

    if (s === 'process') {
      return (
        <div style={{ ...baseStyle, background: 'rgba(99,102,241,0.18)', border: '2px solid #6366f1' }}>
          <LoadingOutlined style={{ color: '#6366f1', fontSize: 16 }} />
        </div>
      );
    }
    if (s === 'finish') {
      return (
        <div style={{ ...baseStyle, background: 'rgba(34,197,94,0.12)', border: '2px solid #22c55e' }}>
          <CheckCircleOutlined style={{ color: '#22c55e', fontSize: 16 }} />
        </div>
      );
    }
    if (s === 'error') {
      return (
        <div style={{ ...baseStyle, background: 'rgba(239,68,68,0.12)', border: '2px solid #ef4444' }}>
          <CloseCircleOutlined style={{ color: '#ef4444', fontSize: 16 }} />
        </div>
      );
    }
    // wait
    return (
      <div style={{ ...baseStyle, background: '#1e1e2e', border: '2px solid #3a3a5a' }}>
        <span style={{ color: '#555', fontSize: 14 }}>{cfg.icon}</span>
      </div>
    );
  };

  // ─── 时间轴线 ─────────────────────────────────────────────────────────────
  const renderLine = (from: StepStatus, to: StepStatus) => {
    const active = from === 'finish' || from === 'process';
    return (
      <div
        style={{
          width: 2,
          flex: 1,
          minHeight: 20,
          marginLeft: 15, // 居中于节点 (32/2 - 1)
          background: active ? '#6366f1' : '#2a2a4a',
          transition: 'background 0.5s',
        }}
      />
    );
  };

  // ─── 步骤内容 ─────────────────────────────────────────────────────────────
  const renderContent = (idx: number, s: StepStatus) => {
    if (s === 'wait') {
      return (
        <div style={{ color: '#555', fontSize: 13, padding: '4px 0' }}>
          等待中…
        </div>
      );
    }

    // Step 0: 意图解析
    if (idx === 0 && intent) {
      return (
        <div
          style={{
            background: '#111122', borderRadius: 8, padding: '12px 14px',
            border: '1px solid #2a2a4a',
            animation: 'fadeSlideIn 0.4s ease-out',
          }}
        >
          <div style={{ color: '#888', fontSize: 12, marginBottom: 4 }}>原始问题</div>
          <div style={{ color: '#c8c8e0', fontSize: 13, marginBottom: 10 }}>{intent.original}</div>
          <div style={{ color: '#888', fontSize: 12, marginBottom: 4 }}>解析意图</div>
          <div style={{ color: '#a5b4fc', fontSize: 13, fontWeight: 500, marginBottom: 10 }}>
            {intent.intent}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {intent.metrics && (
              <Tag icon={<BarChartOutlined />} color="blue" style={{ fontSize: 11 }}>指标：{intent.metrics}</Tag>
            )}
            {intent.dimensions && (
              <Tag icon={<PartitionOutlined />} color="purple" style={{ fontSize: 11 }}>维度：{intent.dimensions}</Tag>
            )}
            {intent.timeRange && (
              <Tag icon={<ClockCircleOutlined />} color="cyan" style={{ fontSize: 11 }}>时间：{intent.timeRange}</Tag>
            )}
            {intent.filters && (
              <Tag icon={<FilterOutlined />} color="orange" style={{ fontSize: 11 }}>筛选：{intent.filters}</Tag>
            )}
            {intent.keywords.map((k, i) => (
              <Tag key={i} icon={<TagOutlined />} style={{ fontSize: 11 }}>{k}</Tag>
            ))}
          </div>
        </div>
      );
    }

    if (idx === 0 && s === 'process') {
      return (
        <div style={{ color: '#6a6a9a', fontSize: 13, padding: '4px 0' }}>
          <LoadingOutlined style={{ marginRight: 6, color: '#6366f1' }} />
          正在解析您的查询意图…
        </div>
      );
    }

    // Step 1: SQL 打字机
    if (idx === 1 && currentSQL) {
      return (
        <div
          style={{
            background: '#0d1117', borderRadius: 8, padding: '12px 14px',
            border: '1px solid #21262d',
            fontFamily: "'Fira Code', Consolas, 'Courier New', monospace",
            fontSize: 13, lineHeight: 1.7, color: '#7ec699',
            minHeight: 36,
            animation: 'fadeSlideIn 0.4s ease-out',
          }}
        >
          <code style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {typedSQL}
            {!sqlTyped && (
              <span
                style={{
                  display: 'inline-block', width: 8, height: 16,
                  background: '#6366f1', marginLeft: 2, verticalAlign: 'middle',
                  animation: 'blink 1s step-end infinite',
                }}
              />
            )}
          </code>
        </div>
      );
    }

    if (idx === 1 && s === 'process' && !currentSQL) {
      return (
        <div style={{ color: '#6a6a9a', fontSize: 13, padding: '4px 0' }}>
          <LoadingOutlined style={{ marginRight: 6, color: '#6366f1' }} />
          正在生成 SQL 查询语句…
        </div>
      );
    }

    // Step 2: 图表（compact 模式）
    if (idx === 2 && result?.success && result.data && result.data.length > 0) {
      return (
        <div
          style={{
            animation: 'fadeSlideIn 0.5s ease-out',
          }}
        >
          <ChartPanel result={result} compact onExpand={() => setChartModalOpen(true)} />
        </div>
      );
    }

    if (idx === 2 && s === 'process') {
      return (
        <div style={{ color: '#6a6a9a', fontSize: 13, padding: '4px 0' }}>
          <LoadingOutlined style={{ marginRight: 6, color: '#6366f1' }} />
          正在查询数据并生成图表…
        </div>
      );
    }

    return null;
  };

  const hasStarted = stepStatus.some(s => s !== 'wait');

  return (
    <ConfigProvider
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#6366f1',
          borderRadius: 8,
          colorBgContainer: '#1e1e2e',
          colorBgElevated: '#2a2a3e',
          colorBorder: '#3a3a5a',
        },
      }}
    >
      {/* 全局动画 */}
      <style>{`
        @keyframes fadeSlideIn {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50%       { opacity: 0; }
        }
      `}</style>

      <Layout style={{ minHeight: '100vh', background: '#16161e' }}>
        <Header
          style={{
            background: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '0 24px', height: 56,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <BarChartOutlined style={{ fontSize: 24, color: '#fff' }} />
            <Title level={4} style={{ color: '#fff', margin: 0 }}>AI BI 智能看板</Title>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <DataSourcePanel onSchemaChange={refreshDatasource} />
            <HistoryPanel onRestore={handleRestore} />
            <span style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13 }}>
              NL2SQL · 自然语言数据分析
            </span>
          </div>
        </Header>

        <Layout style={{ background: 'transparent' }}>
          <Content style={{ padding: 24, maxWidth: 860, margin: '0 auto', width: '100%' }}>
            {/* 查询输入区 */}
            <QueryInput
              onSubmit={handleQuery}
              loading={loading}
              datasource={currentDatasource}
              schema={currentSchema}
              dsVersion={dsVersion}
            />

            {/* ─── 垂直时间轴 ─── */}
            {hasStarted && (
              <div
                style={{
                  background: '#1a1a2e', borderRadius: 12,
                  padding: '24px 28px', border: '1px solid #2a2a4a',
                }}
              >
                {TIMELINE_CONFIG.map((cfg, i) => {
                  const s = stepStatus[i];
                  const isLast = i === TIMELINE_CONFIG.length - 1;

                  return (
                    <div key={i} style={{ display: 'flex', gap: 16 }}>
                      {/* 左侧：时间轴节点 + 线 */}
                      <div
                        style={{
                          display: 'flex', flexDirection: 'column', alignItems: 'center',
                          minWidth: 32,
                        }}
                      >
                        {renderNode(s, cfg)}
                        {!isLast && renderLine(s, stepStatus[i + 1])}
                      </div>

                      {/* 右侧：标题 + 内容 */}
                      <div
                        style={{
                          flex: 1, paddingBottom: isLast ? 0 : 24,
                          paddingTop: 2,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 14, fontWeight: 600, marginBottom: 10,
                            color:
                              s === 'finish' ? '#22c55e' :
                              s === 'error' ? '#ef4444' :
                              s === 'process' ? '#a5b4fc' : '#555',
                            transition: 'color 0.3s',
                          }}
                        >
                          {cfg.label}
                          {s === 'process' && (
                            <span style={{ fontSize: 11, color: '#6366f1', marginLeft: 8, fontWeight: 400 }}>
                              进行中
                            </span>
                          )}
                          {s === 'finish' && (
                            <span style={{ fontSize: 11, color: '#22c55e', marginLeft: 8, fontWeight: 400 }}>
                              完成
                            </span>
                          )}
                        </div>
                        {renderContent(i, s)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ─── 空状态 ─── */}
            {!hasStarted && (
              <div style={{ textAlign: 'center', padding: 60, color: '#6a6a8a' }}>
                <BarChartOutlined style={{ fontSize: 64, marginBottom: 16, opacity: 0.3 }} />
                <div style={{ fontSize: 16, marginBottom: 8 }}>输入自然语言，让 AI 帮你分析数据</div>
                <div style={{ fontSize: 13 }}>
                  例如：「上月华东区各品类销售额」「最近30天每天的收入趋势」
                </div>
              </div>
            )}
          </Content>
        </Layout>

        <SchemaPanel datasource={currentDatasource} schema={currentSchema} dsVersion={dsVersion} />

        {/* ─── 图表全屏 Modal ─── */}
        <Modal
          open={chartModalOpen}
          onCancel={() => setChartModalOpen(false)}
          footer={null}
          width="90vw"
          style={{ top: 20 }}
          bodyStyle={{
            background: '#16161e',
            padding: 16,
            maxHeight: 'calc(100vh - 120px)',
            overflow: 'auto',
          }}
          styles={{ body: { background: '#16161e', padding: 16 } }}
          title={
            <span style={{ color: '#c0c0d0' }}>
              {result?.chartTitle || '数据分析结果'}
              <span style={{ marginLeft: 12, fontSize: 12, color: '#666' }}>
                共 {result?.rowCount ?? 0} 条数据 · 耗时 {result?.took ?? 0}ms
              </span>
            </span>
          }
        >
          {result && <ChartPanel result={result} />}
        </Modal>
      </Layout>
    </ConfigProvider>
  );
};

export default App;
