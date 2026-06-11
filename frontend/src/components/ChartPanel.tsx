import React, { useMemo, useRef, useCallback, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import { Card, Statistic, Table, Empty, Button, Space, message } from 'antd';
import {
  ArrowUpOutlined, ArrowDownOutlined, ExpandOutlined,
  DownloadOutlined, FileImageOutlined, FileExcelOutlined,
} from '@ant-design/icons';
import { toPng } from 'html-to-image';
import * as XLSX from 'xlsx';
import type { QueryResponse } from '../api/queryApi';

interface Props {
  result: QueryResponse;
  /** 紧凑模式：更小的图表、无卡片外壳、无表格、显示"点击放大" */
  compact?: boolean;
  /** 点击放大回调，compact 模式下点击图表触发 */
  onExpand?: () => void;
}

const DARK_THEME = {
  textStyle: { color: '#c0c0d0' },
  backgroundColor: 'transparent',
};

const ChartPanel: React.FC<Props> = ({ result, compact, onExpand }) => {
  const { data, chartType, chartDimensions, chartMeasures, chartTitle } = result;
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  // ─── 导出 PNG ──────────────────────────────────────────────────────────────
  const exportPNG = useCallback(async () => {
    const el = chartContainerRef.current;
    if (!el) return;
    setExporting('png');
    try {
      const dataUrl = await toPng(el, {
        backgroundColor: '#16161e',
        pixelRatio: 2,
        cacheBust: true,
      });
      const link = document.createElement('a');
      link.download = `${chartTitle || '图表'}_${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      message.success('PNG 导出成功');
    } catch (err) {
      console.error('PNG 导出失败:', err);
      message.error('PNG 导出失败');
    } finally {
      setExporting(null);
    }
  }, [chartTitle]);

  // ─── 导出 Excel ────────────────────────────────────────────────────────────
  const exportExcel = useCallback(() => {
    if (!data || data.length === 0) return message.warning('无数据可导出');
    setExporting('xlsx');
    try {
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '数据');
      XLSX.writeFile(wb, `${chartTitle || '数据导出'}_${Date.now()}.xlsx`);
      message.success(`Excel 导出成功，共 ${data.length} 条`);
    } catch (err) {
      console.error('Excel 导出失败:', err);
      message.error('Excel 导出失败');
    } finally {
      setExporting(null);
    }
  }, [data, chartTitle]);

  // 导出按钮
  const exportButtons = (
    <Space size={4}>
      <Button
        size="small"
        icon={<FileImageOutlined />}
        onClick={exportPNG}
        loading={exporting === 'png'}
        style={{ color: '#888', borderColor: '#3a3a5a' }}
        title="导出为 PNG 图片"
      >
        PNG
      </Button>
      <Button
        size="small"
        icon={<FileExcelOutlined />}
        onClick={exportExcel}
        loading={exporting === 'xlsx'}
        style={{ color: '#888', borderColor: '#3a3a5a' }}
        title="导出为 Excel 表格"
      >
        Excel
      </Button>
    </Space>
  );

  // 格式化数值
  const formatValue = (v: any) => {
    if (typeof v === 'number') {
      return v >= 10000 ? `${(v / 10000).toFixed(1)}万` : v.toLocaleString();
    }
    return String(v ?? '');
  };

  // ECharts 配置
  const option = useMemo(() => {
    if (!data || data.length === 0) return null;

    const dimCol =
      chartDimensions && chartDimensions.length > 0 ? chartDimensions[0] : Object.keys(data[0])[0];
    const measureCols =
      chartMeasures && chartMeasures.length > 0
        ? chartMeasures
        : Object.keys(data[0]).filter(k => k !== dimCol).slice(0, 1);
    const mainMeasure = measureCols[0];

    const dimValues = data.map(row => String(row[dimCol] ?? ''));
    const measureValues = data.map(row => Number(row[mainMeasure] ?? 0));

    // 饼图
    if (chartType === 'pie') {
      return {
        ...DARK_THEME,
        tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
        legend: {
          orient: 'vertical',
          right: 10,
          top: 'center',
          textStyle: { color: '#c0c0d0' },
        },
        series: [
          {
            type: 'pie',
            radius: ['45%', '72%'],
            center: ['40%', '50%'],
            itemStyle: { borderRadius: 6, borderColor: '#16161e', borderWidth: 3 },
            label: { color: '#c0c0d0' },
            data: data.map(row => ({
              name: String(row[dimCol] ?? ''),
              value: Number(row[mainMeasure] ?? 0),
            })),
          },
        ],
      };
    }

    // 折线图
    if (chartType === 'line') {
      return {
        ...DARK_THEME,
        tooltip: { trigger: 'axis' },
        grid: { left: 60, right: 30, top: 20, bottom: 40 },
        xAxis: {
          type: 'category',
          data: dimValues,
          axisLabel: { color: '#c0c0d0', rotate: data.length > 8 ? 45 : 0 },
          axisLine: { lineStyle: { color: '#3a3a6a' } },
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: '#c0c0d0' },
          splitLine: { lineStyle: { color: '#2a2a4a' } },
        },
        series: [
          {
            type: 'line',
            data: measureValues,
            smooth: true,
            symbol: 'circle',
            symbolSize: 6,
            lineStyle: { color: '#6366f1', width: 3 },
            itemStyle: { color: '#6366f1' },
            areaStyle: {
              color: {
                type: 'linear',
                x: 0, y: 0, x2: 0, y2: 1,
                colorStops: [
                  { offset: 0, color: 'rgba(99,102,241,0.4)' },
                  { offset: 1, color: 'rgba(99,102,241,0.02)' },
                ],
              },
            },
          },
        ],
      };
    }

    // 柱状图 / 默认
    return {
      ...DARK_THEME,
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: 80, right: 30, top: 20, bottom: 40 },
      xAxis: {
        type: 'category',
        data: dimValues,
        axisLabel: { color: '#c0c0d0', rotate: data.length > 8 ? 45 : 0 },
        axisLine: { lineStyle: { color: '#3a3a6a' } },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: '#c0c0d0', formatter: formatValue },
        splitLine: { lineStyle: { color: '#2a2a4a' } },
      },
      series: [
        {
          type: 'bar',
          data: measureValues.map((v, i) => ({
            value: v,
            itemStyle: {
              color: {
                type: 'linear',
                x: 0, y: 0, x2: 0, y2: 1,
                colorStops: [
                  { offset: 0, color: '#818cf8' },
                  { offset: 1, color: '#6366f1' },
                ],
              },
              borderRadius: [6, 6, 0, 0],
            },
          })),
          barWidth: '50%',
        },
      ],
    };
  }, [data, chartType, chartDimensions, chartMeasures]);

  // 指标卡
  if (chartType === 'stat' && data && data[0]) {
    const key = Object.keys(data[0])[0];
    const val = data[0][key];
    const statContent = (
      <Card
        style={{
          background: 'linear-gradient(135deg, #1e1e4a 0%, #1a1a3e 100%)',
          border: '1px solid #2a2a5a',
          borderRadius: 12,
          ...(compact ? { boxShadow: 'none', background: 'transparent', border: 'none' } : {}),
        }}
      >
        <Statistic
          title={<span style={{ color: '#a0a0d0' }}>{chartTitle || key}</span>}
          value={typeof val === 'number' ? val : String(val)}
          precision={typeof val === 'number' && val % 1 !== 0 ? 2 : 0}
          valueStyle={{ color: '#818cf8', fontSize: compact ? 28 : 36 }}
          prefix={typeof val === 'number' && val >= 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
        />
      </Card>
    );
    if (compact) {
      return (
        <div style={{ position: 'relative' }}>
          {statContent}
          <div
            onClick={onExpand}
            style={{
              position: 'absolute', top: 6, right: 6,
              color: '#666', fontSize: 18, cursor: 'pointer',
              transition: 'color 0.2s',
            }}
            onMouseEnter={e => (e.currentTarget.style.color = '#818cf8')}
            onMouseLeave={e => (e.currentTarget.style.color = '#666')}
            title="点击放大"
          >
            <ExpandOutlined />
          </div>
        </div>
      );
    }
    return statContent;
  }

  if (!option) return <Empty description="无法生成图表" />;

  // 紧凑模式
  if (compact) {
    return (
      <div
        onClick={onExpand}
        style={{
          position: 'relative',
          cursor: 'pointer',
          padding: 8,
          borderRadius: 8,
          border: '1px solid #2a2a4a',
          background: '#111122',
          transition: 'border-color 0.2s',
        }}
        onMouseEnter={e => (e.currentTarget.style.borderColor = '#6366f1')}
        onMouseLeave={e => (e.currentTarget.style.borderColor = '#2a2a4a')}
      >
        <ReactECharts
          option={option}
          style={{ height: 220 }}
          opts={{ renderer: 'svg' }}
          notMerge
        />
        <div
          style={{
            position: 'absolute', top: 8, right: 8,
            color: '#555', fontSize: 16,
            transition: 'color 0.2s',
          }}
          onMouseEnter={e => (e.currentTarget.style.color = '#818cf8')}
          onMouseLeave={e => (e.currentTarget.style.color = '#555')}
          title="点击放大"
        >
          <ExpandOutlined />
        </div>
        <div style={{ textAlign: 'center', color: '#555', fontSize: 11, marginTop: 4 }}>
          点击图表可放大查看 · 共 {result.rowCount} 条 · 耗时 {result.took}ms
        </div>
      </div>
    );
  }

    // 完整模式
    return (
      <Card
        title={<span style={{ color: '#c0c0d0' }}>{chartTitle || '数据分析结果'}</span>}
        extra={
          <Space size={4}>
            {exportButtons}
            <span style={{ color: '#666', fontSize: 12 }}>
              共 {result.rowCount} 条数据 · 耗时 {result.took}ms
            </span>
          </Space>
        }
        style={{
          background: '#1a1a2e',
          border: '1px solid #2a2a4a',
          borderRadius: 12,
        }}
        bodyStyle={{ padding: '16px 16px 8px' }}
        headStyle={{ borderBottom: '1px solid #2a2a4a', color: '#c0c0d0' }}
      >
        <div ref={chartContainerRef}>
          <ReactECharts
            option={option}
            style={{ height: 400 }}
            opts={{ renderer: 'svg' }}
            notMerge
          />
        </div>

      {/* 数据表格 */}
      {data && data.length <= 50 && (
        <div style={{ marginTop: 16 }}>
          <Table
            dataSource={data.map((row, i) => ({ ...row, _key: i }))}
            columns={Object.keys(data[0]).map(key => ({
              title: key,
              dataIndex: key,
              key,
              render: (v: any) =>
                typeof v === 'number' ? (
                  <span style={{ fontFamily: 'monospace', color: '#c0c0e0' }}>
                    {v.toLocaleString()}
                  </span>
                ) : (
                  String(v ?? '')
                ),
            }))}
            rowKey="_key"
            size="small"
            pagination={{ pageSize: 5, size: 'small' }}
            style={{ background: 'transparent' }}
            locale={{ emptyText: '暂无数据' }}
          />
        </div>
      )}
    </Card>
  );
};

export default ChartPanel;
