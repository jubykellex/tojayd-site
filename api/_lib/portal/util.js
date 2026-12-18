// Small shared helpers for the portal modules: typed HTTP errors, validation, number/date handling.
'use strict';

class HttpError extends Error {
  constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra || {}; }
}
const bad = (code, extra) => new HttpError(400, code, extra);

const DAY = 864e5;
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const toUtc = s => new Date(s + 'T00:00:00Z');
const nightsBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY);
const daysBetween = nightsBetween;
// DATE columns may come back as Date objects or strings depending on the driver.
const ds = v => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? null : String(v).slice(0, 10));
const num = v => (v == null ? null : Number(v));
const str = (v, max = 300) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, max);
const int = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const hasText = v => typeof v === 'string' && v.trim().length > 0;
const isPgCode = (e, code) => !!e && (e.code === code || (e.sourceError && e.sourceError.code === code));
// A missing table/schema means the portal migration has not been applied on this database.
const isMissingTable = e => isPgCode(e, '42P01') || isPgCode(e, '3F000');

module.exports = { HttpError, bad, DAY, isDate, toUtc, nightsBetween, daysBetween, ds, num, str, int, hasText, isPgCode, isMissingTable };
