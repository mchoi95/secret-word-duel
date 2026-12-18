// Your private list of word ideas: add, edit, delete.
import { h, toast, confirmSheet, cleanWord, fill } from '../dom.js';
import { api } from '../api.js';
import { app, refresh, partnerName, applyState } from '../app.js';
import { topBar, miniTiles } from '../ui.js';
import { MIN_LEN, MAX_LEN } from '../config.js';
import { sfx } from '../sound.js';

export function ideasView() {
  let editing = null;   // idea id being edited, or 'new'
  const el = h('main', { class: 'screen ideas' });

  function form(idea) {
    const word = h('input', { class: 'input word-input sm', value: idea?.word || '', maxlength: 12, placeholder: 'WORD', autocapitalize: 'characters', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Word' });
    const note = h('input', { class: 'input', value: idea?.note || '', maxlength: 120, placeholder: 'Hint or note (optional)', 'aria-label': 'Hint or note' });
    word.addEventListener('input', () => { word.value = cleanWord(word.value); });
    const save = async () => {
      const w = cleanWord(word.value);
      if (w.length < MIN_LEN || w.length > MAX_LEN) return toast(`Words need ${MIN_LEN}–${MAX_LEN} letters`, { kind: 'warn' });
      try {
        const saved = await api.saveIdea(app.gameId, app.token, idea?.id ?? null, w, note.value);
        // Show it immediately, then confirm with the server.
        const list = app.state.ideas.filter(i => i.id !== saved.id);
        app.state.ideas = [saved, ...list];
        editing = null;
        sfx.pop();
        applyState(app.state);
        refresh();
      } catch (e) { toast(e.message, { kind: 'warn' }); }
    };
    note.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    word.addEventListener('keydown', e => { if (e.key === 'Enter') note.focus(); });
    setTimeout(() => word.focus(), 50);
    return h('div', { class: 'idea-form card' },
      word, note,
      h('div', { class: 'row gap' },
        h('button', { class: 'btn ghost', onclick: () => { editing = null; render(); } }, 'Cancel'),
        h('button', { class: 'btn primary', onclick: save }, idea ? 'Save' : 'Add idea')));
  }

  async function del(idea) {
    const ok = await confirmSheet({ emoji: '🗑️', title: `Delete ${idea.word}?`, yes: 'Delete', no: 'Keep it' });
    if (!ok) return;
    try {
      await api.deleteIdea(app.gameId, app.token, idea.id);
      app.state.ideas = app.state.ideas.filter(i => i.id !== idea.id);
      applyState(app.state);
      refresh();
    } catch (e) { toast(e.message, { kind: 'warn' }); }
  }

  function item(idea) {
    if (editing === idea.id) return h('li', null, form(idea));
    return h('li', { class: 'idea' + (idea.used_at ? ' used' : '') },
      h('div', { class: 'idea-main' },
        miniTiles(idea.word, { cls: 'sm' }),
        idea.note ? h('p', { class: 'idea-note small' }, idea.note) : null,
        idea.used_at ? h('span', { class: 'used-tag' }, 'sent ✓') : null),
      h('div', { class: 'idea-actions' },
        h('button', { class: 'icon-btn sm', 'aria-label': `Edit ${idea.word}`, onclick: () => { editing = idea.id; render(); } }, '✏️'),
        h('button', { class: 'icon-btn sm', 'aria-label': `Delete ${idea.word}`, onclick: () => del(idea) }, '🗑️')));
  }

  function render() {
    const ideas = app.state?.ideas || [];
    const fresh = ideas.filter(i => !i.used_at);
    const used = ideas.filter(i => i.used_at);
    fill(el, 
      topBar('My word ideas'),
      h('p', { class: 'muted small center-text' }, `🔒 Private: only you can see this list, never ${partnerName()}.`),
      editing === 'new' ? form(null) : h('button', { class: 'btn primary', onclick: () => { editing = 'new'; render(); } }, '+ Add a word idea'),
      fresh.length ? h('ul', { class: 'idea-list' }, fresh.map(item))
        : editing !== 'new' ? h('p', { class: 'empty' }, 'Nothing here yet. Jot down words whenever they pop into your head ✨') : null,
      used.length ? h('h3', { class: 'section-title' }, 'Already sent') : null,
      used.length ? h('ul', { class: 'idea-list' }, used.map(item)) : null);
  }

  render();
  return { el, onState: () => { if (!editing) render(); } };
}
