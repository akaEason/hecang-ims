import { FormEvent, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { pushToast } from '../toast';
import { Star } from '../components/ui';

const CATS = ['纸品', '清洁', '零食', '日杂'];
const UNITS = ['箱', '件', '袋'];

interface Form {
  name: string;
  code: string;
  spec: string;
  unit: string;
  category: string;
  status: string;
  purchasePrice: string;
  salePrice: string;
  safetyStock: string;
}

const EMPTY: Form = {
  name: '', code: '', spec: '', unit: '箱', category: '纸品', status: 'active',
  purchasePrice: '', salePrice: '', safetyStock: '',
};

function validate(form: Form) {
  const issues: string[] = [];
  const fields: Record<string, string> = {};
  if (!form.name.trim()) { issues.push('商品名称不能为空'); fields.name = '请填写商品名称'; }
  if (!form.code.trim()) { issues.push('商品编码不能为空'); fields.code = '请填写商品编码'; }
  if (!form.unit) { issues.push('请选择单位'); fields.unit = '请选择单位'; }
  const purchaseOk = form.purchasePrice.trim() !== '' && Number.isFinite(Number(form.purchasePrice));
  const saleOk = form.salePrice.trim() !== '' && Number.isFinite(Number(form.salePrice));
  const purchase = Number(form.purchasePrice);
  const sale = Number(form.salePrice);
  if (!purchaseOk) { issues.push('采购价不能为空'); fields.purchasePrice = '请填写采购价'; }
  else if (purchase < 0) { issues.push('采购价不能为负数'); fields.purchasePrice = '采购价不能为负数'; }
  if (!saleOk) { issues.push('销售价不能为空'); fields.salePrice = '请填写销售价'; }
  else if (sale < 0) { issues.push('销售价不能为负数'); fields.salePrice = '销售价不能为负数'; }
  if (purchaseOk && saleOk && purchase >= 0 && sale >= 0 && sale <= purchase) {
    issues.push('销售价须大于采购价');
    fields.salePrice = `销售价须大于采购价（当前采购价 ${purchase.toFixed(2)}）`;
  }
  if (!/^(0|[1-9]\d*)$/.test(form.safetyStock.trim())) {
    issues.push('安全库存须为非负整数');
    fields.safetyStock = '安全库存须为 ≥ 0 的整数';
  }
  return { issues, fields };
}

export function ProductFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const editing = Boolean(id);
  const [form, setForm] = useState<Form>(EMPTY);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [issues, setIssues] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    api<Form & { purchasePrice: number; salePrice: number; safetyStock: number; status: string }>(`/api/products/${id}`).then((p) => {
      setForm({
        name: p.name, code: p.code, spec: p.spec, unit: p.unit, category: p.category || '纸品',
        status: p.status, purchasePrice: Number(p.purchasePrice).toFixed(2),
        salePrice: Number(p.salePrice).toFixed(2), safetyStock: String(p.safetyStock),
      });
    }).catch((e) => setIssues([e.message]));
  }, [id]);

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const checked = validate(form);
    if (checked.issues.length) {
      setIssues(checked.issues);
      setFields(checked.fields);
      return;
    }
    setBusy(true);
    const payload = {
      ...form,
      purchasePrice: Number(form.purchasePrice),
      salePrice: Number(form.salePrice),
      safetyStock: Number(form.safetyStock),
    };
    try {
      const saved = await api<{ name: string; code: string }>(id ? `/api/products/${id}` : '/api/products', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      pushToast(id ? `商品「${saved.name}」（${saved.code}）已更新。` : `商品「${saved.name}」（${saved.code}）已写入档案。`);
      navigate('/products');
    } catch (err) {
      if (err instanceof ApiError) {
        const serverFields = (err.body.fields ?? {}) as Record<string, string>;
        setFields(serverFields);
        setIssues([err.message.replace(/^请修正以下问题后再保存：/, '').replace(/。$/, '')]);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{editing ? '编辑商品' : '新建商品'}</h1>
          <div className="desc">{editing ? '修改商品基础信息与价格、安全库存' : '填写商品基础信息与价格、安全库存'}</div>
        </div>
      </div>
      {issues.length > 0 && (
        <div className="alert alert-danger">
          <strong>请修正以下问题后再保存</strong>：{issues.join('；')}。
        </div>
      )}
      <form className="card form-card" style={{ maxWidth: 760 }} onSubmit={onSubmit}>
        <div className="form-grid">
          <Field label="商品名称" required error={fields.name}>
            <input className={`input${fields.name ? ' error' : ''}`} value={form.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="商品编码" required error={fields.code}>
            <input className={`input mono${fields.code ? ' error' : ''}`} value={form.code} onChange={(e) => set('code', e.target.value)} />
          </Field>
          <Field label="规格">
            <input className="input" value={form.spec} onChange={(e) => set('spec', e.target.value)} />
          </Field>
          <Field label="单位" required error={fields.unit}>
            <select className="select" value={form.unit} onChange={(e) => set('unit', e.target.value)}>
              {UNITS.map((u) => <option key={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="分类">
            <select className="select" value={form.category} onChange={(e) => set('category', e.target.value)}>
              {CATS.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="状态">
            <select className="select" value={form.status} onChange={(e) => set('status', e.target.value)}>
              <option value="active">启用</option>
              <option value="disabled">停用</option>
            </select>
          </Field>
          <Field label="采购价（元）" required error={fields.purchasePrice}>
            <input className={`input mono${fields.purchasePrice ? ' error' : ''}`} value={form.purchasePrice} onChange={(e) => set('purchasePrice', e.target.value)} />
          </Field>
          <Field label="销售价（元）" required error={fields.salePrice}>
            <input className={`input mono${fields.salePrice ? ' error' : ''}`} value={form.salePrice} onChange={(e) => set('salePrice', e.target.value)} />
          </Field>
          <Field label="安全库存" required error={fields.safetyStock}>
            <input className={`input mono${fields.safetyStock ? ' error' : ''}`} value={form.safetyStock} onChange={(e) => set('safetyStock', e.target.value)} />
          </Field>
        </div>
        <div className="form-foot">
          <button className="btn" type="button" onClick={() => navigate('/products')}>取消</button>
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? '保存中…' : '保存'}</button>
        </div>
      </form>
    </>
  );
}

function Field({ label, required, error, children }: { label: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label>{label}{required && <Star />}</label>
      {children}
      {error && <div className="field-error">{error}</div>}
    </div>
  );
}
