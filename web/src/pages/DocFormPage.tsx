import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { useAuth } from '../auth';
import { SYSTEM_TODAY, money } from '../format';
import { Star } from '../components/ui';
import type { DocKind } from './DocListPage';

interface Product {
  id: number;
  code: string;
  name: string;
  spec: string;
  unit: string;
  purchasePrice: number;
  salePrice: number;
  qtyOnHand: number;
}
interface Shortage {
  productId: number;
  name: string;
  code: string;
  unit: string;
  onHand: number;
  requested: number;
  shortfall: number;
}
interface Line { key: string; productId: string; qty: string; price: string; }

const META = {
  purchase: { title: '开采购入库单', desc: '填写供应商与明细，保存并过账后库存增加', partner: '供应商', date: '入库日期', path: '/purchases' },
  sales: { title: '开销售出库单', desc: '填写客户与明细；过账前校验可用结存', partner: '客户', date: '出库日期', path: '/sales' },
} as const;

function blank(): Line {
  return { key: Math.random().toString(36).slice(2), productId: '', qty: '', price: '' };
}

export function DocFormPage({ kind }: { kind: DocKind }) {
  const meta = META[kind];
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [partner, setPartner] = useState('');
  const [docDate, setDocDate] = useState(SYSTEM_TODAY);
  const [note, setNote] = useState('');
  const [handler, setHandler] = useState(user?.name ?? '');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [issues, setIssues] = useState<string[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setHandler(user?.name ?? ''); }, [user?.name]);

  useEffect(() => {
    api<{ items: Product[] }>('/api/products?status=active&pageSize=200').then((res) => {
      const sorted = [...res.items].sort((a, b) => a.code.localeCompare(b.code, 'en'));
      setProducts(sorted);
    });
  }, []);

  useEffect(() => {
    if (!id) return;
    api<{
      status: string; partner: string; docDate: string; note: string; handlerName: string;
      lines: { productId: number; qty: number; unitPrice: number }[];
    }>(`/api/documents/${id}`).then((doc) => {
      if (doc.status === 'posted') {
        navigate(`${meta.path}/${id}`, { replace: true });
        return;
      }
      setPartner(doc.partner);
      setDocDate(doc.docDate);
      setNote(doc.note);
      setHandler(doc.handlerName);
      setLines(doc.lines.map((ln) => ({
        key: Math.random().toString(36).slice(2),
        productId: String(ln.productId),
        qty: String(ln.qty),
        price: Number(ln.unitPrice).toFixed(2),
      })));
    }).catch((e) => setIssues([e.message]));
  }, [id, meta.path, navigate]);

  function productOf(line: Line) {
    return products.find((p) => String(p.id) === line.productId);
  }

  function update(key: string, patch: Partial<Line>, picked?: Product) {
    setLines((rows) => rows.map((row) => {
      if (row.key !== key) return row;
      const next = { ...row, ...patch };
      if (picked) next.price = (kind === 'purchase' ? picked.purchasePrice : picked.salePrice).toFixed(2);
      return next;
    }));
  }

  const totals = useMemo(() => {
    let count = 0;
    let qty = 0;
    let amount = 0;
    const units = new Set<string>();
    for (const line of lines) {
      const p = productOf(line);
      if (!p) continue;
      count += 1;
      const q = Number(line.qty);
      const price = Number(line.price);
      if (Number.isFinite(q)) qty += q;
      if (Number.isFinite(q) && Number.isFinite(price)) amount += roundSafe(q * price);
      units.add(p.unit);
    }
    const unit = units.size === 0 ? '箱' : units.size === 1 ? [...units][0] : '件';
    return { count, qty, amount: roundSafe(amount), unit };
  }, [lines, products]);

  const shortages = attempted && kind === 'sales' ? collectShort(lines, products) : [];

  async function save(post: boolean) {
    const problems: string[] = [];
    if (!partner.trim()) problems.push(kind === 'purchase' ? '请填写供应商' : '请填写客户');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(docDate)) problems.push(kind === 'purchase' ? '请填写入库日期' : '请填写出库日期');
    const filled = lines.filter((ln) => ln.productId);
    if (!filled.length) problems.push('请至少添加一条商品明细');
    for (const ln of filled) {
      if (!/^[1-9]\d*$/.test(ln.qty.trim())) problems.push('数量须为正整数');
      if (ln.price.trim() === '' || !Number.isFinite(Number(ln.price)) || Number(ln.price) < 0) problems.push('单价不能为负数');
    }
    if (problems.length) {
      setIssues([...new Set(problems)]);
      return;
    }
    setIssues([]);
    setBusy(true);
    const payload = {
      type: kind,
      partner: partner.trim(),
      docDate,
      note: note.trim(),
      post,
      lines: filled.map((ln) => ({ productId: Number(ln.productId), qty: Number(ln.qty), unitPrice: Number(ln.price) })),
    };
    try {
      const saved = await api<{ id: number }>(id ? `/api/documents/${id}` : '/api/documents', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      navigate(`${meta.path}/${saved.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const rows = (err.body.lines ?? []) as Shortage[];
        setProducts((ps) => ps.map((p) => {
          const hit = rows.find((s) => s.productId === p.id);
          return hit ? { ...p, qtyOnHand: hit.onHand } : p;
        }));
        setAttempted(true);
      } else if (err instanceof ApiError) {
        const msg = err.message.replace(/^请修正以下问题后再保存：/, '').replace(/。$/, '');
        setIssues(msg.split('；').filter(Boolean));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{meta.title}</h1>
          <div className="desc">{meta.desc}</div>
        </div>
      </div>
      {issues.length > 0 && (
        <div className="alert alert-danger"><strong>请修正以下问题后再保存</strong>：{issues.join('；')}。</div>
      )}
      {shortages.length > 0 && (
        <div className="alert alert-danger">
          <div>
            <strong>库存不足，无法过账</strong>
            <div style={{ marginTop: 6, lineHeight: 1.6 }}>
              {shortages.map((s) => (
                <div key={s.productId}>
                  · <strong>{s.name}</strong>（{s.code}）：当前结存 <span className="mono">{s.onHand}</span> {s.unit}，拟出库 <span className="mono">{s.requested}</span> {s.unit}，缺口 <span className="mono">{s.shortfall}</span> {s.unit}。
                </div>
              ))}
              <div>· 请调低数量，或先完成采购入库后再出库。</div>
            </div>
          </div>
        </div>
      )}
      <div className="card form-card">
        <div className="form-grid cols-3">
          <div className="field">
            <label>{meta.partner}<Star /></label>
            <input className="input" value={partner} onChange={(e) => setPartner(e.target.value)} />
          </div>
          <div className="field">
            <label>{meta.date}<Star /></label>
            <input className="input mono" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
          </div>
          <div className="field">
            <label>经办人</label>
            <input className="input" value={handler} readOnly style={{ background: '#FAFBFC' }} />
          </div>
          <div className="field" style={{ gridColumn: 'span 3' }}>
            <label>备注</label>
            <input className="input" style={{ minWidth: '100%' }} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <div className="form-section">
          <h3>商品明细</h3>
          <table className="data">
            <thead>
              <tr>
                <th style={{ width: kind === 'sales' ? '26%' : '28%' }}>商品</th>
                <th>规格</th><th>单位</th>
                {kind === 'sales' && <th className="ta-r">可用结存</th>}
                <th className="ta-r">数量</th>
                <th className="ta-r">单价</th>
                <th className="ta-r">金额</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const p = productOf(line);
                const short = shortages.find((s) => String(s.productId) === line.productId);
                const amount = p && Number(line.qty) && Number(line.price) ? roundSafe(Number(line.qty) * Number(line.price)) : 0;
                return (
                  <tr key={line.key} className={short ? 'row-danger' : undefined}>
                    <td>
                      <select
                        className={`select line-select${short ? ' error' : ''}`}
                        value={line.productId}
                        onChange={(e) => {
                          const picked = products.find((item) => String(item.id) === e.target.value);
                          update(line.key, { productId: e.target.value }, picked);
                        }}
                      >
                        <option value="">请选择商品</option>
                        {products.map((item) => (
                          <option key={item.id} value={item.id}>{item.name} · {item.code}</option>
                        ))}
                      </select>
                    </td>
                    <td>{p?.spec ?? ''}</td>
                    <td>{p?.unit ?? ''}</td>
                    {kind === 'sales' && (
                      <td className="ta-r mono" style={short ? { color: 'var(--danger)', fontWeight: 600 } : undefined}>{p ? p.qtyOnHand : ''}</td>
                    )}
                    <td className="ta-r">
                      <input className={`input input-sm mono line-input${short ? ' error' : ''}`} value={line.qty} onChange={(e) => update(line.key, { qty: e.target.value })} />
                    </td>
                    <td className="ta-r">
                      <input className="input input-sm mono line-input" style={{ width: 90 }} value={line.price} onChange={(e) => update(line.key, { price: e.target.value })} />
                    </td>
                    <td className="ta-r mono">{p ? money(amount) : ''}</td>
                    <td><button type="button" className="btn-link" style={{ color: 'var(--danger)' }} onClick={() => setLines((rows) => rows.length === 1 ? [blank()] : rows.filter((r) => r.key !== line.key))}>删除</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shortages.map((s) => (
            <div key={s.productId} style={{ marginTop: 8, fontSize: 12, color: 'var(--danger)' }}>
              {s.name}：拟出库 {s.requested} &gt; 结存 {s.onHand}，无法过账
            </div>
          ))}
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-sm" type="button" onClick={() => setLines((rows) => [...rows, blank()])}>+ 添加行</button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 32, marginTop: 16, padding: '12px 0', borderTop: '1px solid var(--line)' }}>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>品项 / 数量</div>
              <div className="mono" style={{ fontWeight: 600 }}>{totals.count} 项 · {totals.qty} {totals.unit}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>合计金额</div>
              <div className="mono" style={{ fontSize: 20, fontWeight: 600, color: 'var(--primary)' }}>{money(totals.amount)}</div>
            </div>
          </div>
        </div>
        <div className="form-foot">
          <button className="btn" type="button" disabled={busy} onClick={() => save(false)}>存草稿</button>
          <button className="btn btn-primary" type="button" disabled={busy || shortages.length > 0} onClick={() => save(true)}>保存并过账</button>
        </div>
      </div>
    </>
  );
}

function collectShort(lines: Line[], products: Product[]): Shortage[] {
  const grouped = new Map<number, { product: Product; requested: number }>();
  for (const line of lines) {
    if (!line.productId || !/^[1-9]\d*$/.test(line.qty.trim())) continue;
    const product = products.find((p) => String(p.id) === line.productId);
    if (!product) continue;
    const prev = grouped.get(product.id);
    const qty = Number(line.qty);
    if (prev) prev.requested += qty;
    else grouped.set(product.id, { product, requested: qty });
  }
  const out: Shortage[] = [];
  for (const { product, requested } of grouped.values()) {
    if (requested > product.qtyOnHand) {
      out.push({
        productId: product.id,
        name: product.name,
        code: product.code,
        unit: product.unit,
        onHand: product.qtyOnHand,
        requested,
        shortfall: requested - product.qtyOnHand,
      });
    }
  }
  return out;
}

function roundSafe(n: number): number {
  return Math.round(n * 100) / 100;
}
