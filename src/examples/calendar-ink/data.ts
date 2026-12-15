// The weeks on screen. All people and events are made up. The first week is 14–18 December 2026 (Monday the 14th is
// today, 10:24 AM); the brush paints the first week of January 2027; the lens is Thursday 17 December.
import { CAL, type AllDay, type Ev, type Grid } from './kit';

const C = CAL;
export const DAYNAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

// ---------- 14–18 December 2026 ----------
export const DAYS1: [string, number][] = [['MON', 14], ['TUE', 15], ['WED', 16], ['THU', 17], ['FRI', 18]];
export const NOW1 = 10.4;
export const WEEK1: Ev[] = [
  { d: 0, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 0, s: 10, e: 11, c: C.work, t: 'Q1 roadmap', time: '10:00', people: ['AK', 'SJ', 'JD'] },
  { d: 0, s: 12.5, e: 13.5, c: C.personal, t: 'Lunch with Leo', time: '12:30' },
  { d: 0, s: 14, e: 15, c: C.team, t: 'Design crit', time: '2:00', people: ['NR', 'AK'] },
  { d: 0, s: 16, e: 16.5, c: C.work, t: '1:1 · Sam', time: '4:00', icon: 'video' },
  { d: 1, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 1, s: 10.5, e: 11.5, c: C.work, t: 'Hiring loop', time: '10:30', people: ['JD', 'SJ'] },
  { d: 1, s: 12, e: 13, c: C.personal, t: 'Lunch with Ana', time: '12:00' },
  { d: 1, s: 15, e: 16, c: C.work, t: 'Vendor call', time: '3:00', icon: 'video' },
  { d: 1, s: 17, e: 18, c: C.health, t: 'Run club', time: '5:00' },
  { d: 2, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 2, s: 11, e: 12, c: C.work, t: 'Planning', time: '11:00', people: ['AK', 'NR', 'SJ'] },
  { d: 2, s: 12, e: 12.75, c: C.personal, t: 'Lunch', time: '12:00' },
  { d: 2, s: 13, e: 14.5, c: C.work, t: 'Jordan interview', time: '1:00', people: ['JD'] },
  { d: 2, s: 16.5, e: 17.5, c: C.health, t: 'Dentist', time: '4:30' },
  { d: 3, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 3, s: 10, e: 10.75, c: C.team, t: 'Product sync', time: '10:00' },
  { d: 3, s: 13.5, e: 14.5, c: C.work, t: 'Budget review', time: '1:30', people: ['AK', 'LO'] },
  { d: 3, s: 15.5, e: 16, c: C.work, t: 'Follow-up', time: '3:30', icon: 'video' },
  { d: 4, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 4, s: 11, e: 12, c: C.team, t: 'Demo prep', time: '11:00' },
  { d: 4, s: 14, e: 17, c: C.work, t: 'Focus: Q1 plan', time: '2:00', focus: true },
].map((e) => ({ ...e, past: e.d === 0 && e.e <= NOW1 }));
export const ALLDAY1: AllDay[] = [{ d: 1, title: 'Payday', c: C.family }, { d: 3, n: 2, title: 'Mom visits', c: C.health }];
export const G1: Grid = { y0: 214, ph: 59, h0: 9, h1: 18 };

// the times offered to Mina: each is held on the calendar until she picks one
export type Hold = { d: number; s: number; e: number; pick?: boolean };
export const HOLDS: Hold[] = [{ d: 1, s: 13, e: 14 }, { d: 2, s: 15, e: 16 }, { d: 3, s: 14.5, e: 15.5, pick: true }];

// ---------- 4–8 January 2027 ----------
export const DAYS2: [string, number][] = [['MON', 4], ['TUE', 5], ['WED', 6], ['THU', 7], ['FRI', 8]];
export const G2: Grid = { y0: 186, ph: 80, h0: 6, h1: 13 };
export const WEEK2: Ev[] = [
  { d: 0, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 0, s: 10, e: 11, c: C.work, t: 'Q1 kickoff', time: '10:00', people: ['AK', 'SJ', 'NR'] },
  { d: 0, s: 12, e: 13, c: C.personal, t: 'Lunch with Leo', time: '12:00' },
  { d: 1, s: 8.25, e: 8.75, c: C.family, t: 'Daycare drop-off', time: '8:15', one: true },
  { d: 1, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 1, s: 10.5, e: 11.5, c: C.work, t: 'Hiring loop', time: '10:30', people: ['JD', 'SJ'] },
  { d: 2, s: 6.5, e: 9.5, c: C.travel, t: 'Flight to Denver', time: 'SFO → DEN' },
  { d: 2, s: 11, e: 12, c: C.work, t: 'Site visit', time: '11:00' },
  { d: 3, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 3, s: 10, e: 10.75, c: C.team, t: 'Product sync', time: '10:00' },
  { d: 3, s: 11.5, e: 12.5, c: C.team, t: 'Lunch & learn', time: '11:30', people: ['NR', 'LO'] },
  { d: 4, s: 8, e: 8.5, c: C.personal, t: 'Breakfast with Leo', time: '8:00', one: true },
  { d: 4, s: 9, e: 9.5, c: C.team, t: 'Standup', time: '9:00', icon: 'video' },
  { d: 4, s: 11, e: 12, c: C.team, t: 'Demo prep', time: '11:00' },
];
/** the brushes: name, length shown, colour, hours */
export type Brush = { n: string; d: string; c: string; h: number };
export const BRUSHES: Brush[] = [
  { n: 'Run', d: '45m', c: C.health, h: 0.75 },
  { n: 'Read', d: '30m', c: C.read, h: 0.5 },
  { n: 'Deep work', d: '2h', c: C.work, h: 2 },
];

// ---------- Thursday 17 December 2026, one day ----------
export const DAYS7: [string, number][] = [['SUN', 13], ['MON', 14], ['TUE', 15], ['WED', 16], ['THU', 17], ['FRI', 18], ['SAT', 19]];
export const G3: Grid = { y0: 202, ph: 90, h0: 12, h1: 18 };
export const LX = 60;
export const DAYL: Ev[] = [
  { d: 0, s: 12, e: 13, c: C.team, t: 'Lunch & learn: Search', sub: 'Atrium · 3rd floor', people: ['NR', 'LO', 'AK'] },
  { d: 0, s: 13.5, e: 14.5, c: C.work, t: '1:1 · Sam', sub: '1:30 – 2:30 PM', icon: 'video', people: ['SJ'] },
  { d: 0, s: 14.5, e: 15, c: C.work, t: 'Call with Ana', sub: '2:30 – 3:00 PM', icon: 'video' },
  { d: 0, s: 16, e: 17, c: C.family, t: 'Piano · Noa', sub: 'Westside Music', icon: 'pin' },
  { d: 0, s: 17.25, e: 17.75, c: C.personal, t: 'Groceries', sub: '5:15 – 5:45 PM' },
];
/** the event that is dragged: Pick up Noa, 3:00–3:30 PM */
export const PICKUP = { s: 15, len: 0.5 };
