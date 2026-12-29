export const FIELDS = [
  { key: 'items', label: 'Vad som köpts', short: 'vad som köpts' },
  { key: 'date', label: 'Datum', short: 'datum' },
  { key: 'total', label: 'Kostnad inkl. moms (kr)', short: 'kostnad' },
  { key: 'vat', label: 'Moms (kr)', short: 'moms' },
  { key: 'company', label: 'Företag', short: 'företag' },
];
const DEFAULTS = { off: [], engine: 'free', apiKey: '', model: 'claude-sonnet-5-6', lastBackup: 0, skipInstall: false };
const KEY = 'kvittoappen.settings';
export const settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
export function saveSettings(change) { Object.assign(settings, change); localStorage.setItem(KEY, JSON.stringify(settings)); }
export const activeFields = () => FIELDS.filter(f => !settings.off.includes(f.key));
export const isEmpty = v => v === null || v === undefined || v === '';
export const missing = r => r.status !== 'done' ? [] : activeFields().filter(f => isEmpty(r[f.key]) && !(r.accepted || []).includes(f.key));
const on = k => !settings.off.includes(k);
// Rimlighetskontroll: fångar felläsningar som annars ser ifyllda ut.
export function doubts(r) {
  if (r.status !== 'done' || r.checked) return [];
  const out = [];
  if (on('vat') && on('total') && !isEmpty(r.vat) && !isEmpty(r.total) && Math.abs(r.vat) > Math.abs(r.total) * 0.2 + 1) out.push({ key: 'vat', text: 'Momsen är högre än 25 % av priset' });
  if (r.itemsOk === false && on('items') && !r.edited?.items && !isEmpty(r.items) && !isEmpty(r.total)) out.push({ key: 'items', text: 'Varorna summerar inte till totalen' });
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  if (on('date') && r.date && (r.date > tomorrow || r.date < '2000-01-01')) out.push({ key: 'date', text: 'Datumet ser fel ut' });
  return out;
}
export const needsLook = r => missing(r).length > 0 || doubts(r).length > 0;
export function parseNumber(s) {
  s = String(s).replace(/[\s\u00a0]|kr|sek/gi, '').replace(/[−–]/g, '-');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^-?\d*\.?\d+$/.test(s) ? Math.round(parseFloat(s) * 100) / 100 : NaN;
}
export const kr = n => new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' kr';
