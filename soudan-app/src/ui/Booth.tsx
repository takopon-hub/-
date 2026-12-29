import { useState } from 'react';
import { BOOTH_KEY, storage, useStore } from '../lib/store';
import { isOvertime, type DeskState } from '../lib/queue';
import type { Ticket } from '../lib/types';
import { boothStats, consultMap, topicNames } from '../lib/consult';
import { CATEGORY_LABEL, hhmm, minutesBetween, noLabel } from '../lib/format';
import { Badge, CATEGORIES, CategoryTag, Elapsed, Empty, go, useRoute } from './common';
import { useAsk } from './Confirm';
import { ConsultSheet } from './ConsultSheet';
import { Frame } from './Frame';

/**
 * 相談ブース用パスコードの職員(各相談先の職員)の画面。
 * 最初に自分のブースを選び、そのあとは自分のブースの受付・メモ・終了と集計だけを扱う。
 * ほかの相談先の待ち状況や相談内容は表示しない。
 */
export function Booth() {
  const { deskStates } = useStore();
  const ask = useAsk();
  const [page] = useRoute();
  const [id, setId] = useState<number | null>(() => Number(storage.get(BOOTH_KEY)) || null);
  const s = deskStates.find((d) => d.desk.id === id);

  if (!s) {
    return (
      <Frame role="vw" tabs={[]} now="">
        <Chooser onChoose={async (d) => {
          if (!(await ask({ title: 'ブースの確認', lines: [['ブース', d.desk.name]], okLabel: 'このブースで始める' }))) return;
          storage.set(BOOTH_KEY, String(d.desk.id));
          setId(d.desk.id);
          go('');
        }} />
      </Frame>
    );
  }

  const stats = page === 'stats';
  return (
    <Frame role="vw" tabs={[['booth', '', '相談'], ['stats', 'stats', '集計']]} now={stats ? 'stats' : 'booth'}>
      <div className="booth-head">
        <h2 className="page-title">{s.desk.name} <CategoryTag category={s.desk.category} /> {!s.desk.active && <Badge kind="off">休止中</Badge>}</h2>
        <button className="btn small ghost" onClick={async () => {
          if (!(await ask({ title: 'ブースを選び直す', lines: [['いまのブース', s.desk.name]], okLabel: '選び直す', note: '記録した内容は消えません。' }))) return;
          storage.del(BOOTH_KEY);
          setId(null);
        }}>ブースを変える</button>
      </div>
      {stats ? <BoothSummary s={s} /> : <BoothDesk s={s} />}
    </Frame>
  );
}

