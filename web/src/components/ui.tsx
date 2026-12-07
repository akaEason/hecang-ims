import { useEffect, useState } from 'react';
import { takeToast } from '../toast';

export function Star() {
  return <span style={{ color: 'var(--danger)' }}> *</span>;
}

export function Pagination({
  totalText,
  page,
  pages,
  onPage,
}: {
  totalText: string;
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  const count = Math.max(1, pages);
  return (
    <div className="pagination">
      <span>{totalText}</span>
      <div className="pages">
        {Array.from({ length: count }, (_, i) => (
          <button key={i + 1} type="button" className={page === i + 1 ? 'page active' : 'page'} onClick={() => onPage(i + 1)}>
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ToastHost() {
  const [text, setText] = useState<string | null>(() => takeToast());
  useEffect(() => {
    if (!text) return;
    const id = window.setTimeout(() => setText(null), 3600);
    return () => window.clearTimeout(id);
  }, [text]);
  if (!text) return null;
  return (
    <div className="toast" role="status">
      <div className="toast-ico">✓</div>
      <div><strong>保存成功</strong>　{text}</div>
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-ico">▣</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}
