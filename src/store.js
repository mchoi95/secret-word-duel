// localStorage wrapper that never throws (private browsing, full storage, ...).
const P = 'swd:';
export const store = {
  get(k, fallback = null) {
    try { const v = localStorage.getItem(P + k); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(P + k); } catch {} },
};

export const seatKey = g => `seat:${g}`;          // { seat, token }
export const guessDraftKey = (g, roundId) => `draft:guess:${g}:${roundId}`;
export const setDraftKey = g => `draft:set:${g}`;
