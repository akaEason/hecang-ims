import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { SYSTEM_TODAY, WEEK_FROM, clock, signed } from '../format';
import { Pagination } from '../components/ui';

interface Row {
  id: number;
  occurredAt: string;
  docType: 'purchase' | 'sales';
  docNo: string;
  productName: string;
  productCode: string;
  delta: number;
  qtyBefore: number;
  qtyAfter: number;
  operatorName: string;
}
interface List { items: Row[]; total: number; page: number; pageSize: number; demoSlice: boolean; }

export function LedgerPage() {
  const [draft, setDraft] = useState({ q: '', type: 'all', from: WEEK_FROM, to: SYSTEM_TODAY });
  const [query, setQuery] = useState(draft);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<List | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const sp = new URLSearchParams({ page: String(page), pageSize: '20', from: query.from, to: query.to });
    if (query.q) sp.set('q', query.q);
    if (query.type !== 'all') sp.set('type', query.type);
    api<List>(`/api/ledger?${sp}`).then(setData).catch((e) => setError(e.message));
  }, [query, page]);

  const pages = data ? Math.ceil(data.total / data.pageSize) : 1;
  const footer = `共 ${data?.total ?? 0} 条${data?.demoSlice ? '（演示片段）' : ''}`;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>库存流水</h1>
          <div className="desc">入 / 出流水，与单据过账记录一致</div>
        </div>
        <div className="page-actions">
          <Link className="btn" to="/inventory">返回结存</Link>
        </div>
      </div>
      <div className="toolbar">
        <div className="search-wrap">
          <span className="search-ico">⌕</span>
          <input className="input" placeholder="商品名称 / 编码 / 单号" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); setQuery(draft); } }} />
        </div>
        <select className="select" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
          <option value="all">全部类型</option>
          <option value="purchase">采购入库</option>
          <option value="sales">销售出库</option>
        </select>
        <input className="input mono" style={{ minWidth: 120 }} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        <span style={{ color: 'var(--text-3)' }}>至</span>
        <input className="input mono" style={{ minWidth: 120 }} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        <button className="btn" type="button" onClick={() => { setPage(1); setQuery(draft); }}>查询</button>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="card table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>时间</th><th>类型</th><th>关联单号</th><th>商品</th><th>编码</th>
              <th className="ta-r">变动数量</th><th className="ta-r">变动前</th><th className="ta-r">变动后</th><th>操作人</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((row) => (
              <tr key={row.id}>
                <td className="mono">{clock(row.occurredAt)}</td>
                <td><span className={row.docType === 'purchase' ? 'tag tag-ok' : 'tag tag-info'}>{row.docType === 'purchase' ? '采购入库' : '销售出库'}</span></td>
                <td className="mono">{row.docNo}</td>
                <td>{row.productName}</td>
                <td className="mono">{row.productCode}</td>
                <td className="ta-r mono" style={{ color: row.delta > 0 ? 'var(--success)' : 'var(--danger)' }}>{signed(row.delta)}</td>
                <td className="ta-r mono">{row.qtyBefore}</td>
                <td className="ta-r mono">{row.qtyAfter}</td>
                <td>{row.operatorName}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pagination totalText={footer} page={page} pages={pages} onPage={setPage} />
      </div>
    </>
  );
}
