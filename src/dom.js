// Tiny DOM helpers — no framework needed for a game this size.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith('--')) el.style.setProperty(sk, String(sv)); else el.style[sk] = sv;
        }
      }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let toastTimer;
export function toast(msg, { kind = 'info', ms = 2600 } = {}) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(t); }
  t.className = 'toast show ' + kind;
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// A bottom sheet / modal. Resolves with whatever the content calls close() with.
export function sheet(build, { dismissable = true, className = '' } = {}) {
  return new Promise(resolve => {
    const backdrop = h('div', { class: 'sheet-backdrop' });
    const panel = h('div', { class: 'sheet ' + className, role: 'dialog', 'aria-modal': 'true' });
    const close = val => {
      backdrop.classList.add('closing');
      setTimeout(() => backdrop.remove(), 220);
      resolve(val);
    };
    if (dismissable) backdrop.addEventListener('click', e => { if (e.target === backdrop) close(undefined); });
    append(panel, [h('div', { class: 'sheet-grip' }), build(close)]);
    backdrop.append(panel);
    document.body.append(backdrop);
    requestAnimationFrame(() => backdrop.classList.add('open'));
    const f = panel.querySelector('[autofocus]');
    if (f) setTimeout(() => f.focus(), 250);
  });
}

export function confirmSheet({ title, body, yes = 'Yes', no = 'Never mind', emoji = '' }) {
  return sheet(close => h('div', { class: 'confirm' },
    emoji && h('div', { class: 'confirm-emoji' }, emoji),
    h('h3', null, title),
    body && h('p', null, body),
    h('div', { class: 'row gap' },
      h('button', { class: 'btn ghost', onclick: () => close(false) }, no),
      h('button', { class: 'btn primary', onclick: () => close(true) }, yes)),
  ));
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today, ${time}`;
  if (d.toDateString() === yest.toDateString()) return `Yesterday, ${time}`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }) + `, ${time}`;
}

// Letters only, uppercase, accents stripped ("Zoë" -> "ZOE").
export function cleanWord(s, max = 7) {
  return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, max);
}

// Like el.replaceChildren(), but skips null/false (replaceChildren would print "null").
export function fill(el, ...children) {
  el.replaceChildren();
  return append(el, children);
}
