import { useState } from 'react';
import { useStore } from '../lib/store';
import { TICKET_LABEL, hhmm, minutesBetween, pad3, noLabel } from '../lib/format';
import { BackLink, Badge, Elapsed, Empty, useDeskMap } from './common';
import { NextSheet } from './NextSheet';
import { AwaySheet } from './Away';
import { useAsk } from './Confirm';
import { whereLabel } from './Visitors';
import { ConsultSheet } from './ConsultSheet';
import { consultMap, topicNames } from '../lib/consult';

export function VisitorScreen({ id }: { id: string }) {
  const { views, role, act, nowMs, snap, canRecord } = useStore();
  const desks = useDeskMap();
  const ask = useAsk();
  const [sheet, setSheet] = useState(false);
  const [move, setMove] = useState(false);
  const [away, setAway] = useState(false);
  const [edit, setEdit] = useState(false);
  const [record, setRecord] = useState<string | null>(null);
  const view = views.find((v) => v.visitor.id === id);
  if (!view) return <><BackLink to="visitors">相談者</BackLink><Empty>相談者が見つかりません</Empty></>;
  const { visitor, current, history, idle, wishesLeft } = view;
  const op = role === 'operator';
  const deskName = (d: number) => desks.get(d)?.name ?? '';
  const w = whereLabel(view, deskName);
  const last = [...history].reverse().find((t) => t.status !== 'moved');
  const label = noLabel(visitor);

  return (
    <>
      <BackLink to="visitors">相談者</BackLink>
      <section className="card">
        <div className="visitor-head">
          <div className="big-no sm">{pad3(visitor.no)}</div>
          <div className="grow">
            <h2>{noLabel(visitor)}</h2>
            <Badge kind={w.kind}>{w.text}</Badge>
          </div>
        </div>
        <dl className="kv">
          <dt>希望の相談先</dt>
          <dd>
            {visitor.wishes.length === 0 ? '—' : visitor.wishes.map((d) => (
              <span key={d} className={`wish ${view.consultedDeskIds.includes(d) ? 'done' : ''}`}>
                {deskName(d)}{view.consultedDeskIds.includes(d) ? '✓' : ''}
              </span>
            ))}
          </dd>
        </dl>
        {op && edit && <EditForm visitorId={id} wishes={visitor.wishes} onDone={() => setEdit(false)} />}
        {op && !edit && <button className="btn ghost" onClick={() => setEdit(true)}>希望先を修正</button>}
        {wishesLeft.length > 0 && visitor.status === 'in' && (
          <p className="hint">まだ相談していない希望: {wishesLeft.map(deskName).join('、')}</p>
        )}
      </section>

      {op && (
        <section className="card actions-card">
          <h3>操作</h3>
          <div className="actions">
            {idle && <button className="btn primary" onClick={() => setSheet(true)}>次の行き先を決める</button>}
            {current?.status === 'waiting' && (
              <>
                <button className="btn" onClick={() => setAway(true)}>昼食などで離席(待ちから外れる)</button>
                <button className="btn" onClick={() => setMove(true)}>別の相談先へ付け替え</button>
                <button className="btn" onClick={() => act('cancel_ticket', { p_ticket_id: current.id }, '待ち取消')}>待ちを取り消す</button>
              </>
            )}
            {current?.status === 'away' && (
              <>
                <button className="btn primary" onClick={() => act('resume_ticket', { p_ticket_id: current.id }, `${label} 離席から戻る`)}>戻った(離席前の順番に戻す)</button>
                <button className="btn" onClick={() => act('cancel_ticket', { p_ticket_id: current.id }, '待ち取消')}>待ちを取り消す</button>
              </>
            )}
            {current?.status === 'serving' && (
              <button className="btn primary" onClick={async () => {
                const r = await act('finish_ticket', { p_ticket_id: current.id }, '相談終了');
                if (r !== false) setSheet(true);
              }}>相談を終了する</button>
            )}
            {visitor.status === 'in' && !current && (
              <button className="btn" onClick={() => setSheet(true)}>別の相談先へ並ぶ</button>
            )}
            {visitor.status === 'in' && (
              <button className="btn" onClick={async () => {
                if (await ask({ title: '帰宅の確認', okLabel: '帰宅として登録する', lines: [['相談者', `${label}`], ['登録', '帰宅(待ち行列に並んでいれば取り消されます)']] })) {
                  await act('leave_visitor', { p_visitor_id: id }, `${label} 帰宅`);
                }
              }}>帰宅</button>
            )}
            {visitor.status === 'left' && (
              <button className="btn" onClick={() => act('reopen_visitor', { p_visitor_id: id }, '帰宅を取り消し')}>帰宅を取り消す</button>
            )}
            {last && (last.status === 'done' || last.status === 'serving' || last.status === 'cancelled') && visitor.status === 'in' && (
              <button className="btn ghost" onClick={() => act('revert_ticket', { p_ticket_id: last.id }, '操作を戻す')}>
                直前の操作を戻す({last.status === 'done' ? '相談中に戻す' : '待機中に戻す'})
              </button>
            )}
          </div>
        </section>
      )}

      <h3 className="section">相談の履歴</h3>
      {history.length === 0 && <Empty>まだ相談先に並んでいません</Empty>}
      <ol className="timeline">
        {history.map((t) => (
          <li key={t.id} className={t.status}>
            <strong>{deskName(t.deskId)}</strong>{' '}
            <Badge kind={t.status === 'serving' ? 'serve' : t.status === 'waiting' ? 'wait' : t.status === 'away' ? 'warn' : t.status === 'done' ? 'done' : 'off'}>{TICKET_LABEL[t.status]}</Badge>
            <small>
              並んだ時刻 {hhmm(t.queuedAt)}
              {t.startedAt && ` / 開始 ${hhmm(t.startedAt)}`}
              {t.endedAt && t.status === 'done' && ` / 終了 ${hhmm(t.endedAt)}(${minutesBetween(t.startedAt, t.endedAt)}分)`}
            </small>
            {t.status === 'serving' && <Elapsed startedAt={t.startedAt} nowMs={nowMs} />}
            {(t.status === 'done' || t.status === 'serving') && (() => {
              const c = consultMap(snap?.consults).get(t.id);
              return (
                <div className="line">
                  <span className={`grow consult-line ${c ? '' : 'none'}`}>
                    相談内容: {c ? `${topicNames(c.topics, snap?.topics ?? []) || '—'}${c.note ? ` / ${c.note}` : ''}` : '未記録'}
                  </span>
                  {canRecord && <button className="btn small" onClick={() => setRecord(t.id)}>{c ? '修正' : '記録'}</button>}
                </div>
              );
            })()}
          </li>
        ))}
        {visitor.status === 'left' && <li className="done"><strong>帰宅</strong></li>}
      </ol>
      {sheet && <NextSheet visitorId={id} onClose={() => setSheet(false)} />}
      {record && <ConsultSheet ticketId={record} onClose={() => setRecord(null)} />}
      {away && current?.status === 'waiting' && <AwaySheet ticketId={current.id} visitorId={id} deskName={deskName(current.deskId)} onClose={() => setAway(false)} />}
      {move && current && <NextSheet visitorId={id} moveTicketId={current.id} fromDeskId={current.deskId} onClose={() => setMove(false)} />}
    </>
  );
}

function EditForm({ visitorId, wishes, onDone }: { visitorId: string; wishes: number[]; onDone(): void }) {
  const { act, snap } = useStore();
  const [w, setW] = useState(wishes);
  const toggle = (d: number) => setW((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]));
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      const r = await act('update_visitor', { p_visitor_id: visitorId, p_wishes: w }, '情報修正');
      if (r !== false) onDone();
    }}>
      <fieldset>
        <legend>希望の相談先</legend>
        <div className="chips-row">
          {(snap?.desks ?? []).filter((d) => d.active || w.includes(d.id)).map((d) => (
            <button type="button" key={d.id} className={`chip cat-chip cat-${d.category} ${w.includes(d.id) ? 'on' : ''}`}
              aria-pressed={w.includes(d.id)} onClick={() => toggle(d.id)}>{d.name}</button>
          ))}
        </div>
      </fieldset>
      <div className="actions"><button className="btn primary">保存</button><button type="button" className="btn ghost" onClick={onDone}>キャンセル</button></div>
    </form>
  );
}
