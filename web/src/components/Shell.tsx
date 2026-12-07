import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { SYSTEM_TODAY } from '../format';
import { useAuth } from '../auth';

function Ico({ d }: { d: React.ReactNode }) {
  return <span className="ico">{d}</span>;
}

const svg = (paths: React.ReactNode) => (
  <svg className="svg-ico" viewBox="0 0 24 24">{paths}</svg>
);

const NAV = [
  {
    to: '/',
    label: '工作台',
    end: true,
    icon: svg(<><rect x="3" y="3" width="7" height="9" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="16" width="7" height="5" rx="1" /></>),
  },
  {
    to: '/products',
    label: '商品',
    icon: svg(<><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></>),
  },
  {
    to: '/purchases',
    label: '采购入库',
    icon: svg(<><path d="M12 2v10" /><path d="M8 8l4 4 4-4" /><path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></>),
  },
  {
    to: '/sales',
    label: '销售出库',
    icon: svg(<><path d="M12 22V12" /><path d="M16 16l-4-4-4 4" /><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4" /></>),
  },
  {
    to: '/inventory',
    label: '库存',
    icon: svg(<><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></>),
  },
  {
    to: '/audit',
    label: '操作日志',
    icon: svg(<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></>),
  },
  {
    to: '/accounts',
    label: '账号与角色',
    icon: svg(<><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>),
  },
];

function titleFor(path: string): string {
  if (path === '/') return '工作台';
  if (path === '/products') return '商品';
  if (path === '/products/new') return '新建商品';
  if (/^\/products\/\d+/.test(path)) return '编辑商品';
  if (path === '/purchases') return '采购入库';
  if (path === '/purchases/new' || /^\/purchases\/\d+\/edit$/.test(path)) return '开采购入库单';
  if (path.startsWith('/purchases/')) return '入库单详情';
  if (path === '/sales') return '销售出库';
  if (path === '/sales/new' || /^\/sales\/\d+\/edit$/.test(path)) return '开销售出库单';
  if (path.startsWith('/sales/')) return '出库单详情';
  if (path === '/inventory') return '库存结存';
  if (path.startsWith('/inventory/ledger')) return '库存流水';
  if (path.startsWith('/audit')) return '操作日志';
  if (path.startsWith('/accounts')) return '账号与角色';
  return '禾仓';
}

export function Shell() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const title = titleFor(location.pathname);

  useEffect(() => { setOpen(false); }, [location.pathname]);

  return (
    <div className="app">
      <aside className="nav">
        <NavLink to="/" className="nav-brand" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="nav-logo">禾</div>
          <div className="nav-brand-text">
            <span className="name">禾仓</span>
            <span className="sub">进销存</span>
          </div>
        </NavLink>
        <div className="nav-menu">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-item${isActive || activePrefix(item.to, location.pathname) ? ' active' : ''}`}
            >
              <Ico d={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </div>
        <div className="nav-foot">演示商户 · 青禾商行<br />今日 {SYSTEM_TODAY}</div>
      </aside>
      <div className="main">
        <div className="topbar">
          <div className="topbar-left">
            <div className="topbar-title">{title}</div>
            <span className="badge-demo">演示数据</span>
          </div>
          <div className="topbar-right">
            <span className="merchant">青禾商行</span>
            <div className="user-menu">
              <button type="button" className="user-chip" onClick={() => setOpen((v) => !v)} aria-haspopup="menu">
                <div className="meta">
                  <span className="u-name">{user?.name}</span>
                  <span className="u-role">{user?.roleLabel}</span>
                </div>
                <div className="avatar">{user?.name.slice(0, 1)}</div>
              </button>
              {open && (
                <div className="user-pop" role="menu">
                  <button type="button" onClick={() => { logout(); navigate('/login'); }}>退出登录</button>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function activePrefix(to: string, path: string): boolean {
  if (to === '/') return false;
  return path === to || path.startsWith(`${to}/`);
}
