import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { SYSTEM_TODAY, WEEK_FROM, money } from '../format';
import { Pagination } from '../components/ui';

export type DocKind = 'purchase' | 'sales';

const META = {
  purchase: {
    title: '采购入库',
    desc: '开单并过账后，对应商品结存增加',
    action: '+ 开入库单',
    path: '/purchases',
    placeholder: '搜索单号 / 供应商',
    no: '入库单号',
    date: '入库日期',
    partner: '供应商',
  },
  sales: {
    title: '销售出库',
    desc: '开单并过账后扣减库存；库存不足时拦截',
    action: '+ 开出库单',
    path: '/sales',
    placeholder: '搜索单号 / 客户',
    no: '出库单号',
    date: '出库日期',
    partner: '客户',
  },
} as const;

interface Doc {
  id: number;
  docNo: string;
  docDate: string;
  partner: string;
  itemCount: number;
  totalQty: number;
  totalAmount: number;
  handlerName: string;
  status: string;
  statusLabel: string;
}
interface List { items: Doc[]; total: number; page: number; pageSize: number; }

export function DocListPage({ kind }: { kind: DocKind }) {
  const meta = META[kind];
  const [draft, setDraft] = useState({ q: '', from: WEEK_FROM, to: SYSTEM_TODAY, status: 'posted' });
  const [query, setQuery] = useState(draft);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<List | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const sp = new URLSearchParams({ type: kind, page: String(page), pageSize: '20' });
    if (query.q) sp.set('q', query.q);
    if (query.from) sp.set('from', query.from);
    if (query.to) sp.set('to', query.to);
    if (query.status !== 'all') sp.set('status', query.status);
    api<List>(`/api/documents?${sp}`).then(setData).catch((e) => setError(e.message));
  }, [kind, query, page]);

  const pages = data ? Math.ceil(data.total / data.pageSize) : 1;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{meta.title}</h1>
          <div className="desc">{meta.desc}</div>
        </div>
        <div className="page-actions">
          <Link className="btn btn-primary" to={`${meta.path}/new`}>{meta.action}</Link>
        </div>
      </div>
      <div className="toolbar">
        <div className="search-wrap">
          <span className="search-ico">⌕</span>
          <input className="input" placeholder={meta.placeholder} value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); setQuery(draft); } }} />
        </div>
        <input className="input mono" style={{ minWidth: 120 }} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        <span style={{ color: 'var(--text-3)' }}>至</span>
        <input className="input mono" style={{ minWidth: 120 }} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        <select className="select" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
          <option value="all">全部状态</option>
          <option value="draft">草稿</option>
          <option value="posted">已过账</option>
        </select>
        <button className="btn" type="button" onClick={() => { setPage(1); setQuery(draft); }}>查询</button>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="card table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>{meta.no}</th><th>{meta.date}</th><th>{meta.partner}</th>
              <th className="ta-r">品项数</th><th className="ta-r">总数量</th><th className="ta-r">合计金额</th>
              <th>经办人</th><th>状态</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((doc) => (
              <tr key={doc.id}>
                <td className="mono">{doc.docNo}</td>
                <td>{doc.docDate}</td>
                <td>{doc.partner}</td>
                <td className="ta-r mono">{doc.itemCount}</td>
                <td className="ta-r mono">{doc.totalQty}</td>
                <td className="ta-r mono">{money(doc.totalAmount)}</td>
                <td>{doc.handlerName}</td>
                <td><span className={doc.status === 'posted' ? 'tag tag-ok' : 'tag tag-muted'}>{doc.statusLabel}</span></td>
                <td className="actions">
                  <Link className="btn-link" to={`${meta.path}/${doc.id}`}>详情</Link>
                  {doc.status === 'draft' && <Link className="btn-link" to={`${meta.path}/${doc.id}/edit`}>编辑</Link>}
                </td>
              </tr>
            ))}
            {data && !data.items.length && (
              <tr><td colSpan={9} style={{ color: 'var(--text-3)', textAlign: 'center', padding: 28 }}>没有符合条件的单据</td></tr>
            )}
          </tbody>
        </table>
        <Pagination totalText={`共 ${data?.total ?? 0} 条`} page={page} pages={pages} onPage={setPage} />
      </div>
    </>
  );
}
