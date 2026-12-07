import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { minute, money, price } from '../format';
import type { DocKind } from './DocListPage';

interface Line {
  id: number;
  productName: string;
  productCode: string;
  spec: string;
  unit: string;
  qty: number;
  unitPrice: number;
  amount: number;
  qtyBefore: number | null;
  qtyAfter: number | null;
  safetyStock: number | null;
}
interface Doc {
  id: number;
  docNo: string;
  docType: DocKind;
  partner: string;
  docDate: string;
  handlerName: string;
  note: string;
  status: string;
  statusLabel: string;
  postedAt: string | null;
  totalQty: number;
  totalAmount: number;
  lines: Line[];
}
interface Shortage { productId: number; name: string; code: string; unit: string; onHand: number; requested: number; shortfall: number; }

const META = {
  purchase: { title: '入库单详情', list: '/purchases', no: '入库单号', date: '入库日期', partner: '供应商' },
  sales: { title: '出库单详情', list: '/sales', no: '出库单号', date: '出库日期', partner: '客户' },
} as const;

export function DocDetailPage({ kind }: { kind: DocKind }) {
  const meta = META[kind];
  const { id } = useParams();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState('');
  const [shortages, setShortages] = useState<Shortage[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    api<Doc>(`/api/documents/${id}`).then((row) => {
      if (row.docType !== kind) navigate(row.docType === 'purchase' ? `/purchases/${row.id}` : `/sales/${row.id}`, { replace: true });
      else setDoc(row);
    }).catch((e) => setError(e.message));
  }, [id, kind, navigate, tick]);

  async function post() {
    setError('');
    setShortages([]);
    try {
      await api(`/api/documents/${id}/post`, { method: 'POST' });
      setTick((n) => n + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setShortages((err.body.lines ?? []) as Shortage[]);
      else setError(err instanceof Error ? err.message : '过账失败');
    }
  }

  if (error && !doc) return <div className="alert alert-danger">{error}</div>;
  if (!doc) return <div className="loading">正在加载…</div>;
  const posted = doc.status === 'posted';
  const unit = doc.lines.every((ln) => ln.unit === doc.lines[0]?.unit) ? (doc.lines[0]?.unit ?? '箱') : '件';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{meta.title}</h1>
          <div className="desc">单号 {doc.docNo}</div>
        </div>
        <div className="page-actions">
          {!posted && <Link className="btn" to={`${meta.list}/${doc.id}/edit`}>编辑</Link>}
          {!posted && <button className="btn btn-primary" type="button" onClick={post}>保存并过账</button>}
          <Link className="btn" to={meta.list}>返回列表</Link>
        </div>
      </div>
      {posted && kind === 'purchase' && (
        <div className="alert alert-success">
          <strong>本单已过账，库存已增加。</strong>
          {' '}过账时间 {minute(doc.postedAt)} · 经办人 {doc.handlerName}。下方明细展示「过账前结存 → 过账后结存」。
        </div>
      )}
      {posted && kind === 'sales' && (
        <div className="alert alert-success">
          <strong>本单已过账，库存已扣减。</strong>
          {' '}过账时间 {minute(doc.postedAt)} · 经办人 {doc.handlerName}。
        </div>
      )}
      {!posted && <div className="alert alert-info"><strong>本单为草稿，尚未过账，库存未变化。</strong></div>}
      {shortages.length > 0 && (
        <div className="alert alert-danger">
          <div>
            <strong>库存不足，无法过账</strong>
            <div style={{ marginTop: 6, lineHeight: 1.6 }}>
              {shortages.map((s) => (
                <div key={s.productId}>· <strong>{s.name}</strong>（{s.code}）：当前结存 <span className="mono">{s.onHand}</span> {s.unit}，拟出库 <span className="mono">{s.requested}</span> {s.unit}，缺口 <span className="mono">{s.shortfall}</span> {s.unit}。</div>
              ))}
              <div>· 请调低数量，或先完成采购入库后再出库。</div>
            </div>
          </div>
        </div>
      )}
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="card card-pad" style={{ marginBottom: 12 }}>
        <div className="meta-grid">
          <Meta k={meta.no} v={doc.docNo} mono />
          <Meta k={meta.date} v={doc.docDate} />
          <Meta k={meta.partner} v={doc.partner} />
          <div className="meta-item"><div className="k">状态</div><div className="v"><span className={posted ? 'tag tag-ok' : 'tag tag-muted'}>{doc.statusLabel}</span></div></div>
          <Meta k="经办人" v={doc.handlerName} />
          <Meta k="过账时间" v={posted ? minute(doc.postedAt) : '—'} mono />
          <Meta k="合计数量" v={`${doc.totalQty} ${unit}`} mono />
          <Meta k="合计金额" v={money(doc.totalAmount)} mono />
        </div>
        {doc.note && <div style={{ fontSize: 12, color: 'var(--text-3)' }}>备注：{doc.note}</div>}
      </div>
      <div className="card table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>商品</th><th>编码</th><th>规格</th><th>单位</th>
              <th className="ta-r">数量</th><th className="ta-r">单价</th><th className="ta-r">金额</th>
              <th>库存变动</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((ln) => (
              <tr key={ln.id}>
                <td>{ln.productName}</td>
                <td className="mono">{ln.productCode}</td>
                <td>{ln.spec}</td>
                <td>{ln.unit}</td>
                <td className="ta-r mono">{ln.qty}</td>
                <td className="ta-r mono">{price(ln.unitPrice)}</td>
                <td className="ta-r mono">{money(ln.amount)}</td>
                <td>
                  {ln.qtyBefore == null || ln.qtyAfter == null ? <span style={{ color: 'var(--text-3)' }}>—</span> : (
                    <>
                      <span className="stock-delta">
                        <span className="before">{ln.qtyBefore}</span>
                        <span className="arrow">→</span>
                        <span className="after" style={afterStyle(kind, ln.qtyAfter, ln.safetyStock)}>{ln.qtyAfter}</span>
                      </span>
                      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>过账前 → 过账后</div>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Meta({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return <div className="meta-item"><div className="k">{k}</div><div className={`v${mono ? ' mono' : ''}`}>{v}</div></div>;
}

function afterStyle(kind: DocKind, after: number, safety: number | null): React.CSSProperties | undefined {
  if (kind === 'purchase') return undefined;
  if (safety == null) return { color: 'var(--text)' };
  if (after < safety && (safety - after) * 2 >= safety) return { color: 'var(--danger)' };
  return { color: 'var(--text)' };
}
