import type { ReactNode } from 'react';
import { useStore } from '../lib/store';
import { ThemeButton } from './ThemeButton';

/** 画面の共通の枠(上の帯・通信状態・下のタブ・通知) */
export function Frame({ role, tabs, now, children }: {
  role: 'op' | 'vw'; tabs: Array<[string, string, string]>; now: string; children: ReactNode;
}) {
  const { online, lastOkAt, pending, toasts, logout } = useStore();
  return (
    <>
      <header className="topbar">
        <strong><span>住宅再建</span> <span>無料相談会</span></strong>
        <span className={`role ${role}`}>{role === 'op' ? '操作者' : '相談ブース'}</span>
        <ThemeButton />
        <button className="btn ghost small" onClick={() => { if (confirm('ログアウトしますか?')) logout(); }}>ログアウト</button>
      </header>
      {!online && (
        <div className="banner error" role="alert">
          通信できません。表示は{lastOkAt ? new Date(lastOkAt).toLocaleTimeString('ja-JP') : '—'}時点の内容です(自動で再接続します)
        </div>
      )}
      {pending > 0 && <div className="banner warn" role="status">未送信の操作が{pending}件あります。つながり次第、自動で送信します</div>}
      <main className="content">{children}</main>
      {tabs.length > 0 && (
        <nav className="tabs" aria-label="メニュー">
          {tabs.map(([key, href, label]) => (
            <a key={key} href={`#/${href}`} className={now === key ? 'on' : ''} aria-current={now === key ? 'page' : undefined}><TabIcon name={key} />{label}</a>
          ))}
        </nav>
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
      </div>
    </>
  );
}

/** 下のタブの絵柄(文字と合わせて見分けやすくする) */
const TAB_ICON: Record<string, string> = {
  register: 'M12 5v14M5 12h14',
  board: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  visitors: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 3.5-6 8-6s8 2 8 6',
  booth: 'M4 5h16v11H9l-5 4z',
  stats: 'M5 20V11M12 20V4M19 20v-6',
  admin: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
};
function TabIcon({ name }: { name: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={TAB_ICON[name]} /></svg>;
}
