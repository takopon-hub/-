import { useEffect, useState } from 'react';
import { ApiError } from '../lib/api';
import { useStore } from '../lib/store';
import type { Category, Desk, Topic } from '../lib/types';
import { CATEGORY_LABEL, hhmm } from '../lib/format';
import { CATEGORIES, Sheet } from './common';

const CONFIRM = '全データを削除';

export function Admin() {
  const { snap } = useStore();
  const [log, setLog] = useState(false);
  return (
    <>
      <h2 className="page-title">管理</h2>
      <h3 className="section">相談先</h3>
      <p className="hint">表示順は「順」の数字が小さいものから(公的機関等 10〜、民間協会 110〜、金融機関 210〜)。弁護士会・建築士事務所協会のように窓口が複数ある場合は、窓口ごとに相談先を追加してください。</p>
      <ul className="list">{(snap?.desks ?? []).map((d) => <DeskRow key={d.id} d={d} />)}</ul>
      <DeskRow d={null} />
      <h3 className="section">相談分類(相談内容の記録に使う選択肢)</h3>
      <p className="hint">名前の変更・休止ができます。休止した分類は記録の選択肢に出なくなりますが、記録済みの件数は集計に残ります。</p>
      <ul className="list">{(snap?.topics ?? []).map((t) => <TopicRow key={t.id} t={t} />)}</ul>
      <TopicRow t={null} />
      <RecordPolicy />
      <Passcodes />
      <Purge />
      <h3 className="section">操作ログ</h3>
      <button className="btn" onClick={() => setLog(true)}>操作ログを見る(個人情報は含みません)</button>
      {log && <LogSheet onClose={() => setLog(false)} />}
    </>
  );
}