function Chooser({ onChoose }: { onChoose(s: DeskState): void }) {
  const { deskStates } = useStore();
  const active = deskStates.filter((s) => s.desk.active);
  return (
    <>
      <h2 className="page-title">自分のブースを選んでください</h2>
      <p className="hint">選んだあとは、そのブースの画面だけが表示されます。</p>
      {CATEGORIES.map((c) => {
        const list = active.filter((s) => s.desk.category === c);
        if (list.length === 0) return null;
        return (
          <section key={c} aria-label={CATEGORY_LABEL[c]}>
            <h3 className={`group-title cat-${c}`}>{CATEGORY_LABEL[c]}</h3>
            <div className="booth-grid">
              {list.map((s) => (
                <button key={s.desk.id} className={`row-btn cat-bar cat-${c}`} data-booth={s.desk.name} onClick={() => onChoose(s)}>
                  <strong>{s.desk.name}</strong>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

/** 相談内容の1行表示と「記録」ボタン */
function useConsultParts() {
  const { snap, canRecord } = useStore();
  const [record, setRecord] = useState<{ ticketId: string; ended?: boolean } | null>(null);
  const consults = consultMap(snap?.consults);
  const line = (ticketId: string) => {
    const c = consults.get(ticketId);
    if (!c) return <span className="consult-line none">相談メモ: 未記入</span>;
    return <span className="consult-line">相談メモ: {topicNames(c.topics, snap?.topics ?? []) || '—'}{c.note ? ` / ${c.note}` : ''}</span>;
  };
  const button = (ticketId: string) => canRecord && (
    <button className="btn" onClick={() => setRecord({ ticketId })}>{consults.has(ticketId) ? 'メモを直す' : 'メモを書く'}</button>
  );
  const sheet = record && (
    <ConsultSheet ticketId={record.ticketId} skipLabel={record.ended ? 'あとで書く' : undefined} onClose={() => setRecord(null)} />
  );
  return { consults, line, button, sheet, canRecord, open: setRecord };
}

function BoothDesk({ s }: { s: DeskState }) {
  const { snap, act, nowMs } = useStore();
  const ask = useAsk();
  const memo = useConsultParts();
  const label = (t: Ticket) => noLabel(snap?.visitors.find((v) => v.id === t.visitorId));
  const busy = s.serving.length >= s.desk.booths;

  async function receive(t: Ticket, index: number) {
    const ok = await ask({
      title: '受付して相談を開始', lines: [['相談者', label(t)]], okLabel: '受付する',
      note: index > 0 ? `順番の先頭ではありません(${index + 1}番目)。番号札の番号を確かめてください。` : '番号札の番号を確かめてください。',
    });
    if (ok) await act('start_ticket', { p_ticket_id: t.id }, `${label(t)} 相談開始`);
  }
  async function finish(t: Ticket) {
    if (!(await ask({ title: '相談を終了', lines: [['相談者', label(t)]], okLabel: '終了する' }))) return;
    const r = await act('finish_ticket', { p_ticket_id: t.id }, `${label(t)} 相談終了`);
    if (r !== false && memo.canRecord && !memo.consults.has(t.id)) memo.open({ ticketId: t.id, ended: true });
  }

  // いま相談中の方の経過時間(複数いるときは一番長い方)
  const elapsed = s.serving.length ? Math.max(...s.serving.map((t) => minutesBetween(t.startedAt, nowMs) ?? 0)) : null;

  return (
    <>
      <section className="summary booth-now" aria-label="いまの状況">
        <div className={isOvertime(elapsed) ? 'over' : ''}><b>{elapsed ?? '—'}</b><span>相談の経過(分)</span></div>
        <div><b>{s.waiting.length}</b><span>待っている人</span></div>
        <div><b>{s.done.length}</b><span>相談済み(件)</span></div>
      </section>
      <h3 className="section">相談中</h3>
      {s.serving.length === 0 && <Empty>相談中の方はいません</Empty>}
      <ul className="list" aria-label="相談中">
        {s.serving.map((t) => (
          <li key={t.id} className="item stack">
            <div className="line"><strong className="grow booth-no">{label(t)}</strong><Elapsed startedAt={t.startedAt} nowMs={nowMs} /></div>
            {memo.line(t.id)}
            <div className="line booth-actions">
              {memo.button(t.id)}
              <button className="btn primary" onClick={() => finish(t)}>終了</button>
            </div>
          </li>
        ))}
      </ul>

      <h3 className="section">このブースで待っている方 ({s.waiting.length}人)</h3>
      {s.waiting.length === 0 && <Empty>待っている方はいません</Empty>}
      <ol className="list" aria-label="待っている方">
        {s.waiting.map(({ ticket }, i) => (
          <li key={ticket.id} className="item">
            <span className="pos">{i + 1}</span>
            <strong className="grow booth-no">{label(ticket)}</strong>
            <button className={`btn ${i === 0 ? 'primary' : ''}`} disabled={busy} onClick={() => receive(ticket, i)}>受付</button>
          </li>
        ))}
      </ol>
      {busy && s.waiting.length > 0 && <p className="hint">相談中の方を「終了」にすると、次の方を受付できます。</p>}
      {s.away.length > 0 && <p className="hint">離席中: {s.away.map(label).join('、')}(戻られたら、受付の担当者が順番に戻します)</p>}

      <h3 className="section">相談が終わった方 ({s.done.length}件)</h3>
      {s.done.length === 0 && <Empty>相談を終えた方はまだいません</Empty>}
      <ul className="list" aria-label="相談が終わった方">
        {s.done.map((t) => (
          <li key={t.id} className="item">
            <span className="grow"><strong>{label(t)}</strong><small> {hhmm(t.endedAt)}終了</small>{memo.line(t.id)}</span>
            {memo.button(t.id)}
          </li>
        ))}
      </ul>
      <p className="hint">押し間違えたときは、受付の担当者(操作者)に番号を伝えて、戻してもらってください。</p>
      {memo.sheet}
    </>
  );
}

function BoothSummary({ s }: { s: DeskState }) {
  const { snap } = useStore();
  const memo = useConsultParts();
  if (!snap) return null;
  const st = boothStats(s.desk.id, snap.topics ?? [], snap.tickets, snap.consults);
  const max = Math.max(1, ...st.byTopic.map((x) => x.count));
  return (
    <>
      <h3 className="section">人数</h3>
      <section className="summary" aria-label="人数">
        <div><b>{st.received}</b><span>受付した人</span></div>
        <div><b>{st.finishedPeople}</b><span>相談を終えた人</span></div>
        <div className={st.unrecorded > 0 ? 'warn-link' : ''}><b>{st.unrecorded}</b><span>メモ未記入</span></div>
      </section>
      {st.done > st.finishedPeople && <p className="hint">同じ方が2回以上相談しているため、相談の件数は{st.done}件です。</p>}

      <h3 className="section">相談時間</h3>
      <section className="summary" aria-label="相談時間">
        <div><b>{st.avgMinutes ?? '—'}</b><span>平均(分)</span></div>
        <div><b>{st.maxMinutes ?? '—'}</b><span>最長(分)</span></div>
        <div><b>{st.totalMinutes}</b><span>合計(分)</span></div>
      </section>

      <h3 className="section">相談の内容</h3>
      {st.byTopic.length === 0 ? <Empty>まだ相談メモがありません</Empty> : (
        <>
          <table className="sum-table" aria-label="相談の内容別の件数">
            <thead><tr><th>相談分類</th><th className="num">件数</th><th className="num">割合</th></tr></thead>
            <tbody>
              {st.byTopic.map(({ topic, count }) => (
                <tr key={topic.id}>
                  <td>{topic.name}<span className="bar" style={{ width: `${(count / max) * 100}%` }} /></td>
                  <td className="num">{count}</td>
                  <td className="num">{Math.round((count / st.recorded) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">割合は、メモを書いた{st.recorded}件のうちの割合です。1回の相談で複数選べるため、合計は100%を超えることがあります。</p>
        </>
      )}

      <h3 className="section">相談の一覧 ({s.done.length}件)</h3>
      {s.done.length === 0 && <Empty>相談を終えた方はまだいません</Empty>}
      <ul className="list" aria-label="相談の一覧">
        {s.done.map((t) => (
          <li key={t.id} className="item">
            <span className="grow">
              <strong>{noLabel(snap.visitors.find((v) => v.id === t.visitorId))}</strong>
              <small> {hhmm(t.startedAt)}〜{hhmm(t.endedAt)}({minutesBetween(t.startedAt, t.endedAt) ?? '—'}分)</small>
              {memo.line(t.id)}
            </span>
            {memo.button(t.id)}
          </li>
        ))}
      </ul>
      {memo.sheet}
    </>
  );
}
