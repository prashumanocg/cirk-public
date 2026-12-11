// Server-side shape check for synchronized progress (state version 10).
// The browser owns educational evidence, so this cannot prove learning; it keeps
// stored JSON well-typed and bounded so a crafted request cannot plant data that
// breaks admin queries, inflates storage or smuggles structures into other code.
// It must accept every state the client can produce (cleanState + runtime edits);
// tests/progress-schema.test.mjs checks real client states against it.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const INDEX = /^\d{1,3}$/;
const ACTIVITY = /^([A-Z0-9]{2,5}):(lesson|task|task2|practice|debug|revision|project)(?::(\d{4}-\d{2}-\d{2}))?$/;
const POISON = new Set(['__proto__', 'constructor', 'prototype']);
// Compiler error categories: src/learning.js DIAG_KEYS (tests/progress-schema.test.mjs keeps them equal).
const DIAG = new Set(['missing-main', 'undefined-symbol', 'implicit-function', 'undeclared', 'missing-semicolon', 'missing-header', 'type-mismatch', 'syntax', 'other']);

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const int = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const str = (v, max) => typeof v === 'string' && v.length <= max;
const bool = v => typeof v === 'boolean';

// Validate a map: bounded size, key pattern, value check. Keys are own enumerable string keys.
function map(v, max, keyOk, valueOk) {
  if (!isObj(v)) return false;
  const keys = Object.keys(v);
  if (keys.length > max) return false;
  return keys.every(k => !POISON.has(k) && keyOk(k) && valueOk(v[k], k));
}
const list = (v, max, itemOk) => Array.isArray(v) && v.length <= max && v.every(itemOk);

// Known fields are typed exactly. A few unknown primitive fields are tolerated so a
// harmless runtime flag never blocks a student's save; nested unknowns are not.
function shape(v, fields, extras = 8) {
  if (!isObj(v)) return false;
  let unknown = 0;
  for (const [k, value] of Object.entries(v)) {
    if (POISON.has(k)) return false;
    const check = fields[k];
    if (check) { if (!check(value)) return false; continue; }
    if (++unknown > extras || k.length > 40) return false;
    if (!(value === null || bool(value) || (typeof value === 'number' && Number.isFinite(value)) || str(value, 200))) return false;
  }
  return true;
}

const record = v => shape(v, {
  attempts: x => int(x, 1e6), last: x => str(x, 5000), status: x => str(x, 20), revealed: bool,
  lastReview: x => shape(x, {last: y => str(y, 1500), status: y => str(y, 20)}, 0)
});
const records = v => map(v, 800, k => /^\d{1,3}(:alt|:fresh|:reason)?$/.test(k), record);
const firsts = v => map(v, 400, k => INDEX.test(k), bool);
const indexes = (v, max) => list(v, max, x => int(x, 999));

// V6.5.1 recovery: day each question's answer was shown in a corrective review.
const seenDates = (v, max) => map(v, max, k => INDEX.test(k), y => str(y, 10) && DATE.test(y));

const lessonProgress = v => shape(v, {
  step: x => int(x, 3), started: bool, completed: bool, mastered: bool, quiz: bool, coding: bool,
  remedial: bool, legacy: bool, attempts: x => int(x, 1e6), variant: x => int(x, 999),
  score: x => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100,
  correct: x => indexes(x, 400), first: firsts, taskPasses: x => list(x, 2, y => y === 0 || y === 1),
  recoveryStage: x => int(x, 3), records, exhausted: x => str(x, 10) && DATE.test(x),
  seen: x => seenDates(x, 400), assisted: x => indexes(x, 400)
});

const runs = v => shape(v, {
  pass: x => int(x, 1e6), wrong: x => int(x, 1e6), compile: x => int(x, 1e6), link: x => int(x, 1e6),
  runtime: x => int(x, 1e6), timeout: x => int(x, 1e6),
  diag: x => map(x, 20, k => DIAG.has(k), y => int(y, 1e6))
}, 0);

const draft = v => shape(v, {
  code: x => str(x, 200000), input: x => str(x, 30000), output: x => str(x, 30000),
  attempted: bool, compared: bool, review: bool, certified: bool,
  method: x => str(x, 20), reason: x => str(x, 5000), primaryExit: x => str(x, 2),
  milestones: x => indexes(x, 64),
  caseReports: x => map(x, 64, k => INDEX.test(k), r => shape(r, {output: y => str(y, 30000), exit: y => str(y, 2), checked: bool}, 0)),
  browserHistory: x => shape(x, {toolchain: y => str(y, 80), revision: y => int(y, 1e4), cases: y => int(y, 1e3), date: y => str(y, 10) && DATE.test(y)}, 0),
  runs, assisted: x => str(x, 10) && DATE.test(x)
});

