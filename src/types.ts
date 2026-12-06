export type Task = {
  id: string;
  title: string;
  area: string;
  priority: '重要' | '普通';
  due: string;
  done: boolean;
};
export type Habit = { id: string; name: string; days: string[] };
export type Expense = {
  id: string;
  title: string;
  amount: number;
  category: string;
  date: string;
  days: number;
};
export type Asset = {
  id: string;
  name: string;
  amount: number;
  stable: boolean;
};
export type Note = {
  id: string;
  title: string;
  body: string;
  kind: '想法' | '日记' | '阅读';
  updated: string;
};
export type Session = {
  id: string;
  date: string;
  seconds: number;
  taskId: string;
};
export type LifeEvent = { id: string; title: string; date: string };
export type State = {
  version: 1;
  settings: { name: string; monthlyBudget: number };
  tasks: Task[];
  habits: Habit[];
  expenses: Expense[];
  assets: Asset[];
  notes: Note[];
  sessions: Session[];
  events: LifeEvent[];
  timer: {
    duration: number;
    remaining: number;
    endAt: number | null;
    taskId: string;
  };
};
export type Page =
  | 'today'
  | 'tasks'
  | 'focus'
  | 'habits'
  | 'expenses'
  | 'assets'
  | 'freedom'
  | 'notes'
  | 'settings';
