import { useStore } from '../lib/store';
import { detailCsv, summarize, summaryCsv } from '../lib/consult';
import { CATEGORY_LABEL } from '../lib/format';
import { Empty } from './common';

/** CSV を Excel で文字化けせずに開けるよう、BOM 付き UTF-8 で保存させる */
function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

/** 相談内容の集計(相談分類別・相談先別)と CSV 出力 */
export function Summary() {
  const { snap, role } = useStore();
  if (!snap) return null;
  const topics = snap.topics ?? [];
  const s = summarize(snap.desks, topics, snap.tickets, snap.consults);
  const max = Math.max(1, ...s.byTopic.map((x) => x.count));
  const nameOf = new Map(topics.map((t) => [t.id, t.name]));
  const op = role === 'operator';

  return (
    <>
      <h2 className="page-title">相談内容の集計</h2>
      <section className="summary" aria-label="件数">
        <div><b>{s.done}</b><span>相談件数</span></div>
        <div><b>{s.recorded}</b><span>記録済み</span></div>
        <div className={s.unrecorded > 0 ? 'warn-link' : ''}><b>{s.unrecorded}</b><span>未記録</span></div>
      </section>
      <p className="hint">相談件数は相談を終えた件数(受付番号 × 相談先)。1回の相談で分類を複数選べるため、分類の合計は記録件数より多くなることがあります。</p>

      <h3 className="section">相談分類別</h3>
      {topics.length === 0 ? <Empty>相談分類が設定されていません(管理画面で追加)</Empty> : (
        <table className="sum-table" aria-label="相談分類別の件数">
          <thead><tr><th>相談分類</th><th className="num">件数</th><th className="num">割合</th></tr></thead>
          <tbody>
            {[...s.byTopic].sort((a, b) => b.count - a.count || a.topic.sort - b.topic.sort).map(({ topic, count }) => (
              <tr key={topic.id}>
                <td>{topic.name}{!topic.active && <small>(休止中)</small>}{count > 0 && <span className="bar" style={{ width: `${(count / max) * 100}%` }} />}</td>
                <td className="num">{count}</td>
                <td className="num">{s.recorded > 0 ? `${Math.round((count / s.recorded) * 100)}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="section">相談先別</h3>
      <div className="table-wrap">
        <table className="sum-table" aria-label="相談先別の件数">
          <thead><tr><th>相談先</th><th className="num">相談</th><th className="num">記録</th><th>多い相談分類</th></tr></thead>
          <tbody>
            {s.byDesk.map((d) => {
              const top = [...d.counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
              return (
                <tr key={d.desk.id} className={d.done + d.recorded === 0 ? 'zero' : ''}>
                  <td>{d.desk.name}<br /><small>{CATEGORY_LABEL[d.desk.category]}</small></td>
                  <td className="num">{d.done}</td>
                  <td className="num">{d.recorded}</td>
                  <td>{top.length === 0 ? '—' : top.map(([id, n]) => `${nameOf.get(id) ?? ''} ${n}`).join('、')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {op && (
        <>
          <h3 className="section">CSV で保存(Excel で開けます)</h3>
          <div className="actions">
            <button className="btn" onClick={() => download(`相談内容_集計_${today()}.csv`, summaryCsv(s, topics))}>集計表(相談先 × 分類)</button>
            <button className="btn" onClick={() => download(`相談内容_明細_${today()}.csv`,
              detailCsv(snap.desks, topics, snap.visitors, snap.tickets, snap.consults))}>明細(1相談 = 1行)</button>
          </div>
          <p className="hint">相談会終了後の「全データを削除」で、相談内容の記録も消えます。必要な集計は削除の前に保存してください。</p>
        </>
      )}
    </>
  );
}
