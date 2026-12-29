import { useState } from 'react';
import { ApiError, NetworkError } from '../lib/api';
import { useStore } from '../lib/store';

export function Login() {
  const { login } = useStore();
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await login(pass.trim());
    } catch (e2) {
      if (e2 instanceof ApiError) {
        // パスコード違い以外(関数が見つからない等)は、原因が分かるようにサーバーの説明を出す
        setErr(e2.code === 'E_AUTH' ? 'パスコードが違います' : `ログインできません: ${e2.message}(${e2.status})`);
      } else if (e2 instanceof NetworkError && e2.message !== '通信できません') {
        setErr(`ログインできません: ${e2.message}`);
      } else {
        setErr('通信できません。電波を確認してもう一度お試しください');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <h1>住宅再建 無料相談会</h1>
      <p className="sub">受付・待ち状況の共有</p>
      <form onSubmit={submit} className="card">
        <label htmlFor="pass">パスコード</label>
        <input id="pass" type="password" autoComplete="off" autoCapitalize="off" value={pass}
          onChange={(e) => setPass(e.target.value)} placeholder="配布されたパスコード" />
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary block" disabled={busy || !pass.trim()}>{busy ? '確認中…' : 'ログイン'}</button>
        <p className="hint">操作用のパスコードでは受付・案内など全体の操作ができます。相談ブース用のパスコードでは、自分のブースを選んで、相談の受付・終了・メモの記入ができます。</p>
      </form>
    </main>
  );
}
