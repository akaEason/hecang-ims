import { FormEvent, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { SYSTEM_TODAY } from '../format';

export function LoginPage() {
  const { user, ready, login } = useAuth();
  const [username, setUsername] = useState('chenqiming');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (ready && user) return <Navigate to="/" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('请填写账号和密码');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登录失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-left">
        <div className="brand-mark">禾</div>
        <h1>禾仓</h1>
        <div className="subtitle">进销存 · 中小商贸库存与单据管理</div>
        <ul className="points">
          <li>商品档案、采购入库、销售出库一体化</li>
          <li>实时结存与低库存预警</li>
          <li>操作日志可追溯，角色权限清晰</li>
        </ul>
      </div>
      <div className="login-right">
        <form className="login-card" onSubmit={onSubmit}>
          <h2>登录</h2>
          <div className="hint">请使用商户账号登录「青禾商行」演示环境</div>
          {error && <div className="alert alert-danger"><strong>{error}</strong></div>}
          <div className="field">
            <label htmlFor="username">账号</label>
            <input id="username" className="input" value={username} autoComplete="username" onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">密码</label>
            <input id="password" className="input" type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
          <div className="login-meta">演示数据 · 非真实商户系统<br />今日 {SYSTEM_TODAY}</div>
        </form>
      </div>
    </div>
  );
}
