import { FormEvent, useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { useAuth } from '../auth';
import { Star } from '../components/ui';

interface Account {
  id: number;
  username: string;
  name: string;
  role: 'admin' | 'clerk';
  roleLabel: string;
  phone: string;
  status: 'active' | 'disabled';
  statusLabel: string;
  lastLoginAt: string;
}

const EMPTY = { id: 0, name: '', username: '', role: 'clerk', phone: '', status: 'active' };

export function AccountsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<Account[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<typeof EMPTY | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  function load() {
    api<{ items: Account[] }>('/api/accounts').then((res) => setItems(res.items)).catch((e) => setError(e.message));
  }
  useEffect(() => { load(); }, []);

  async function toggle(row: Account) {
    setError('');
    setNotice('');
    try {
      await api(`/api/accounts/${row.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...row, status: row.status === 'active' ? 'disabled' : 'active' }),
      });
      setNotice(row.status === 'active' ? `已停用「${row.name}」` : `已启用「${row.name}」`);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败');
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setFields({});
    setError('');
    try {
      await api(editing.id ? `/api/accounts/${editing.id}` : '/api/accounts', {
        method: editing.id ? 'PUT' : 'POST',
        body: JSON.stringify(editing),
      });
      setNotice(editing.id ? '账号已更新' : '账号已创建，初始密码 hecang2026');
      setEditing(null);
      load();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields((err.body.fields ?? {}) as Record<string, string>);
      }
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>账号与角色</h1>
          <div className="desc">仅管理员可访问 · 管理账号启停与角色权限</div>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" type="button" onClick={() => { setEditing({ ...EMPTY }); setFields({}); setError(''); }}>+ 新建账号</button>
        </div>
      </div>
      {notice && <div className="alert alert-success">{notice}</div>}
      {error && !editing && <div className="alert alert-danger">{error}</div>}
      <div className="two-col" style={{ marginBottom: 12 }}>
        <div className="card card-pad">
          <div className="card-title">角色权限示意</div>
          <table className="data">
            <thead><tr><th>能力</th><th className="ta-c">管理员</th><th className="ta-c">业务员</th></tr></thead>
            <tbody>
              <Perm name="查看商品 / 库存" admin clerk />
              <Perm name="新建 / 编辑商品" admin />
              <Perm name="开采购入库单" admin clerk />
              <Perm name="开销售出库单" admin clerk />
              <Perm name="查看操作日志" admin clerk />
              <Perm name="删除操作日志" admin />
              <Perm name="账号与角色管理" admin />
            </tbody>
          </table>
        </div>
        <div className="card card-pad">
          <div className="card-title">说明</div>
          <p style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.7 }}>
            · 管理员拥有全部权限，含账号启停与角色调整。<br />
            · 业务员可查看商品与库存、开具入出库单、查看日志；不可新建或编辑商品，不可进入本页，不可删除日志。<br />
            · 停用账号后无法登录；已产生的单据与日志保留。
          </p>
        </div>
      </div>
      <div className="card table-wrap">
        <table className="data">
          <thead>
            <tr><th>姓名</th><th>账号</th><th>角色</th><th>手机</th><th>状态</th><th>最近登录</th><th>操作</th></tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td className="mono">{row.username}</td>
                <td><span className={row.role === 'admin' ? 'tag tag-info' : 'tag tag-muted'}>{row.roleLabel}</span></td>
                <td className="mono">{row.phone}</td>
                <td><span className={row.status === 'active' ? 'tag tag-ok' : 'tag tag-muted'}>{row.statusLabel}</span></td>
                <td className="mono">{row.lastLoginAt || '—'}</td>
                <td className="actions">
                  <button type="button" className="btn-link" onClick={() => { setEditing({ id: row.id, name: row.name, username: row.username, role: row.role, phone: row.phone, status: row.status }); setFields({}); setError(''); }}>编辑</button>
                  <span style={{ color: 'var(--text-3)', margin: '0 4px' }}>|</span>
                  <button type="button" className="btn-link" style={{ color: row.id === user?.id ? 'var(--text-3)' : undefined }} onClick={() => toggle(row)}>
                    {row.status === 'active' ? '停用' : '启用'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <div className="modal-mask" onMouseDown={() => setEditing(null)}>
          <form className="modal" onMouseDown={(e) => e.stopPropagation()} onSubmit={save}>
            <div className="modal-head">
              <h2>{editing.id ? '编辑账号' : '新建账号'}</h2>
              <button type="button" className="btn-link" style={{ color: 'var(--text-3)', fontSize: 18 }} onClick={() => setEditing(null)}>×</button>
            </div>
            <div className="modal-body">
              {error && <div className="alert alert-danger">{error}</div>}
              {!editing.id && <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 12 }}>初始密码为 hecang2026，创建后请告知使用人。</p>}
              <div className="form-grid">
                <label className="field">姓名<Star /><input className={`input${fields.name ? ' error' : ''}`} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />{fields.name && <div className="field-error">{fields.name}</div>}</label>
                <label className="field">账号<Star /><input className={`input mono${fields.username ? ' error' : ''}`} value={editing.username} onChange={(e) => setEditing({ ...editing, username: e.target.value })} />{fields.username && <div className="field-error">{fields.username}</div>}</label>
                <label className="field">角色
                  <select className="select" value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value as 'admin' | 'clerk' })}>
                    <option value="admin">管理员</option>
                    <option value="clerk">业务员</option>
                  </select>
                </label>
                <label className="field">状态
                  <select className="select" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as 'active' | 'disabled' })}>
                    <option value="active">启用</option>
                    <option value="disabled">停用</option>
                  </select>
                </label>
                <label className="field" style={{ gridColumn: 'span 2' }}>手机<Star /><input className={`input mono${fields.phone ? ' error' : ''}`} value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} />{fields.phone && <div className="field-error">{fields.phone}</div>}</label>
              </div>
            </div>
            <div className="modal-foot">
              <button className="btn" type="button" onClick={() => setEditing(null)}>取消</button>
              <button className="btn btn-primary" type="submit">保存</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

function Perm({ name, admin, clerk }: { name: string; admin?: boolean; clerk?: boolean }) {
  return (
    <tr>
      <td>{name}</td>
      <td className="ta-c" style={{ color: 'var(--success)' }}>{admin ? '✓' : '×'}</td>
      <td className="ta-c" style={{ color: clerk ? 'var(--success)' : 'var(--danger)' }}>{clerk ? '✓' : '×'}</td>
    </tr>
  );
}
