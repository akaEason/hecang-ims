import { Link } from 'react-router-dom';
import { useAuth } from '../auth';

export function ForbiddenPage({ pageName }: { pageName: string }) {
  const { user } = useAuth();
  return (
    <div className="forbidden card">
      <div className="ico">🚫</div>
      <h2>无访问权限</h2>
      <p>
        当前账号 <strong>{user?.name}</strong>（{user?.roleLabel}）不能访问「{pageName}」。<br />
        如需调整权限，请联系管理员 <strong>陈启明</strong>。
      </p>
      <Link to="/" className="btn btn-primary">返回工作台</Link>
    </div>
  );
}