function DeskRow({ d }: { d: Desk | null }) {
  const { act, call, notify } = useStore();
  const [name, setName] = useState(d?.name ?? '');
  const [category, setCategory] = useState<Category>(d?.category ?? 'finance');
  const [sort, setSort] = useState(d?.sort ?? 310);
  const dirty = !d || name !== d.name || category !== d.category || sort !== d.sort;

  async function save(active: boolean) {
    if (!d) {
      try {
        await call('upsert_desk', { p_id: null, p_name: name, p_category: category, p_active: true, p_sort: sort });
        notify('相談先を追加しました');
        setName('');
      } catch (e) { notify(e instanceof ApiError ? e.message : '追加できませんでした', 'error'); }
      return;
    }
    await act('upsert_desk', { p_id: d.id, p_name: name, p_category: category, p_active: active, p_sort: sort }, `相談先「${d.name}」の設定`);
  }

  return (
    <li className={`item desk-edit cat-bar cat-${category} ${d && !d.active ? 'off' : ''}`}>
      <input aria-label="相談先名" value={name} placeholder={d ? '' : '追加する相談先名'} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <label className="inline">区分<select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
        {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></label>
      <label className="inline">順<input className="narrow" type="number" value={sort} onChange={(e) => setSort(Number(e.target.value))} /></label>
      {d ? (
        <>
          <button className="btn" disabled={!dirty || !name.trim()} onClick={() => save(d.active)}>保存</button>
          <button className="btn ghost" onClick={() => save(!d.active)}>{d.active ? '休止にする' : '再開する'}</button>
        </>
      ) : (
        <button className="btn primary" disabled={!name.trim()} onClick={() => save(true)}>追加</button>
      )}
    </li>
  );
}

function TopicRow({ t }: { t: Topic | null }) {
  const { act, call, notify, snap } = useStore();
  const [name, setName] = useState(t?.name ?? '');
  const [sort, setSort] = useState(t?.sort ?? ((snap?.topics ?? []).reduce((m, x) => Math.max(m, x.sort), 0) + 10));
  const dirty = !t || name !== t.name || sort !== t.sort;
  async function save(active: boolean) {
    if (!t) {
      try {
        await call('upsert_topic', { p_id: null, p_name: name, p_active: true, p_sort: sort });
        notify('相談分類を追加しました');
        setName('');
      } catch (e) { notify(e instanceof ApiError ? e.message : '追加できませんでした', 'error'); }
      return;
    }
    await act('upsert_topic', { p_id: t.id, p_name: name, p_active: active, p_sort: sort }, `相談分類「${t.name}」の設定`);
  }
  return (
    <li className={`item topic-edit ${t && !t.active ? 'off' : ''}`}>
      <input aria-label="相談分類名" value={name} placeholder={t ? '' : '追加する相談分類'} maxLength={30} onChange={(e) => setName(e.target.value)} />
      <label className="inline">順<input className="narrow" type="number" value={sort} onChange={(e) => setSort(Number(e.target.value))} /></label>
      {t ? (
        <>
          <button className="btn" disabled={!dirty || !name.trim()} onClick={() => save(t.active)}>保存</button>
          <button className="btn ghost" onClick={() => save(!t.active)}>{t.active ? '休止にする' : '再開する'}</button>
        </>
      ) : (
        <button className="btn primary" disabled={!name.trim()} onClick={() => save(true)}>追加</button>
      )}
    </li>
  );
}

function RecordPolicy() {
  const { act, snap } = useStore();
  const on = snap?.viewerCanRecord !== false;
  return (
    <label className="check">
      <input type="checkbox" checked={on}
        onChange={(e) => act('set_record_policy', { p_viewer_can_record: e.target.checked }, '記録の権限を変更')} />
      <span>相談ブース用パスコードの職員(各相談先の職員)も相談内容を記録できる(自分のブースの相談の受付・終了は、この設定に関係なくできます)</span>
    </label>
  );
}

function Passcodes() {
  const { call, notify, logout } = useStore();
  const [op, setOp] = useState('');
  const [vw, setVw] = useState('');
  const ok = op.length >= 8 && vw.length >= 8 && op !== vw;
  return (
    <>
      <h3 className="section">パスコード変更</h3>
      <form className="card form" onSubmit={async (e) => {
        e.preventDefault();
        if (!confirm('パスコードを変更します。配布済みのパスコードは使えなくなり、全員が再ログインになります。よろしいですか?')) return;
        try {
          await call('set_passcodes', { p_new_operator: op, p_new_viewer: vw });
          notify('変更しました。新しいパスコードでログインし直してください');
          logout();
        } catch (e2) { notify(e2 instanceof ApiError ? e2.message : '変更できませんでした', 'error'); }
      }}>
        <label htmlFor="n-op">新しい操作用パスコード(8文字以上)</label>
        <input id="n-op" type="password" autoComplete="new-password" value={op} onChange={(e) => setOp(e.target.value)} />
        <label htmlFor="n-vw">新しい相談ブース用パスコード(8文字以上・操作用と別)</label>
        <input id="n-vw" type="password" autoComplete="new-password" value={vw} onChange={(e) => setVw(e.target.value)} />
        <button className="btn" disabled={!ok}>パスコードを変更</button>
      </form>
    </>
  );
}

function Purge() {
  const { call, notify, logout, snap } = useStore();
  const [text, setText] = useState('');
  const [revoke, setRevoke] = useState(true);
  const n = snap?.visitors.length ?? 0;
  return (
    <>
      <h3 className="section danger-title">相談会終了後のデータ削除</h3>
      <form className="card form danger" onSubmit={async (e) => {
        e.preventDefault();
        if (!confirm(`受付済み ${n} 人分の受付番号・相談履歴・相談内容の記録をすべて削除します。元に戻せません。本当に削除しますか?`)) return;
        try {
          await call('purge_all', { p_confirm: text, p_revoke_passcodes: revoke });
          notify('すべて削除しました');
          if (revoke) logout();
        } catch (e2) { notify(e2 instanceof ApiError ? e2.message : '削除できませんでした', 'error'); }
      }}>
        <p>受付した方の受付番号・相談履歴・相談内容の記録と操作ログをすべて削除します。相談先と相談分類の設定は残ります。集計が必要なら、先に「集計」画面でCSVを保存してください。</p>
        <label htmlFor="purge">確認のため「{CONFIRM}」と入力してください</label>
        <input id="purge" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        <label className="check"><input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} />
          <span>削除後、全員のパスコードも無効にする(再開するには管理者が再設定します)</span></label>
        <button className="btn danger-btn" disabled={text !== CONFIRM}>すべて削除する</button>
      </form>
    </>
  );
}

function LogSheet({ onClose }: { onClose(): void }) {
  const { call } = useStore();
  const [rows, setRows] = useState<Array<{ at: string; action: string; detail: string }> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { call<typeof rows>('get_log', {}).then(setRows).catch(() => setErr('取得できませんでした')); }, [call]);
  return (
    <Sheet title="操作ログ(直近200件)" onClose={onClose}>
      {err && <p className="error">{err}</p>}
      {!rows && !err && <p>読み込み中…</p>}
      <ul className="log">{rows?.map((r, i) => <li key={i}><time>{hhmm(r.at)}</time> {r.action} <small>{r.detail}</small></li>)}</ul>
    </Sheet>
  );
}
