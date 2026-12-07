import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { SYSTEM_TODAY, WEEK_FROM } from '../format';
import { Pagination } from '../components/ui';

interface Row {
  id: number;
  occurredAt: string;
  operatorName: string;
  operatorRole: string;
  actionType: string;
  summary: string;
  ip: string;
}
interface List { items: Row[]; total: number; page: number; pageSize: number; operators: string[]; }

const TYPES = ['登录', '商品变更', '单据过账', '账号变更'];

export function AuditPage() {
  const { user } = useAuth();
  const [draft, setDraft] = useState({ from: WEEK_FROM, to: SYSTEM_TODAY, operator: 'all', type: '单据过账' });
  const [query, setQuery] = useState(draft);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<List | null>(null);
  const [error, setError] = useState('');

  function load(q = query, p = page) {
    const sp = new URLSearchParams({ page: String(p), pageSize: '20', from: q.from, to: q.to, operator: q.operator, type: q.type });
    api<List>(`/api/audit?${sp}`).then(setData).catch((e) => setError(e.message));
  }

  useEffect(() => { load(); }, [query, page]);

  async function remove(id: number) {
    if (!window.confirm('确定删除这条操作日志？删除后不可恢复。')) return;
    await api(`/api/audit/${id}`, { method: 'DELETE' });
    load();
  }

  const pages = data ? Math.ceil(data.total / data.pageSize) : 1;
  const who = query.operator === 'all' ? '全部操作人' : query.operator;
  const typeLabel = query.type === 'all' ? '全部类型' : query.type;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>操作日志</h1>
          <div className="desc">只读 · 可按时间、操作人、类型筛选。业务员不可删除日志。</div>
        </div>
      </div>
      <div className="toolbar">
        <input className="input mono" style={{ minWidth: 120 }} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        <span style={{ color: 'var(--text-3)' }}>至</span>
        <input className="input mono" style={{ minWidth: 120 }} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        <select className="select" value={draft.operator} onChange={(e) => setDraft({ ...draft, operator: e.target.value })}>
          <option value="all">全部操作人</option>
          {(data?.operators ?? ['陈启明', '周晚青']).map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <select className="select" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
          <option value="all">全部类型</option>
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <button className="btn" type="button" onClick={() => { setPage(1); setQuery(draft); }}>查询</button>
        <button className="btn btn-ghost" type="button" onClick={() => {
          const next = { from: WEEK_FROM, to: SYSTEM_TODAY, operator: 'all', type: '单据过账' };
          setDraft(next); setPage(1); setQuery(next);
        }}>重置</button>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="card table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>时间</th><th>操作人</th><th>角色</th><th>类型</th><th>摘要</th><th>IP</th>
              {user?.role === 'admin' && <th>操作</th>}
            </tr>
          </thead>
          <tbody>
            {data?.items.map((row) => (
              <tr key={row.id}>
                <td className="mono">{row.occurredAt}</td>
                <td>{row.operatorName}</td>
                <td>{row.operatorRole}</td>
                <td><span className="tag tag-info">{row.actionType}</span></td>
                <td>{row.summary}</td>
                <td className="mono">{row.ip}</td>
                {user?.role === 'admin' && (
                  <td className="actions">
                    <button type="button" className="btn-link" style={{ color: 'var(--danger)' }} onClick={() => remove(row.id)}>删除</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <Pagination totalText={`共 ${data?.total ?? 0} 条（当前筛选：${who}，类型=${typeLabel}）`} page={page} pages={pages} onPage={setPage} />
      </div>
    </>
  );
}
