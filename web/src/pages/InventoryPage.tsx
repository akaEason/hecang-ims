import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { qtyColor, signed } from '../format';
import { Pagination } from '../components/ui';

interface Row {
  id: number;
  code: string;
  name: string;
  spec: string;
  unit: string;
  category: string;
  safetyStock: number;
  qtyOnHand: number;
  gap: number;
  level: 'severe' | 'low' | 'ok';
}
interface List { items: Row[]; total: number; page: number; pageSize: number; alertCount: number; alertNames: string[]; }

const CATS = ['纸品', '清洁', '零食', '日杂'];

export function InventoryPage() {
  const [draft, setDraft] = useState({ q: '', category: 'all', level: 'low' });
  const [query, setQuery] = useState(draft);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<List | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const sp = new URLSearchParams({ page: String(page), pageSize: '20', level: query.level });
    if (query.q) sp.set('q', query.q);
    if (query.category !== 'all') sp.set('category', query.category);
    api<List>(`/api/inventory?${sp}`).then(setData).catch((e) => setError(e.message));
  }, [query, page]);

  const pages = data ? Math.ceil(data.total / data.pageSize) : 1;
  const footer = query.level === 'low'
    ? `共 ${data?.total ?? 0} 条（筛选：仅低库存）· 顶部预警数仍为全局 ${data?.alertCount ?? 0}，不受列表筛选影响`
    : `共 ${data?.total ?? 0} 条`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>库存结存</h1>
          <div className="desc">按商品查看当前结存；低于安全库存以预警标识</div>
        </div>
        <div className="page-actions">
          <Link className="btn" to="/inventory/ledger">查看流水</Link>
        </div>
      </div>
      {data && data.alertCount > 0 && (
        <div className="alert alert-warn">
          <strong>{data.alertCount} 个商品低于安全库存</strong>：{data.alertNames.join('、')}。建议安排采购补货。
        </div>
      )}
      <div className="toolbar">
        <div className="search-wrap">
          <span className="search-ico">⌕</span>
          <input className="input" placeholder="搜索名称 / 编码" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); setQuery(draft); } }} />
        </div>
        <select className="select" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
          <option value="all">全部分类</option>
          {CATS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="select" value={draft.level} onChange={(e) => setDraft({ ...draft, level: e.target.value })}>
          <option value="all">全部</option>
          <option value="low">仅低库存</option>
        </select>
        <button className="btn" type="button" onClick={() => { setPage(1); setQuery(draft); }}>查询</button>
        <button className="btn btn-ghost" type="button" onClick={() => { const next = { q: '', category: 'all', level: 'all' }; setDraft(next); setPage(1); setQuery(next); }}>重置为全部</button>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="card table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>编码</th><th>商品</th><th>规格</th><th>单位</th><th>分类</th>
              <th className="ta-r">安全库存</th><th className="ta-r">当前结存</th><th className="ta-r">差额</th><th>预警</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((p) => (
              <tr key={p.id}>
                <td className="mono">{p.code}</td>
                <td>{p.name}</td>
                <td>{p.spec}</td>
                <td>{p.unit}</td>
                <td>{p.category}</td>
                <td className="ta-r mono">{p.safetyStock}</td>
                <td className="ta-r mono" style={{ color: qtyColor(p.level), fontWeight: p.level === 'ok' ? undefined : 600 }}>{p.qtyOnHand}</td>
                <td className="ta-r mono" style={{ color: p.gap < 0 ? (p.level === 'severe' ? 'var(--danger)' : 'var(--warn)') : 'var(--success)' }}>{signed(p.gap)}</td>
                <td>
                  {p.level === 'severe' && <span className="tag tag-danger">严重偏低</span>}
                  {p.level === 'low' && <span className="tag tag-warn">低库存</span>}
                  {p.level === 'ok' && <span className="tag tag-ok">正常</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pagination totalText={footer} page={page} pages={pages} onPage={setPage} />
      </div>
    </>
  );
}
