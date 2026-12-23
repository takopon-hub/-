import { StoreProvider, useStore, storage } from './lib/store';
import { Admin } from './ui/Admin';
import { Board } from './ui/Board';
import { useRoute } from './ui/common';
import { DeskScreen } from './ui/DeskScreen';
import { Login } from './ui/Login';
import { Register } from './ui/Register';
import { ConfirmProvider } from './ui/Confirm';
import { ThemeButton } from './ui/ThemeButton';
import { Summary } from './ui/Summary';
import { VisitorScreen } from './ui/VisitorScreen';
import { Visitors } from './ui/Visitors';

export default function App() {
  return (
    <StoreProvider>
      <ConfirmProvider><Shell /></ConfirmProvider>
    </StoreProvider>
  );
}

function Shell() {
  const { snap, logout } = useStore();
  if (!snap) {
    if (storage.get('soudan.pass')) {
      return <main className="login"><p>読み込み中…</p><button className="btn ghost" onClick={logout}>ログインし直す</button></main>;
    }
    return <Login />;
  }
  return <Main />;
}

function Main() {
  const { role, online, lastOkAt, pending, toasts, logout } = useStore();
  const route = useRoute();
  const op = role === 'operator';
  const [page, arg] = route;
  const tab = page === 'register' ? 'register' : page === 'visitors' || page === 'visitor' ? 'visitors' : page === 'admin' || page === 'summary' ? 'admin' : 'board';

  // 左から 受付・ボード・相談者・管理。管理タブの中で「管理」と「集計」を切り替える。
  // 閲覧者は管理(設定)を使えないので、右端のタブは「集計」だけになる。
  const tabs: Array<[string, string, string]> = [
    ...(op ? [['register', 'register', '受付'] as [string, string, string]] : []),
    ['board', '', 'ボード'],
    ['visitors', 'visitors', '相談者'],
    op ? ['admin', 'admin', '管理'] : ['admin', 'summary', '集計'],
  ];

  return (
    <>
      <header className="topbar">
        <strong><span>住宅再建</span> <span>無料相談会</span></strong>
        <span className={`role ${op ? 'op' : 'vw'}`}>{op ? '操作者' : '閲覧のみ'}</span>
        <ThemeButton />
        <button className="btn ghost small" onClick={() => { if (confirm('ログアウトしますか?')) logout(); }}>ログアウト</button>
      </header>
      {!online && (
        <div className="banner error" role="alert">
          通信できません。表示は{lastOkAt ? new Date(lastOkAt).toLocaleTimeString('ja-JP') : '—'}時点の内容です(自動で再接続します)
        </div>
      )}
      {pending > 0 && <div className="banner warn" role="status">未送信の操作が{pending}件あります。つながり次第、自動で送信します</div>}
      <main className="content">
        {page === 'desk' && arg ? <DeskScreen id={Number(arg)} />
          : page === 'visitor' && arg ? <VisitorScreen id={arg} />
          : page === 'visitors' ? <Visitors initial={arg === 'idle' ? 'idle' : undefined} key={arg ?? ''} />
          : page === 'register' && op ? <Register />
          : page === 'admin' && op ? <><AdminSwitch now="admin" /><Admin /></>
          : page === 'summary' ? <>{op && <AdminSwitch now="summary" />}<Summary /></>
          : <Board />}
      </main>
      <nav className="tabs" aria-label="メニュー">
        {tabs.map(([key, href, label]) => (
          <a key={key} href={`#/${href}`} className={tab === key ? 'on' : ''} aria-current={tab === key ? 'page' : undefined}><TabIcon name={key} />{label}</a>
        ))}
      </nav>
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
  admin: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
};
function TabIcon({ name }: { name: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={TAB_ICON[name]} /></svg>;
}

/** 管理タブの中の切り替え(管理 / 集計) */
function AdminSwitch({ now }: { now: 'admin' | 'summary' }) {
  return (
    <nav className="seg" aria-label="管理メニュー">
      <a href="#/admin" className={now === 'admin' ? 'on' : ''} aria-current={now === 'admin' ? 'page' : undefined}>管理</a>
      <a href="#/summary" className={now === 'summary' ? 'on' : ''} aria-current={now === 'summary' ? 'page' : undefined}>集計</a>
    </nav>
  );
}
