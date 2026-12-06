import { useState } from 'react';
import { useStore } from '../lib/store';
import { NOTE_MAX, consultMap } from '../lib/consult';
import { noLabel } from '../lib/format';
import { Sheet } from './common';

interface Props {
  ticketId: string;
  onClose: () => void;
  /** 終了直後の流れで使うとき: 閉じるボタンの文言(例「記録せず次へ」) */
  skipLabel?: string;
}

/**
 * 相談内容の記録。相談分類をタップで複数選び、必要なら短い自由記述を添える。
 * 個人が特定できる内容(氏名・住所・電話番号など)は書かないよう注意書きを出す。
 */
export function ConsultSheet({ ticketId, onClose, skipLabel }: Props) {
  const { snap, act } = useStore();
  const ticket = snap?.tickets.find((t) => t.id === ticketId);
  const existing = consultMap(snap?.consults).get(ticketId);
  const [sel, setSel] = useState<number[]>(existing?.topics ?? []);
  const [note, setNote] = useState(existing?.note ?? '');
  const [busy, setBusy] = useState(false);
  if (!snap || !ticket) return null;
  const visitor = snap.visitors.find((v) => v.id === ticket.visitorId);
  const desk = snap.desks.find((d) => d.id === ticket.deskId);
  const topics = (snap.topics ?? []).filter((t) => t.active || sel.includes(t.id));
  const toggle = (id: number) => setSel((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const empty = sel.length === 0 && !note.trim();

  async function save() {
    setBusy(true);
    const r = await act('save_consult', { p_ticket_id: ticketId, p_topics: sel, p_note: note.trim() || null },
      `${noLabel(visitor)} の相談内容を記録`);
    setBusy(false);
    if (r !== false) onClose();
  }

  return (
    <Sheet title={`${noLabel(visitor)} 相談内容の記録`} onClose={onClose}>
      <p className="hint">{desk?.name}での相談内容を選んでください(複数可)。あとから集計に使います。</p>
      <div className="form consult-form">
        <fieldset>
          <legend>相談分類</legend>
          <div className="chips-row">
            {topics.map((t) => (
              <button type="button" key={t.id} className={`chip ${sel.includes(t.id) ? 'on' : ''}`}
                aria-pressed={sel.includes(t.id)} data-topic={t.name} onClick={() => toggle(t.id)}>
                {sel.includes(t.id) ? '✓ ' : ''}{t.name}
              </button>
            ))}
          </div>
        </fieldset>
        <label htmlFor="consult-note">補足メモ(任意・{NOTE_MAX}文字まで)</label>
        <p className="caution" role="note">
          ⚠ 氏名・住所・電話番号・勤務先など、個人が特定できる内容は書かないでください。相談の要点だけを短く。
        </p>
        <textarea id="consult-note" rows={2} maxLength={NOTE_MAX} value={note}
          placeholder="例: 返済期間の延長を希望" onChange={(e) => setNote(e.target.value)} />
        <p className="hint right">{note.length}/{NOTE_MAX}</p>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || (empty && !existing)} onClick={save}>
          {existing && empty ? '記録を消す' : '記録する'}
        </button>
        <button className="btn ghost" onClick={onClose}>{skipLabel ?? 'やめる'}</button>
      </div>
    </Sheet>
  );
}
