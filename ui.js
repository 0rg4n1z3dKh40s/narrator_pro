// NARRATOR PRO: small helpers shared by every page (the menu, progress bars, time left).

// The menu: the same links on every page. The page marks its own link as the current one.
const ICON = {
  read: '<path d="M4 5h16M4 10h16M4 15h10M4 20h7"/>',
  books: '<path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13"/>',
  voices: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  saved: '<path d="M6 3h12v18l-6-4-6 4z"/>'
};
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export function menu(current) {
  const top = document.createElement('header'); top.className = 'top';
  top.innerHTML = `<a class="brand" href="./#read" aria-label="NARRATOR PRO home"><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--acc)"/><path d="M9 13v6M13 10v12M17 7v18M21 11v10M25 14v4" stroke="var(--on-acc)" stroke-width="2.4" stroke-linecap="round"/></svg><span>NARRATOR <b>PRO</b></span></a>
<nav class="tabs" aria-label="Main">${[['read', 'Read'], ['books', 'Books'], ['voices', 'Voices'], ['saved', 'Saved']].map(([k, t]) => `<a href="./#${k}" data-tab="${k}">${svg(ICON[k])}<span>${t}</span></a>`).join('')}</nav>
<a class="gear" href="./#settings" data-tab="settings" aria-label="Settings">${svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>')}</a>`;
  document.body.prepend(top);
  mark(current);
  return top;
}
export function mark(current) {
  for (const a of document.querySelectorAll('.top [data-tab]')) { if (a.dataset.tab === current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
}

// How long something will take, in plain words.
export function dur(s) {
  if (!isFinite(s)) return '';
  if (s < 10) return 'a few seconds';
  if (s < 55) return `${Math.round(s / 5) * 5} seconds`;
  if (s < 3570) { const m = Math.round(s / 60); return `${m} minute${m > 1 ? 's' : ''}`; }
  const h = Math.floor(s / 3600), m = Math.round((s - h * 3600) / 60);
  return `${h} hour${h > 1 ? 's' : ''}` + (m ? ` ${m} min` : '');
}

// Estimates the time left from how far a job has got. The estimate is smoothed so it doesn't jump
// around, and it counts down between updates. Returns seconds, or null while it's too early to tell.
export class Eta {
  constructor() { this.t0 = performance.now(); this.end = null; }
  update(frac) {
    const now = performance.now(), took = now - this.t0;
    if (frac >= 1) return 0;
    if (frac < 0.01 || took < 1500) return null;
    const end = now + took * (1 - frac) / frac;
    this.end = this.end === null ? end : this.end * 0.75 + end * 0.25;
    return Math.max(0, (this.end - now) / 1000);
  }
  text(frac) { const s = this.update(frac); return s === null ? '' : s < 1 ? 'almost done' : `about ${dur(s)} left`; }
}

// A progress bar (.prog with .track > i, and b for the label): fills it and shows "42% · about 1 minute left".
export function progress(el, frac, note = '') {
  el.hidden = false;
  const pct = Math.max(0, Math.min(100, Math.floor(frac * 100)));
  el.querySelector('i').style.width = pct + '%';
  el.querySelector('b').textContent = pct + '%' + (note ? ' · ' + note : '');
  el.setAttribute('role', 'progressbar'); el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', '100'); el.setAttribute('aria-valuenow', String(pct));
}

// Reading settings (font, size, spacing, highlight color, theme), kept in this browser.
export const LOOK = 'np-look';
export function look() { try { return JSON.parse(localStorage.getItem(LOOK) || '{}'); } catch (e) { return {}; } }
export function applyLook(l = look()) {
  const d = document.documentElement;
  for (const k of ['theme', 'font', 'hl', 'lh']) { if (l[k]) d.dataset[k] = l[k]; else delete d.dataset[k]; }
  d.style.setProperty('--size', (l.size || 18) + 'px');
}
export function saveLook(l) { try { localStorage.setItem(LOOK, JSON.stringify(l)); } catch (e) {} applyLook(l); }
