import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, api, download } from '../api';
import { useAuth } from '../auth';
import { qtyColor, price } from '../format';
import { Empty, Pagination, ToastHost } from '../components/ui';

interface Product {
  id: number;
  code: string;
  name: string;
  spec: string;
  unit: string;
  category: string;
  purchasePrice: number;
  salePrice: number;
  safetyStock: number;
  qtyOnHand: number;
  statusLabel: string;
  level: string;
}
interface List { items: Product[]; total: number; page: number; pageSize: number; }
interface ImportResult {
  created: number;
  skipped: { row: number; code: string; reason: string }[];
  errors: { row: number; code: string; reason: string }[];
}

const CATS = ['纸品', '清洁', '零食', '日杂'];

export function ProductsPage() {
  const { user } = useAuth();
  const admin = user?.role === 'admin';
  const [params] = useSearchParams();
  const forceEmpty = params.get('empty') === '1';
  const [draft, setDraft] = useState({ q: '', category: 'all', status: 'active' });
  const [query, setQuery] = useState(draft);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<List | null>(null);
  const [error, setError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [notice, setNotice] = useState('');

  function load(q = query, p = page) {
    const sp = new URLSearchParams();
    if (q.q) sp.set('q', q.q);
    if (q.category !== 'all') sp.set('category', q.category);
    if (q.status !== 'all') sp.set('status', q.status);
    sp.set('page', String(p));
    sp.set('pageSize', '20');
    api<List>(`/api/products?${sp}`).then(setData).catch((e) => setError(e.message));
  }

  useEffect(() => { load(); }, [query, page]);

  const categories = useMemo(() => {
    const extra = (data?.items ?? []).map((p) => p.category).filter((c) => c && !CATS.includes(c));
    return [...CATS, ...extra];
  }, [data]);

  function apply() {
    setPage(1);
    setQuery(draft);
  }
  function reset() {
    const next = { q: '', category: 'all', status: 'active' };
    setDraft(next);
    setPage(1);
    setQuery(next);
  }
  async function onExport() {
    const sp = new URLSearchParams();
    if (query.q) sp.set('q', query.q);
    if (query.category !== 'all') sp.set('category', query.category);
    if (query.status !== 'all') sp.set('status', query.status);
    await download(`/api/products/export?${sp}`);
  }

  const showEmpty = forceEmpty || (data && data.total === 0);
  const pages = data ? Math.ceil(data.total / data.pageSize) : 1;

  return (
    <>
      <ToastHost />
      <div className="page-head">
        <div>
          <h1>商品</h1>
          <div className="desc">维护商品档案，支持导入与导出</div>
        </div>
        <div className="page-actions">
          <button className="btn" type="button" onClick={onExport}>导出</button>
          {admin && <button className="btn" type="button" onClick={() => setImportOpen(true)}>导入</button>}
          {admin && <Link className="btn btn-primary" to="/products/new">+ 新建商品</Link>}
        </div>
      </div>
      <div className="toolbar">
        <div className="search-wrap">
          <span className="search-ico">⌕</span>
          <input className="input" placeholder="搜索名称 / 编码" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') apply(); }} />
        </div>
        <select className="select" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
          <option value="all">全部分类</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="select" value={forceEmpty ? 'all' : draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
          <option value="all">全部状态</option>
          <option value="active">启用</option>
          <option value="disabled">停用</option>
        </select>
        <button className="btn" type="button" onClick={apply}>查询</button>
        <button className="btn btn-ghost" type="button" onClick={reset}>重置</button>
      </div>
      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-danger">{error}</div>}
      {showEmpty ? (
        <div className="card">
          <Empty
            title="暂无商品"
            text={forceEmpty || (!query.q && query.category === 'all' && query.status === 'all') ? '还没有商品档案。可以新建，或通过导入批量添加。' : '没有符合条件的商品。可以调整筛选，或新建商品。'}
            action={admin ? <Link className="btn btn-primary" to="/products/new">+ 新建商品</Link> : undefined}
          />
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>编码</th><th>名称</th><th>规格</th><th>单位</th><th>分类</th>
                <th className="ta-r">采购价</th><th className="ta-r">销售价</th><th className="ta-r">安全库存</th>
                <th className="ta-r">结存</th><th>状态</th>{admin && <th>操作</th>}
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
                  <td className="ta-r mono">{price(p.purchasePrice)}</td>
                  <td className="ta-r mono">{price(p.salePrice)}</td>
                  <td className="ta-r mono">{p.safetyStock}</td>
                  <td className="ta-r mono" style={{ color: qtyColor(p.level), fontWeight: p.level === 'ok' ? undefined : 600 }}>{p.qtyOnHand}</td>
                  <td><span className={p.statusLabel === '启用' ? 'tag tag-ok' : 'tag tag-muted'}>{p.statusLabel}</span></td>
                  {admin && <td className="actions"><Link className="btn-link" to={`/products/${p.id}/edit`}>编辑</Link></td>}
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination totalText={`共 ${data?.total ?? 0} 条`} page={page} pages={pages} onPage={setPage} />
        </div>
      )}
      {importOpen && admin && (
        <ImportDialog
          onClose={() => setImportOpen(false)}
          onDone={(text) => { setNotice(text); setImportOpen(false); load(); }}
        />
      )}
    </>
  );
}

function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (text: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function start() {
    if (!file) { setError('请选择 .xlsx 文件'); return; }
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await api<ImportResult>('/api/products/import', { method: 'POST', body });
      const parts = [`导入完成：新增 ${res.created} 条。`];
      if (res.skipped.length) parts.push(`跳过 ${res.skipped.length} 条（编码已存在，未覆盖）：${res.skipped.map((s) => s.code).join('、')}。`);
      if (res.errors.length) parts.push(`未导入 ${res.errors.length} 行：${res.errors.map((s) => `第 ${s.row} 行 ${s.reason}`).join('；')}。`);
      onDone(parts.join(''));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '导入失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-mask" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-labelledby="import-title">
        <div className="modal-head">
          <h2 id="import-title">导入商品</h2>
          <button type="button" className="btn-link" style={{ color: 'var(--text-3)', fontSize: 18 }} onClick={onClose} aria-label="关闭">×</button>
        </div>
        <div className="modal-body">
          <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 14, lineHeight: 1.6 }}>
            下载模板，按列填写后上传 Excel（.xlsx）。单次建议不超过 500 行。导入不会覆盖已有编码，冲突行将跳过并在结果中提示。
          </p>
          {error && <div className="alert alert-danger">{error}</div>}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <button className="btn" type="button" onClick={() => download('/api/products/import-template')}>下载导入模板</button>
          </div>
          <label
            className={`dropzone${over ? ' over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const f = e.dataTransfer.files[0];
              if (f) setFile(f);
            }}
          >
            <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 500, marginBottom: 6 }}>点击或拖拽文件到此处</div>
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>支持 .xlsx{file ? ` · 已选择：${file.name}` : ''}</div>
            <input type="file" accept=".xlsx" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <div style={{ marginTop: 14, fontSize: 12, color: 'var(--text-2)', lineHeight: 1.6 }}>
            模板字段：名称、编码、规格、单位、分类、采购价、销售价、安全库存、状态
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn" type="button" onClick={onClose}>取消</button>
          <button className="btn btn-primary" type="button" disabled={busy} onClick={start}>{busy ? '导入中…' : '开始导入'}</button>
        </div>
      </div>
    </div>
  );
}
