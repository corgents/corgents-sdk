// public/main.js
// The notes UI: plain JavaScript, no build step. Talks to /api, autosaves as you
// type, and listens on /api/events so changes made by the agent show up live.
(() => {
  const $ = (id) => document.getElementById(id);
  const SAVE_DELAY_MS = 600;

  const state = {
    token: localStorage.accessToken || null,
    notes: [],
    tags: [],
    filter: { q: '', tag: '', archived: false },
    current: null,   // the note open in the editor (null for an unsaved draft)
    draft: false,    // editor holds a new note that has not been saved yet
    dirty: false,
    saveTimer: null,
    saving: null,    // promise of the save in flight
    events: null,
  };

  // ─── API ──────────────────────────────────────────────────────────────────

  async function api(method, path, body) {
    const res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && state.token) {
      signOut();
      throw new Error(data.error || 'Signed out.');
    }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // ─── Auth ─────────────────────────────────────────────────────────────────

  $('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    $('login-error').textContent = '';
    const body = Object.fromEntries(new FormData(event.target));
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      state.token = data.token;
      localStorage.accessToken = data.token; // the Corgents widget reads it from here
      window.CorgentsWidget?.setClientContext?.({ accessToken: data.token });
      event.target.reset();
      start();
    } catch (error) {
      $('login-error').textContent = error.message || 'Could not sign in.';
    }
  });

  $('logout').addEventListener('click', signOut);

  function signOut() {
    state.token = null;
    localStorage.removeItem('accessToken');
    window.CorgentsWidget?.clearClientContext?.();
    window.CorgentsWidget?.clearHistory?.();
    state.events?.close();
    closeEditor();
    $('app-view').hidden = true;
    $('login-view').hidden = false;
  }

  async function start() {
    try {
      const { user } = await api('GET', '/api/me');
      $('user-email').textContent = user.email;
    } catch {
      return signOut();
    }
    $('login-view').hidden = true;
    $('app-view').hidden = false;
    await refresh();
    listen();
  }

  // ─── Data ─────────────────────────────────────────────────────────────────

  async function refresh() {
    const { q, tag, archived } = state.filter;
    const params = new URLSearchParams({ archived: String(archived) });
    if (q) params.set('q', q);
    if (tag) params.set('tag', tag);
    const [{ notes }, { tags }] = await Promise.all([api('GET', `/api/notes?${params}`), api('GET', '/api/tags')]);
    state.notes = notes;
    state.tags = tags;
    if (state.filter.tag && !tags.some((t) => t.name === state.filter.tag) && !archived) state.filter.tag = '';
    renderList();
    renderTags();
  }

  /** Live updates from the server, e.g. when the agent creates or edits a note. */
  function listen() {
    state.events?.close();
    state.events = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
    state.events.onmessage = async (message) => {
      const { type, note } = JSON.parse(message.data);
      const isOpen = state.current && note.id === state.current.id;
      // Our own saves come back as events too; only highlight changes made elsewhere.
      let external = !state.saving && !(isOpen && note.updatedAt === state.current.updatedAt);

      if (isOpen && type === 'deleted') {
        closeEditor();
        toast('This note was deleted.');
      } else if (isOpen && type === 'updated' && external) {
        if (state.dirty) {
          external = false; // keep the user's unsaved typing; their next save wins
        } else {
          state.current = note;
          fillEditor(note);
          toast('Note updated by the assistant.');
        }
      }
      await refresh();
      if (type !== 'deleted' && external) flash(note.id);
    };
  }

  // ─── Sidebar ──────────────────────────────────────────────────────────────

  function renderList() {
    const list = $('note-list');
    list.replaceChildren(...state.notes.map((note) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.dataset.id = note.id;
      if (state.current?.id === note.id) button.setAttribute('aria-current', 'true');

      const title = document.createElement('span');
      title.className = 'note-title';
      if (note.pinned) {
        const pin = document.createElement('span');
        pin.className = 'pin';
        pin.textContent = '●';
        pin.title = 'Pinned';
        title.append(pin);
      }
      title.append(note.title || 'Untitled');

      const preview = document.createElement('span');
      preview.className = 'note-preview';
      preview.textContent = note.body.replace(/\s+/g, ' ').trim() || 'No text';

      const date = document.createElement('span');
      date.className = 'note-date';
      date.textContent = formatDate(note.updatedAt) + (note.tags.length ? ` · ${note.tags.map((t) => `#${t}`).join(' ')}` : '');

      button.append(title, preview, date);
      button.addEventListener('click', () => openNote(note.id));
      li.append(button);
      return li;
    }));

    const empty = $('list-empty');
    empty.hidden = state.notes.length > 0;
    empty.textContent = state.filter.q || state.filter.tag
      ? 'No notes match.'
      : state.filter.archived ? 'Nothing archived.' : 'No notes yet.';
  }

  function renderTags() {
    $('tags').replaceChildren(...state.tags.map(({ name, count }) => {
      const button = document.createElement('button');
      button.className = 'tag';
      button.textContent = `#${name} ${count}`;
      button.setAttribute('aria-pressed', String(state.filter.tag === name));
      button.addEventListener('click', () => {
        state.filter.tag = state.filter.tag === name ? '' : name;
        refresh();
      });
      return button;
    }));
  }

  let searchTimer;
  $('search').addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filter.q = event.target.value.trim();
      refresh();
    }, 200);
  });

  for (const [id, archived] of [['show-active', false], ['show-archived', true]]) {
    $(id).addEventListener('click', () => {
      state.filter.archived = archived;
      $('show-active').setAttribute('aria-selected', String(!archived));
      $('show-archived').setAttribute('aria-selected', String(archived));
      refresh();
    });
  }

  // ─── Editor ───────────────────────────────────────────────────────────────

  async function openNote(id) {
    await flushSave();
    try {
      state.current = await api('GET', `/api/notes/${encodeURIComponent(id)}`);
    } catch (error) {
      return toast(error.message);
    }
    state.draft = false;
    fillEditor(state.current);
    showEditor();
    renderList();
  }

  async function newNote() {
    await flushSave();
    state.current = null;
    state.draft = true;
    fillEditor({ title: '', body: '', tags: [], pinned: false, archived: false });
    showEditor();
    renderList();
    $('title').focus();
  }

  function fillEditor(note) {
    $('title').value = note.title;
    $('note-tags').value = note.tags.join(', ');
    $('body').value = note.body;
    $('toggle-pin').textContent = note.pinned ? 'Unpin' : 'Pin';
    $('toggle-archive').textContent = note.archived ? 'Restore' : 'Archive';
    $('toggle-pin').disabled = $('toggle-archive').disabled = $('delete-note').disabled = !note.id;
    $('meta').textContent = note.id ? `Created ${formatDate(note.createdAt)} · Edited ${formatDate(note.updatedAt)}` : 'New note';
    $('save-status').textContent = '';
    state.dirty = false;
  }

  function showEditor() {
    $('editor-empty').hidden = true;
    $('editor-form').hidden = false;
    $('app-view').classList.add('editing');
  }

  function closeEditor() {
    clearTimeout(state.saveTimer);
    state.current = null;
    state.draft = false;
    state.dirty = false;
    $('editor-form').hidden = true;
    $('editor-empty').hidden = false;
    $('app-view').classList.remove('editing');
    renderList();
  }

  function readEditor() {
    return {
      title: $('title').value,
      body: $('body').value,
      tags: $('note-tags').value.split(',').map((t) => t.trim()).filter(Boolean),
    };
  }

  for (const id of ['title', 'note-tags', 'body']) {
    $(id).addEventListener('input', () => {
      state.dirty = true;
      $('save-status').textContent = 'Editing…';
      clearTimeout(state.saveTimer);
      state.saveTimer = setTimeout(save, SAVE_DELAY_MS);
    });
  }

  async function save() {
    clearTimeout(state.saveTimer);
    if (!state.dirty) return;
    if (state.saving) await state.saving;
    if (!state.dirty) return;

    const fields = readEditor();
    if (state.draft && !fields.title.trim() && !fields.body.trim()) return; // nothing to keep yet
    state.dirty = false;
    $('save-status').textContent = 'Saving…';

    state.saving = (state.draft
      ? api('POST', '/api/notes', fields)
      : api('PATCH', `/api/notes/${state.current.id}`, fields));
    try {
      const saved = await state.saving;
      const wasDraft = state.draft;
      state.current = saved;
      state.draft = false;
      $('save-status').textContent = 'Saved';
      $('meta').textContent = `Created ${formatDate(saved.createdAt)} · Edited ${formatDate(saved.updatedAt)}`;
      if (wasDraft) fillToolbar(saved);
    } catch (error) {
      state.dirty = true;
      $('save-status').textContent = `Not saved: ${error.message}`;
    } finally {
      state.saving = null;
    }
  }

  function fillToolbar(note) {
    $('toggle-pin').textContent = note.pinned ? 'Unpin' : 'Pin';
    $('toggle-archive').textContent = note.archived ? 'Restore' : 'Archive';
    $('toggle-pin').disabled = $('toggle-archive').disabled = $('delete-note').disabled = false;
  }

  /** Save any pending edits now (before switching notes or leaving). */
  async function flushSave() {
    if (state.dirty) await save();
    else if (state.saving) await state.saving;
  }

  async function patchCurrent(fields, message) {
    await flushSave();
    if (!state.current) return;
    try {
      state.current = await api('PATCH', `/api/notes/${state.current.id}`, fields);
      fillToolbar(state.current);
      if (message) toast(message);
    } catch (error) {
      toast(error.message);
    }
  }

  $('toggle-pin').addEventListener('click', () => patchCurrent({ pinned: !state.current?.pinned }));

  $('toggle-archive').addEventListener('click', async () => {
    const archived = !state.current?.archived;
    await patchCurrent({ archived }, archived ? 'Archived.' : 'Restored.');
    closeEditor();
  });

  $('delete-note').addEventListener('click', async () => {
    if (!state.current || !confirm(`Delete "${state.current.title || 'Untitled'}"? This cannot be undone.`)) return;
    clearTimeout(state.saveTimer);
    state.dirty = false;
    try {
      await api('DELETE', `/api/notes/${state.current.id}`);
      closeEditor();
      toast('Note deleted.');
    } catch (error) {
      toast(error.message);
    }
  });

  $('new-note').addEventListener('click', newNote);
  $('back').addEventListener('click', async () => {
    await flushSave();
    closeEditor();
  });
  $('editor-form').addEventListener('submit', (event) => event.preventDefault());

  // ─── Keyboard shortcuts ───────────────────────────────────────────────────

  document.addEventListener('keydown', (event) => {
    if ($('app-view').hidden) return;
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
    if (event.altKey && event.key.toLowerCase() === 'n') {
      event.preventDefault();
      newNote();
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      save();
    } else if (event.key === '/' && !typing) {
      event.preventDefault();
      $('search').focus();
    }
  });

  window.addEventListener('beforeunload', (event) => {
    if (state.dirty) {
      save();
      event.preventDefault();
    }
  });

  // ─── Helpers ──────────────────────────────────────────────────────────────

  function formatDate(iso) {
    const date = new Date(iso);
    const sameDay = date.toDateString() === new Date().toDateString();
    return sameDay
      ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
      : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }

  function flash(id) {
    const button = document.querySelector(`.note-list button[data-id="${CSS.escape(id)}"]`);
    if (!button) return;
    button.classList.remove('flash');
    void button.offsetWidth;
    button.classList.add('flash');
  }

  let toastTimer;
  function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2500);
  }

  // ─── Boot ─────────────────────────────────────────────────────────────────

  if (state.token) start();
  else $('login-view').hidden = false;
})();
