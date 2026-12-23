import { useState } from 'react';
import { useStore, storage } from '../lib/store';
import { boardDesks, readyDesks, waitLabel, waitLevel, type DeskState } from '../lib/queue';
import { CATEGORY_LABEL, hhmm, minutesBetween, noLabel } from '../lib/format';
import { GuideCard } from './Guide';
import { consultMap, topicNames } from '../lib/consult';
import { Badge, CATEGORIES, CategoryTag, Elapsed, go } from './common';

const MY_KEY = 'soudan.myDesk';

export function Board() {
  const { deskStates: all, views, nowMs } = useStore();
  const deskStates = boardDesks(all);
  const [mine, setMine] = useState<number | null>(() => {
    const v = Number(storage.get(MY_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const toggle = (id: number) => {
    const next = mine === id ? null : id;
    setMine(next);
    if (next === null) storage.del(MY_KEY); else storage.set(MY_KEY, String(next));
  };

  const inside = views.filter((v) => v.visitor.status === 'in').length;
  const left = views.length - inside;
  const idle = views.filter((v) => v.idle).length;
  const ready = readyDesks(deskStates);
  const pinned = deskStates.find((s) => s.desk.id === mine);
  const card = (s: DeskState) => (
    <DeskCard key={s.desk.id} s={s} nowMs={nowMs} mine={s.desk.id === mine} onStar={() => toggle(s.desk.id)} />
  );

  return (
    <>
      {ready.length > 0 && (
        <section className="guide-box" aria-label="ご案内待ち">
          <h2 className="guide-title">⚠ ご案内待ち {ready.length}件(ブースが空いています)</h2>
          {ready.map((s) => <GuideCard key={s.desk.id} s={s} link />)}
        </section>
      )}

      <Legend />

      {pinned && (
        <section aria-label="自分の相談先">
          <h2 className="group-title mine-title">★ 自分の相談先</h2>
          <div className="grid">{card(pinned)}</div>
        </section>
      )}

      {CATEGORIES.map((c) => {
        const list = deskStates.filter((s) => s.desk.category === c && s.desk.id !== mine);
        if (list.length === 0) return null;
        return (
          <section key={c} aria-label={CATEGORY_LABEL[c]}>
            <h2 className={`group-title cat-${c}`}>{CATEGORY_LABEL[c]}</h2>
            <div className="grid">{list.map(card)}</div>
          </section>
        );
      })}
      <section className="summary" aria-label="会場の状況">
        <div><b>{inside}</b><span>会場内</span></div>
        <div><b>{left}</b><span>帰宅</span></div>
        <div><b>{views.length}</b><span>受付累計</span></div>
        {idle > 0 && (
          <a href="#/visitors/idle" className="warn-link"><b>{idle}</b><span>行き先未決定</span></a>
        )}
      </section>
      <p className="hint center">★を押すと、自分の相談先を先頭に固定できます(この端末だけの設定)。</p>
    </>
  );
}

/** 待ち人数による色分けの凡例 */
function Legend() {
  return (
    <p className="legend" aria-label="色の凡例">
      <span className="lg lv1">1人待ち</span>
      <span className="lg lv2">2人</span>
      <span className="lg lv3">3人</span>
      <span className="lg lv4">4人</span>
      <span className="lg lv5">5人以上</span>
    </p>
  );
}

function DeskCard({ s, nowMs, mine, onStar }: { s: DeskState; nowMs: number; mine: boolean; onStar(): void }) {
  const ready = s.desk.active && s.waiting.length > 0 && s.serving.length < s.desk.booths;
  const { snap } = useStore();
  const vname = (id: string) => snap?.visitors.find((v) => v.id === id);
  const consults = consultMap(snap?.consults);
  const n = s.waiting.length;
  const lv = waitLevel(n);
  return (
    <article className={`card desk lv${lv} ${ready ? 'ready' : ''} cat-bar cat-${s.desk.category} ${s.desk.active ? '' : 'off'} ${mine ? 'mine' : ''}`}>
      <header>
        <button className="star" aria-pressed={mine} aria-label={`${s.desk.name}を先頭に固定`} onClick={onStar}>{mine ? '★' : '☆'}</button>
        <h3 onClick={() => go(`desk/${s.desk.id}`)}>{s.desk.name}</h3>
        {mine && <CategoryTag category={s.desk.category} />}
        {!s.desk.active && <Badge kind="off">休止中</Badge>}
        <div className="count" onClick={() => go(`desk/${s.desk.id}`)}>
          <b className={n > 0 ? 'nz' : ''}>{n}</b><span>人待ち</span>
        </div>
      </header>
      <div className="desk-body" onClick={() => go(`desk/${s.desk.id}`)}>
        <p className="desk-meta">
          <em>{n === 0 && s.serving.length < s.desk.booths ? 'すぐご案内' : `目安 ${waitLabel(s.newArrivalWait)}`}</em>
          {s.away.length > 0 && <span className="away-note">離席中 {s.away.length}人</span>}
        </p>
        {s.serving.length > 0 && (
          <ul className="serving">
            {s.serving.map((t) => {
              const v = vname(t.visitorId);
              return (
                <li key={t.id}>
                  <Badge kind="serve">相談中</Badge> <span className="who">{noLabel(v)}</span>
                  <Elapsed startedAt={t.startedAt} nowMs={nowMs} />
                </li>
              );
            })}
          </ul>
        )}
        {n > 0 && (
          <ol className="chips">
            {s.waiting.slice(0, 6).map((w) => {
              const v = vname(w.ticket.visitorId);
              return <li key={w.ticket.id}>{noLabel(v)}</li>;
            })}
            {n > 6 && <li className="more">ほか{n - 6}人</li>}
          </ol>
        )}
      </div>
      <details className="record">
        <summary>相談実績 {s.done.length}件{s.done.length > 0 && ` / 平均${Math.round(s.avg)}分`}</summary>
        {s.done.length === 0 ? <p className="hint">まだ相談を終えた方はいません</p> : (
          <ol reversed>
            {s.done.map((t) => {
              const v = vname(t.visitorId);
              const m = minutesBetween(t.startedAt, t.endedAt);
              const c = consults.get(t.id);
              return (
                <li key={t.id}>{noLabel(v)}{m !== null && <small> {m}分({hhmm(t.endedAt)}終了)</small>}
                  <span className={`consult-line ${c ? '' : 'none'}`}>{c ? topicNames(c.topics, snap?.topics ?? []) || '記録あり' : '相談内容 未記録'}</span>
                </li>
              );
            })}
          </ol>
        )}
      </details>
    </article>
  );
}
