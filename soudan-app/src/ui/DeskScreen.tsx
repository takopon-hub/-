import { useState } from 'react';
import { useStore } from '../lib/store';
import { waitLabel } from '../lib/queue';
import { hhmm, noLabel } from '../lib/format';
import { consultMap, topicNames } from '../lib/consult';
import { ConsultSheet } from './ConsultSheet';
import { BackLink, Badge, CategoryTag, Elapsed, Empty } from './common';
import { NextSheet } from './NextSheet';
import { GuideCard } from './Guide';
import { useAsk } from './Confirm';
import { Sheet } from './common';

export function DeskScreen({ id }: { id: number }) {
  const { deskStates, snap, role, act, nowMs, canRecord } = useStore();
  const ask = useAsk();
  const [next, setNext] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [guide, setGuide] = useState<string | null>(null);   // 終了→次の行き先→次の人の案内、を一連で進める
  const [move, setMove] = useState<{ ticketId: string; visitorId: string } | null>(null);
  // 相談内容の記録。then があれば、閉じたあと「次の行き先」へ進む(操作者の終了の流れ)
  const [record, setRecord] = useState<{ ticketId: string; then?: string } | null>(null);
  const s = deskStates.find((d) => d.desk.id === id);
  if (!s || !snap) return <><BackLink to="">ボード</BackLink><Empty>相談先が見つかりません</Empty></>;
  const op = role === 'operator';
  const visitor = (vid: string) => snap.visitors.find((v) => v.id === vid);
  const busy = s.serving.length >= s.desk.booths;
  const consults = consultMap(snap.consults);
  const topics = snap.topics ?? [];
  const consultLine = (ticketId: string) => {
    const c = consults.get(ticketId);
    if (!c) return <span className="consult-line none">相談内容: 未記録</span>;
    return <span className="consult-line">相談内容: {topicNames(c.topics, topics) || '—'}{c.note ? ` / ${c.note}` : ''}</span>;
  };
  const recordBtn = (ticketId: string) => canRecord && (
    <button className="btn small" data-record={ticketId} onClick={() => setRecord({ ticketId })}>
      {consults.has(ticketId) ? '内容を修正' : '内容を記録'}
    </button>
  );

  async function finish(ticketId: string, visitorId: string) {
    const r = await act('finish_ticket', { p_ticket_id: ticketId }, '相談終了');
    if (r === false) return;
    setSentTo(null); setGuide(null);
    // 相談先の職員がまだ記録していなければ、続けて相談内容の記録を出す(記録せず次へも可)
    if (canRecord && !consults.has(ticketId)) setRecord({ ticketId, then: visitorId });
    else setNext(visitorId);
  }

  return (
    <>
      <BackLink to="">ボード</BackLink>
      <h2 className="page-title">{s.desk.name} <CategoryTag category={s.desk.category} /> {!s.desk.active && <Badge kind="off">休止中</Badge>}</h2>
      <p className="hint">
        平均相談時間 約{Math.round(s.avg)}分
        {s.samples >= 3 ? `(実績${s.samples}件)` : '(実績が少ないため初期値)'}
      </p>

      {op && s.desk.active && s.waiting.length > 0 && s.serving.length < s.desk.booths && <GuideCard s={s} />}

      <h3 className="section">相談中</h3>
      {s.serving.length === 0 && <Empty>相談中の方はいません</Empty>}
      <ul className="list">
        {s.serving.map((t) => {
          const v = visitor(t.visitorId);
          return (
            <li key={t.id} className="item stack">
              <div className="line">
                <a className="grow name" href={`#/visitor/${t.visitorId}`}>{noLabel(v)}</a>
                <Elapsed startedAt={t.startedAt} nowMs={nowMs} />
                {op && <button className="btn primary" onClick={() => finish(t.id, t.visitorId)}>終了</button>}
              </div>
              <div className="line sub-actions">
                <span className="grow">{consultLine(t.id)}</span>
                {recordBtn(t.id)}
              </div>
            </li>
          );
        })}
      </ul>

      <h3 className="section">待ち ({s.waiting.length}人)</h3>
      {s.waiting.length === 0 && <Empty>待っている方はいません</Empty>}
      <ol className="list numbered">
        {s.waiting.map((w, i) => {
          const v = visitor(w.ticket.visitorId);
          const nextOne = s.waiting[i + 1];
          return (
            <li key={w.ticket.id} className="item stack">
              <div className="line">
                <span className="pos">{i + 1}</span>
                <a className="grow name" href={`#/visitor/${w.ticket.visitorId}`}>{noLabel(v)}
                  <small> {waitLabel(w.waitMinutes)}</small></a>
                {op && (
                  <button className="btn primary" disabled={busy} title={busy ? '相談中の方がいます' : ''}
                    onClick={async () => {
                      if (await ask({ title: '案内して相談を開始', lines: [['相談者', noLabel(v)], ['案内先', s.desk.name]], okLabel: '案内して開始',
                        note: i > 0 ? `待ち行列の先頭ではありません(${i + 1}番目)。先頭の方が不在の場合などに使います。` : undefined })) {
                        await act('start_ticket', { p_ticket_id: w.ticket.id }, '相談開始');
                      }
                    }}>
                    {i === 0 ? '案内して開始' : '開始'}
                  </button>
                )}
              </div>
              {op && (
                <div className="line sub-actions">
                  {nextOne && (
                    <button className="btn small" title="呼び出したが不在のとき、次の人と順番を入れ替えます"
                      onClick={() => act('swap_tickets', { p_a: w.ticket.id, p_b: nextOne.ticket.id }, `${noLabel(v)}を次と入替`)}>
                      不在 → 次の人と入替
                    </button>
                  )}
                  <button className="btn small" onClick={() => setMove({ ticketId: w.ticket.id, visitorId: w.ticket.visitorId })}>別の相談先へ付け替え</button>
                  <button className="btn small ghost" onClick={() => {
                    if (confirm(`${noLabel(v)}の待ちを取り消しますか?`)) void act('cancel_ticket', { p_ticket_id: w.ticket.id }, '待ち取消');
                  }}>取消</button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {s.away.length > 0 && (
        <>
          <h3 className="section">離席中 ({s.away.length}人)</h3>
          <ul className="list">
            {s.away.map((t) => {
              const v = visitor(t.visitorId);
              return (
                <li key={t.id} className="item">
                  <a className="grow name" href={`#/visitor/${t.visitorId}`}>{noLabel(v)}</a>
                  {op && <button className="btn" onClick={() => act('resume_ticket', { p_ticket_id: t.id }, '離席から戻る')}>戻った(元の順番へ)</button>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {op && s.waiting.length > 0 && (
        <p className="hint">
          呼び出しても不在(食事など)の方は「不在 → 次の人と入替」で、次の方を先に案内できます。
          行列の動きが悪いときは「別の相談先へ付け替え」で新しい行列の最後尾に移せます。
        </p>
      )}
      <h3 className="section">相談済み ({s.done.length}件)</h3>
      {s.done.length === 0 && <Empty>相談を終えた方はまだいません</Empty>}
      <ul className="list">
        {s.done.map((t) => (
          <li key={t.id} className="item">
            <span className="grow">
              <a className="name" href={`#/visitor/${t.visitorId}`}>{noLabel(visitor(t.visitorId))}</a>
              <small> {hhmm(t.endedAt)}終了</small>
              {consultLine(t.id)}
            </span>
            {recordBtn(t.id)}
          </li>
        ))}
      </ul>
      {canRecord && s.done.some((t) => !consults.has(t.id)) && (
        <p className="hint">「未記録」の相談は、あとからでも「内容を記録」で記録できます。</p>
      )}
      {record && (
        <ConsultSheet ticketId={record.ticketId} skipLabel={record.then ? '記録せず次へ' : undefined}
          onClose={() => { const then = record.then; setRecord(null); if (then) setNext(then); }} />
      )}
      {next && (
        <NextSheet visitorId={next} onChosen={setSentTo}
          onClose={() => { setGuide(next); setNext(null); }} />
      )}
      {guide !== null && !next && s.waiting.length > 0 && !busy && (
        <Sheet title="続けて、次の方をご案内" onClose={() => setGuide(null)}>
          {visitor(guide) && <p className="hint">{noLabel(visitor(guide))}{sentTo ? ` → ${sentTo}` : ''}(記録しました)</p>}
          <GuideCard s={s} />
          <div className="actions"><button className="btn ghost" onClick={() => setGuide(null)}>あとで</button></div>
        </Sheet>
      )}
      {move && <NextSheet visitorId={move.visitorId} moveTicketId={move.ticketId} fromDeskId={id} onClose={() => setMove(null)} />}
    </>
  );
}
