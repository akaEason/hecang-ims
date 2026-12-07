import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Shell } from './components/Shell';
import { AccountsPage } from './pages/AccountsPage';
import { AuditPage } from './pages/AuditPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocDetailPage } from './pages/DocDetailPage';
import { DocFormPage } from './pages/DocFormPage';
import { DocListPage } from './pages/DocListPage';
import { ForbiddenPage } from './pages/ForbiddenPage';
import { InventoryPage } from './pages/InventoryPage';
import { LedgerPage } from './pages/LedgerPage';
import { LoginPage } from './pages/LoginPage';
import { ProductFormPage } from './pages/ProductFormPage';
import { ProductsPage } from './pages/ProductsPage';

function Guard() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="loading" style={{ padding: 48 }}>正在加载…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Shell />;
}

function AdminOnly({ page, children }: { page: string; children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== 'admin') return <ForbiddenPage pageName={page} />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Guard />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/new" element={<AdminOnly page="新建商品"><ProductFormPage /></AdminOnly>} />
        <Route path="/products/:id/edit" element={<AdminOnly page="编辑商品"><ProductFormPage /></AdminOnly>} />
        <Route path="/purchases" element={<DocListPage kind="purchase" />} />
        <Route path="/purchases/new" element={<DocFormPage kind="purchase" />} />
        <Route path="/purchases/:id/edit" element={<DocFormPage kind="purchase" />} />
        <Route path="/purchases/:id" element={<DocDetailPage kind="purchase" />} />
        <Route path="/sales" element={<DocListPage kind="sales" />} />
        <Route path="/sales/new" element={<DocFormPage kind="sales" />} />
        <Route path="/sales/:id/edit" element={<DocFormPage kind="sales" />} />
        <Route path="/sales/:id" element={<DocDetailPage kind="sales" />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/inventory/ledger" element={<LedgerPage />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="/accounts" element={<AdminOnly page="账号与角色"><AccountsPage /></AdminOnly>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
