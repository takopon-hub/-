export type Role = 'operator' | 'viewer';
export type TicketStatus = 'waiting' | 'serving' | 'done' | 'cancelled' | 'moved' | 'away';
/** public=公的機関等 / private=民間協会 / finance=金融機関 */
export type Category = 'public' | 'private' | 'finance';

export interface Desk {
  id: number;
  name: string;
  category: Category;
  booths: number;
  active: boolean;
  sort: number;
}

export interface Visitor {
  id: string;
  no: number;
  status: 'in' | 'left';
  /** 相談を希望する相談先(最初に並ぶ先を含む。あとから並んだ先も加わる) */
  wishes: number[];
  createdAt: string;
}

export interface Ticket {
  id: string;
  visitorId: string;
  deskId: number;
  status: TicketStatus;
  booth: number | null;
  /** 実際に並んだ時刻 */
  queuedAt: string;
  /** 行列内の順序(離席による入れ替えで変わる)。snapshot の配列はこの順に並んでいる */
  queueAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

/** 相談分類(住宅ローン、補助金など。管理画面で設定) */
export interface Topic {
  id: number;
  name: string;
  active: boolean;
  sort: number;
}

/** 1回の相談(待ち札)に付けた相談内容の記録 */
export interface Consult {
  ticketId: string;
  topics: number[];
  /** 短い自由記述(100文字まで。個人が特定できる内容は書かない) */
  note: string | null;
  updatedAt: string;
}

export interface Snapshot {
  role: Role;
  now: string;
  /** 相談ブースも相談内容を記録できるか */
  viewerCanRecord?: boolean;
  topics?: Topic[];
  consults?: Consult[];
  desks: Desk[];
  visitors: Visitor[];
  tickets: Ticket[];
}
