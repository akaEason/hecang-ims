import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { md, money, qtyColor } from '../format';

interface Product {
  id: number;
  code: string;
  name: string;
  qtyOnHand: number;
  safetyStock: number;
  level: 'severe' | 'low' | 'ok';
}
interface Doc {
  id: number;
  docNo: string;
  docType: 'purchase' | 'sales';
  docDate: string;
  totalAmount: number;
  statusLabel: string;
}
interface Dash {
  todayLabel: string;
  alertCount: number;
  inbound: { docs: number; qty: number; unit: string };
  outbound: { docs: number; qty: number; unit: string };
  activeProducts: number;
  totalProducts: number;
  lowStock: Product[];
  recent: Doc[];
}

export function DashboardPage() {
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Dash>('/api/dashboard').then(setData).catch((e) => setError(e.message));
  }, []);
  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!data) return <div className="loading">正在加载…</div>;
  const hint = data.activeProducts === data.totalProducts && data.totalProducts > 0 ? '全部启用' : `启用 ${data.activeProducts} 个`;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>工作台</h1>
          <div className="desc">今日 {data.todayLabel} · 青禾商行</div>
        </div>
      </div>
      <div className="stat-row">
        <div className="stat-card warn">
          <div className="label">库存预警</div>
          <div className="value num">{data.alertCount}</div>
          <div className="hint">低于安全库存的商品数</div>
        </div>
        <div className="stat-card primary">
          <div className="label">今日入库</div>
          <div className="value num">{data.inbound.qty}</div>
          <div className="hint">{data.inbound.docs} 张入库单 · 共 {data.inbound.qty} {data.inbound.unit}</div>
        </div>
        <div className="stat-card primary">
          <div className="label">今日出库</div>
          <div className="value num">{data.outbound.qty}</div>
          <div className="hint">{data.outbound.docs} 张出库单 · 共 {data.outbound.qty} {data.outbound.unit}</div>
        </div>
        <div className="stat-card">
          <div className="label">在售商品</div>
          <div className="value num">{data.activeProducts}</div>
          <div className="hint">{hint}</div>
        </div>
      </div>
      <div className="three-col">
        <div className="card">
          <div className="card-pad">
            <div className="card-title">
              <span>低库存商品</span>
              <Link className="btn-link" style={{ fontSize: 12 }} to="/inventory">查看库存</Link>
            </div>
            <table className="data">
              <thead><tr><th>商品</th><th className="ta-r">结存</th><th className="ta-r">安全库存</th><th>状态</th></tr></thead>
              <tbody>
                {data.lowStock.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}<br /><span style={{ color: 'var(--text-3)', fontSize: 12 }}>{p.code}</span></td>
                    <td className="ta-r mono" style={{ color: qtyColor(p.level), fontWeight: 600 }}>{p.qtyOnHand}</td>
                    <td className="ta-r mono">{p.safetyStock}</td>
                    <td><span className="tag tag-warn">低库存</span></td>
                  </tr>
                ))}
                {!data.lowStock.length && <tr><td colSpan={4} style={{ color: 'var(--text-3)' }}>当前没有低于安全库存的商品</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <div className="card-pad">
            <div className="card-title"><span>近期单据</span></div>
            <table className="data">
              <thead><tr><th>单号</th><th>类型</th><th>日期</th><th className="ta-r">金额</th><th>状态</th></tr></thead>
              <tbody>
                {data.recent.map((doc) => (
                  <tr key={doc.id}>
                    <td className="mono">{doc.docNo}</td>
                    <td>{doc.docType === 'purchase' ? '采购入库' : '销售出库'}</td>
                    <td>{md(doc.docDate)}</td>
                    <td className="ta-r mono">{money(doc.totalAmount)}</td>
                    <td><span className="tag tag-ok">{doc.statusLabel}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
