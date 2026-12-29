import { StoreProvider, useStore, storage } from './lib/store';
import { Admin } from './ui/Admin';
import { Board } from './ui/Board';
import { Booth } from './ui/Booth';
import { useRoute } from './ui/common';
import { DeskScreen } from './ui/DeskScreen';
import { Frame } from './ui/Frame';
import { Login } from './ui/Login';
import { Register } from './ui/Register';
import { ConfirmProvider } from './ui/Confirm';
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
  // 相談ブース(相談先の職員)は、自分のブース専用の画面だけを使う
  return snap.role === 'operator' ? <Main /> : <Booth />;
}

function Main() {
  const route = useRoute();
  const [page, arg] = route;
  const tab = page === 'register' ? 'register' : page === 'visitors' || page === 'visitor' ? 'visitors' : page === 'admin' || page === 'summary' ? 'admin' : 'board';

  // 左から 受付・ボード・相談者・管理。管理タブの中で「管理」と「集計」を切り替える。
  const tabs: Array<[string, string, string]> = [
    ['register', 'register', '受付'],
    ['board', '', 'ボード'],
    ['visitors', 'visitors', '相談者'],
    ['admin', 'admin', '管理'],
  ];

  return (
    <Frame role="op" tabs={tabs} now={tab}>
      {page === 'desk' && arg ? <DeskScreen id={Number(arg)} />
        : page === 'visitor' && arg ? <VisitorScreen id={arg} />
        : page === 'visitors' ? <Visitors initial={arg === 'idle' ? 'idle' : undefined} key={arg ?? ''} />
        : page === 'register' ? <Register />
        : page === 'admin' ? <><AdminSwitch now="admin" /><Admin /></>
        : page === 'summary' ? <><AdminSwitch now="summary" /><Summary /></>
        : <Board />}
    </Frame>
  );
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
