import { CATEGORY_LABEL, hhmm, minutesBetween, pad3 } from './format';
import type { Consult, Desk, Ticket, Topic, Visitor } from './types';

/** 自由記述の上限(DB の制約と同じ) */
export const NOTE_MAX = 100;

export const consultMap = (consults: Consult[] | undefined): Map<string, Consult> =>
  new Map((consults ?? []).map((c) => [c.ticketId, c]));

/** 記録の対象になる待ち札(相談中・相談済み) */
export const recordable = (t: Ticket) => t.status === 'done' || t.status === 'serving';

export interface DeskSummary {
  desk: Desk;
  /** 相談を終えた件数 */
  done: number;
  /** 相談内容を記録した件数(相談中の記録も含む) */
  recorded: number;
  /** 相談分類ごとの件数 */
  counts: Map<number, number>;
}

export interface Summary {
  done: number;
  recorded: number;
  /** 相談を終えたのに記録がない件数 */
  unrecorded: number;
  byTopic: Array<{ topic: Topic; count: number }>;
  byDesk: DeskSummary[];
}

/** 相談分類別・相談先別の件数。1回の相談で複数の分類を選べるので、分類の合計は記録件数より多くなりうる。 */
export function summarize(desks: Desk[], topics: Topic[], tickets: Ticket[], consults: Consult[] | undefined): Summary {
  const cm = consultMap(consults);
  const byDesk = new Map<number, DeskSummary>(desks.map((d) => [d.id, { desk: d, done: 0, recorded: 0, counts: new Map() }]));
  const topicCount = new Map<number, number>();
  let done = 0, recorded = 0, unrecorded = 0;
  for (const t of tickets) {
    if (!recordable(t)) continue;
    const ds = byDesk.get(t.deskId);
    const c = cm.get(t.id);
    if (t.status === 'done') {
      done++;
      if (ds) ds.done++;
      if (!c) unrecorded++;
    }
    if (!c) continue;
    recorded++;
    if (ds) ds.recorded++;
    for (const id of c.topics) {
      topicCount.set(id, (topicCount.get(id) ?? 0) + 1);
      if (ds) ds.counts.set(id, (ds.counts.get(id) ?? 0) + 1);
    }
  }
  return {
    done, recorded, unrecorded,
    byTopic: topics.map((topic) => ({ topic, count: topicCount.get(topic.id) ?? 0 })),
    // 休止中で実績もない相談先(今回は参加しない機関)は集計に出さない
    byDesk: [...byDesk.values()].filter((d) => d.desk.active || d.done + d.recorded > 0),
  };
}

export interface BoothStats {
  /** 受付した人数(相談中 + 相談済み。同じ人が2回来ても1人) */
  received: number;
  /** 相談を終えた人数(同じ人が2回来ても1人) */
  finishedPeople: number;
  /** 相談を終えた件数と、そのうち内容が未記録の件数 */
  done: number;
  unrecorded: number;
  /** 相談時間(分)。終えた相談が1件もなければ null */
  avgMinutes: number | null;
  maxMinutes: number | null;
  totalMinutes: number;
  recorded: number;
  /** 件数の多い順。0件の分類は含めない */
  byTopic: Array<{ topic: Topic; count: number }>;
}

/** 1つの相談先(ブース)だけの集計。ほかの相談先の待ち札は数えない。 */
export function boothStats(deskId: number, topics: Topic[], tickets: Ticket[], consults: Consult[] | undefined): BoothStats {
  const cm = consultMap(consults);
  const mine = tickets.filter((t) => t.deskId === deskId && recordable(t));
  const done = mine.filter((t) => t.status === 'done');
  const mins = done.map((t) => minutesBetween(t.startedAt, t.endedAt)).filter((m): m is number => m !== null);
  const total = mins.reduce((a, b) => a + b, 0);
  const recorded = mine.flatMap((t) => cm.get(t.id) ?? []);
  return {
    received: new Set(mine.map((t) => t.visitorId)).size,
    finishedPeople: new Set(done.map((t) => t.visitorId)).size,
    done: done.length,
    unrecorded: done.filter((t) => !cm.has(t.id)).length,
    avgMinutes: mins.length ? Math.round(total / mins.length) : null,
    maxMinutes: mins.length ? Math.max(...mins) : null,
    totalMinutes: total,
    recorded: recorded.length,
    byTopic: topics
      .map((topic) => ({ topic, count: recorded.filter((c) => c.topics.includes(topic.id)).length }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count || a.topic.sort - b.topic.sort),
  };
}

/** 選んだ分類名を「、」でつなぐ(表示用) */
export function topicNames(ids: number[], topics: Topic[]): string {
  const names = new Map(topics.map((t) => [t.id, t.name]));
  return ids.map((id) => names.get(id) ?? `分類${id}`).join('、');
}

const cell = (v: string | number | null | undefined): string => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: Array<Array<string | number | null | undefined>>): string =>
  rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

/** 明細: 1行 = 1回の相談(受付番号 × 相談先)。分類ごとに 1/0 の列を持つので、表計算ソフトでそのまま集計できる。 */
export function detailCsv(desks: Desk[], topics: Topic[], visitors: Visitor[], tickets: Ticket[], consults: Consult[] | undefined): string {
  const cm = consultMap(consults);
  const dm = new Map(desks.map((d) => [d.id, d]));
  const vm = new Map(visitors.map((v) => [v.id, v]));
  const rows: Array<Array<string | number | null>> = [
    ['受付番号', '相談先', '区分', '状態', '開始', '終了', '所要分', '相談分類', ...topics.map((t) => t.name), '自由記述'],
  ];
  const list = tickets.filter(recordable).sort((a, b) =>
    (vm.get(a.visitorId)?.no ?? 0) - (vm.get(b.visitorId)?.no ?? 0) || Date.parse(a.startedAt ?? a.queuedAt) - Date.parse(b.startedAt ?? b.queuedAt));
  for (const t of list) {
    const d = dm.get(t.deskId);
    const v = vm.get(t.visitorId);
    const c = cm.get(t.id);
    const sel = c?.topics ?? [];
    rows.push([
      v ? pad3(v.no) : '', d?.name ?? '', d ? CATEGORY_LABEL[d.category] : '', t.status === 'done' ? '相談済み' : '相談中',
      hhmm(t.startedAt), t.status === 'done' ? hhmm(t.endedAt) : '', t.status === 'done' ? minutesBetween(t.startedAt, t.endedAt) : null,
      c ? topicNames(sel, topics) : '(未記録)', ...topics.map((tp) => (sel.includes(tp.id) ? 1 : 0)), c?.note ?? '',
    ]);
  }
  return toCsv(rows);
}

/** 集計: 1行 = 1相談先、列 = 相談分類の件数。最終行は合計。 */
export function summaryCsv(s: Summary, topics: Topic[]): string {
  const rows: Array<Array<string | number>> = [['相談先', '区分', '相談件数', '記録件数', ...topics.map((t) => t.name)]];
  for (const d of s.byDesk) {
    rows.push([d.desk.name, CATEGORY_LABEL[d.desk.category], d.done, d.recorded, ...topics.map((t) => d.counts.get(t.id) ?? 0)]);
  }
  rows.push(['合計', '', s.done, s.recorded, ...s.byTopic.map((x) => x.count)]);
  return toCsv(rows);
}