const mistakeEntry = v => shape(v, {
  question: x => str(x, 2000), answer: x => str(x, 2000), explanation: x => str(x, 5000),
  count: x => int(x, 1e6), resolved: bool, date: x => str(x, 10) && DATE.test(x)
});
const mistake = v => shape(v, {
  question: x => str(x, 2000), answer: x => str(x, 2000), explanation: x => str(x, 5000),
  count: x => int(x, 1e6), resolved: bool, date: x => str(x, 10) && DATE.test(x),
  entries: x => map(x, 400, k => INDEX.test(k), mistakeEntry)
});

const review = v => shape(v, {
  correct: x => indexes(x, 64), variant: x => int(x, 999), attempts: x => int(x, 1e6), first: firsts,
  remedial: bool, recoveryStage: x => int(x, 3), records, targets: x => indexes(x, 400),
  exhausted: x => str(x, 10) && DATE.test(x), seen: x => seenDates(x, 64), assisted: x => indexes(x, 64)
});

const conflict = v => shape(v, {
  key: x => str(x, 120) && /^(?:lab:)?[A-Z0-9]{2,5}:[\w.-]{1,80}$/.test(x), kind: x => x === 'draft' || x === 'note', value: x => str(x, 200000),
  at: x => str(x, 40), source: x => str(x, 20)
}, 0);

export function validateProgress(x, allowed) {
  if (!isObj(x) || x.version !== 10) return false;
  let size;
  try { size = Buffer.byteLength(JSON.stringify(x)); } catch { return false; }
  if (size > 2800000) return false;

  const lessons = new Set(allowed.lessons), projects = new Set(allowed.projects);
  const lessonId = k => lessons.has(k);
  const activity = k => {
    const m = ACTIVITY.exec(k);
    return !!m && (m[2] === 'project' ? projects.has(m[1]) : lessons.has(m[1]));
  };
  const sectionKey = k => /^[A-Z0-9]{2,5}:[a-zA-Z0-9-]{1,100}$/.test(k) && lessons.has(k.split(':')[0]);
  const dayKey = k => DATE.test(k);

  const ui = v => shape(v, {
    sections: s => map(s, 200, lessonId, y => str(y, 100)),
    read: s => map(s, 200, lessonId, y => list(y, 100, z => str(z, 100))),
    manual: s => map(s, 200, lessonId, bool),
    bookmarks: s => map(s, 1000, sectionKey, y => y === true),
    notes: s => map(s, 1000, sectionKey, y => str(y, 12000)),
    units: s => map(s, 200, k => /^[A-Za-z0-9_-]{1,40}$/.test(k), bool),
    groups: s => map(s, 200, lessonId, g => map(g, 8, k => /^\d$/.test(k), bool)),
    lab: s => map(s, 64, k => /^[A-Z0-9]{2,5}:[\w.-]{1,80}$/.test(k) && lessons.has(k.split(':')[0]), y => str(y, 200000)),
    current: s => s === null || lessonId(s),
    sidebar: bool, outline: bool,
    conflicts: s => list(s, 20, conflict)
  }, 4);

  const top = {
    version: () => true,
    xp: v => int(v, 1e7),
    last: v => v === null || lessonId(v),
    route: v => typeof v === 'string' && /^[a-z]{1,20}$/.test(v),
    prefs: v => map(v, 20, k => /^[a-zA-Z]{1,30}$/.test(k), bool),
    lesson: v => map(v, 400, lessonId, lessonProgress),
    maintenance: v => map(v, 2000, k => /^[A-Z0-9]{2,5}:\d{4}-\d{2}-\d{2}$/.test(k) && lessons.has(k.split(':')[0]), lessonProgress),
    done: v => map(v, 6000, activity, d => shape(d, {date: y => str(y, 10) && DATE.test(y), mode: y => str(y, 80)}, 0) && typeof d.date === 'string' && typeof d.mode === 'string'),
    drafts: v => map(v, 1200, activity, draft),
    mistakes: v => map(v, 400, lessonId, mistake),
    days: v => map(v, 4000, dayKey, d => shape(d, {lesson: y => list(y, 400, activity), practice: y => list(y, 400, activity), debug: y => list(y, 400, activity), revision: y => list(y, 400, activity)}, 0)),
    reviews: v => map(v, 3000, k => activity(k) && k.split(':')[1] === 'revision', review),
    ui
  };
  for (const k of ['lesson', 'done', 'drafts', 'mistakes', 'days', 'prefs', 'ui', 'reviews', 'maintenance']) if (!isObj(x[k])) return false;
  for (const [k, v] of Object.entries(x)) {
    if (POISON.has(k) || !top[k] || !top[k](v)) return false;
  }
  return true;
}
