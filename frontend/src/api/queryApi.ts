import axios from 'axios';

const API_BASE = '/api';

export interface QueryRequest {
  question: string;
}

export interface QueryResponse {
  success: boolean;
  question?: string;
  sql?: string;
  rawSQL?: string;
  data?: any[];
  rowCount?: number;
  chartType?: string;
  chartTitle?: string;
  chartDimensions?: string[];
  chartMeasures?: string[];
  chartOptions?: any;
  took?: number;
  error?: string;
  code?: string;
  suggestions?: string[];
  meta?: { attempts: number; warnings: string[] };
}

export interface SchemaInfo {
  tables: {
    name: string;
    description: string;
    rowCount: string;
    columns: { name: string; type: string; description: string }[];
  }[];
  sampleQuestions: string[];
}

/** SSE 进度步骤 */
export interface ProgressStep {
  step: number;
  label: string;
  status: 'loading' | 'done' | 'error';
}

/** 意图解析结果 */
export interface IntentData {
  original: string;
  intent: string;
  keywords: string[];
  timeRange: string;
  metrics: string;
  dimensions: string;
  filters: string;
}

export interface SSECallbacks {
  onProgress?: (step: ProgressStep) => void;
  onIntent?: (intent: IntentData) => void;
  onSQL?: (sql: string, meta: any) => void;
  onResult?: (result: QueryResponse) => void;
  onError?: (err: { error: string; code: string; suggestions?: string[] }) => void;
}

/**
 * 通过 SSE 流式查询
 * 连接 GET /api/query/stream?question=xxx
 * 实时回调进度、SQL、结果
 */
export function streamQuery(question: string, callbacks: SSECallbacks): () => void {
  const url = `${API_BASE}/query/stream?question=${encodeURIComponent(question)}`;
  const es = new EventSource(url);

  es.addEventListener('progress', (e) => {
    try {
      const data = JSON.parse((e as MessageEvent).data) as ProgressStep;
      callbacks.onProgress?.(data);
    } catch {}
  });

  es.addEventListener('intent', (e) => {
    try {
      const data = JSON.parse((e as MessageEvent).data) as IntentData;
      callbacks.onIntent?.(data);
    } catch {}
  });

  es.addEventListener('sql', (e) => {
    try {
      const data = JSON.parse((e as MessageEvent).data);
      callbacks.onSQL?.(data.sql, data.meta);
    } catch {}
  });

  es.addEventListener('result', (e) => {
    try {
      const data = JSON.parse((e as MessageEvent).data) as QueryResponse;
      callbacks.onResult?.(data);
    } catch {}
    es.close();
  });

  es.addEventListener('error', (e) => {
    // 区分 SSE 连接错误和业务错误
    if ((e as MessageEvent).data) {
      try {
        const data = JSON.parse((e as MessageEvent).data);
        callbacks.onError?.(data);
      } catch {}
    } else {
      callbacks.onError?.({ error: '网络连接失败，请检查后端服务是否启动', code: 'NETWORK_ERROR' });
    }
    es.close();
  });

  // 返回取消函数
  return () => es.close();
}

/** 传统 POST 查询（保留兼容） */
export async function submitQuery(question: string): Promise<QueryResponse> {
  const res = await axios.post<QueryResponse>(`${API_BASE}/query`, { question });
  return res.data;
}

export async function getSchema(): Promise<SchemaInfo> {
  const res = await axios.get<{ success: boolean; schema: SchemaInfo }>(`${API_BASE}/query/schema`);
  return res.data.schema;
}

// ===== 历史记录管理 =====

const HISTORY_KEY = 'ai_bi_query_history';
const MAX_HISTORY = 50;

export interface HistoryRecord {
  id: string;
  question: string;
  sql: string;
  chartType: string;
  chartTitle: string;
  rowCount: number;
  took: number;
  timestamp: number;
  result: QueryResponse;
}

export function saveHistory(result: QueryResponse): void {
  if (!result.success || !result.question || !result.sql) return;
  const record: HistoryRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    question: result.question,
    sql: result.sql,
    chartType: result.chartType || 'bar',
    chartTitle: result.chartTitle || result.question,
    rowCount: result.rowCount || 0,
    took: result.took || 0,
    timestamp: Date.now(),
    result,
  };

  const existing = getHistory();
  const updated = [record, ...existing].slice(0, MAX_HISTORY);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch {}
}

export function getHistory(): HistoryRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as HistoryRecord[]) : [];
  } catch {
    return [];
  }
}

export function clearHistory(): void {
  localStorage.removeItem(HISTORY_KEY);
}

export function deleteHistoryItem(id: string): void {
  const updated = getHistory().filter(r => r.id !== id);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch {}
}

// ===== 数据源管理 =====

export interface Datasource {
  id: string;
  name: string;
  type: 'sqlite' | 'mysql' | 'postgresql' | 'csv';
  active: boolean;
  config: Record<string, any>;
}

export async function getDatasources(): Promise<Datasource[]> {
  const res = await axios.get<{ success: boolean; data: Datasource[] }>(`${API_BASE}/datasources`);
  return res.data.data;
}

export async function getActiveDatasource(): Promise<Datasource | null> {
  const res = await axios.get<{ success: boolean; data: Datasource | null }>(`${API_BASE}/datasources/active`);
  return res.data.success ? res.data.data : null;
}

export async function switchDatasource(id: string): Promise<void> {
  await axios.post(`${API_BASE}/datasources/switch`, { id });
}

export async function addDatasource(ds: Omit<Datasource, 'active'>): Promise<void> {
  await axios.post(`${API_BASE}/datasources/add`, ds);
}

export async function removeDatasource(id: string): Promise<void> {
  await axios.delete(`${API_BASE}/datasources/${id}`);
}

export async function testConnection(ds: { type: string; config: Record<string, any> }): Promise<{ success: boolean; message: string }> {
  const res = await axios.post(`${API_BASE}/datasources/test`, ds);
  return res.data;
}

export async function uploadFile(file: File): Promise<{ datasource: Datasource; schema: any; tableName: string }> {
  // 新方案：用 FileReader 读取为 base64，发送 JSON 到 /api/datasources/upload-content
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64Content = (reader.result as string).split(',')[1]; // data:application/octet-stream;base64,XXX
        const res = await axios.post(`${API_BASE}/datasources/upload-content`, {
          filename: file.name,
          content: base64Content,
          type: file.type,
        });
        resolve(res.data.data);
      } catch (err: any) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}
