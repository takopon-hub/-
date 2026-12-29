import { describe, expect, it } from 'vitest';
import { boothStats, detailCsv, summarize, summaryCsv, toCsv, topicNames } from './consult';
import type { Consult, Desk, Ticket, Topic, Visitor } from './types';

const desks: Desk[] = [
  { id: 1, name: '肥後銀行', category: 'finance', booths: 1, active: true, sort: 1 },
  { id: 2, name: '熊本弁護士会①', category: 'public', booths: 1, active: true, sort: 2 },
];
const topics: Topic[] = [
  { id: 10, name: '住宅ローン', active: true, sort: 1 },
  { id: 20, name: '補助金', active: true, sort: 2 },
  { id: 30, name: '法律', active: true, sort: 3 },
];
const visitors: Visitor[] = [
  { id: 'v1', no: 1, status: 'in', wishes: [], createdAt: '2026-12-06T00:00:00Z' },
  { id: 'v2', no: 2, status: 'in', wishes: [], createdAt: '2026-12-06T00:00:00Z' },
];
const tk = (id: string, visitorId: string, deskId: number, status: Ticket['status']): Ticket => ({
  id, visitorId, deskId, status, booth: 1, queuedAt: '2026-12-06T01:00:00Z', queueAt: '2026-12-06T01:00:00Z',
  startedAt: status === 'waiting' ? null : '2026-12-06T01:00:00Z', endedAt: status === 'done' ? '2026-12-06T01:25:00Z' : null,
});
const tickets = [tk('a', 'v1', 1, 'done'), tk('b', 'v1', 2, 'done'), tk('c', 'v2', 1, 'done'), tk('d', 'v2', 2, 'serving'), tk('e', 'v2', 1, 'cancelled')];
const consults: Consult[] = [
  { ticketId: 'a', topics: [10, 20], note: '返済期間, "延長"の相談', updatedAt: '' },
  { ticketId: 'b', topics: [30], note: null, updatedAt: '' },
  { ticketId: 'd', topics: [30], note: null, updatedAt: '' },
  { ticketId: 'e', topics: [10], note: null, updatedAt: '' },   // 取消の札の記録は数えない
];

describe('相談内容の集計', () => {
  const s = summarize(desks, topics, tickets, consults);
  it('相談件数・記録件数・未記録件数', () => {
    expect([s.done, s.recorded, s.unrecorded]).toEqual([3, 3, 1]);
  });
  it('分類別(1回の相談で複数選べる)', () => {
    expect(s.byTopic.map((x) => x.count)).toEqual([1, 1, 2]);
  });
  it('相談先別', () => {
    const bank = s.byDesk.find((d) => d.desk.id === 1)!;
    expect([bank.done, bank.recorded, bank.counts.get(10), bank.counts.get(30)]).toEqual([2, 1, 1, undefined]);
  });
  it('分類名をつなぐ', () => {
    expect(topicNames([10, 30], topics)).toBe('住宅ローン、法律');
  });
});

describe('CSV', () => {
  it('カンマ・引用符・改行をエスケープする', () => {
    expect(toCsv([['a,b', 'c"d', 'e\nf', 1, null]])).toBe('"a,b","c""d","e\nf",1,\r\n');
  });
  it('明細は相談中・相談済みの札を1行ずつ、分類を1/0の列で出す', () => {
    const lines = detailCsv(desks, topics, visitors, tickets, consults).trim().split('\r\n');
    expect(lines[0]).toBe('受付番号,相談先,区分,状態,開始,終了,所要分,相談分類,住宅ローン,補助金,法律,自由記述');
    expect(lines).toHaveLength(5);
    expect(lines[1]).toContain('001,肥後銀行,金融機関,相談済み');
    expect(lines[1]).toContain(',25,住宅ローン、補助金,1,1,0,"返済期間, ""延長""の相談"');
    expect(lines.some((l) => l.includes('(未記録)'))).toBe(true);
  });
  it('集計表は相談先ごとの行と合計行', () => {
    const lines = summaryCsv(summarize(desks, topics, tickets, consults), topics).trim().split('\r\n');
    expect(lines[1]).toBe('肥後銀行,金融機関,2,1,1,1,0');
    expect(lines.at(-1)).toBe('合計,,3,3,1,1,2');
  });
});

describe('自分のブースだけの集計', () => {
  it('ほかの相談先・取消の札は数えず、人数・時間・分類を出す', () => {
    const s = boothStats(1, topics, tickets, consults);
    expect([s.received, s.finishedPeople, s.done, s.unrecorded, s.recorded]).toEqual([2, 2, 2, 1, 1]);
    expect([s.avgMinutes, s.maxMinutes, s.totalMinutes]).toEqual([25, 25, 50]);
    expect(s.byTopic.map((x) => [x.topic.id, x.count])).toEqual([[10, 1], [20, 1]]);
  });
  it('相談中は受付した人に入れ、相談時間には入れない', () => {
    const s = boothStats(2, topics, tickets, consults);
    expect([s.received, s.finishedPeople, s.recorded, s.totalMinutes]).toEqual([2, 1, 2, 25]);
  });
  it('同じ人が2回相談しても人数は1人、実績がなければ平均は出さない', () => {
    const s = boothStats(1, topics, [tk('a', 'v1', 1, 'done'), tk('x', 'v1', 1, 'done')], []);
    expect([s.received, s.finishedPeople, s.done]).toEqual([1, 1, 2]);
    expect(boothStats(9, topics, tickets, consults).avgMinutes).toBeNull();
  });
});
