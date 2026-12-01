// services/notes.js
// All notes business logic. Both the REST routes (app.js) and the Corgents
// actions (corgents/actions/notes.js) call these functions, so the agent can
// do exactly what the UI can do, with the same validation and ownership checks.
//
// Every write emits a `change` event for the owning user; app.js streams those
// to the browser so the UI updates live when the agent edits a note.
const path = require('path');
const { randomUUID } = require('crypto');
const { EventEmitter } = require('events');
const { createStore } = require('../lib/store');

const store = createStore(process.env.NOTES_FILE || path.join(__dirname, '..', 'data', 'notes.json'));
const events = new EventEmitter();
events.setMaxListeners(0);

const LIMITS = { title: 200, body: 50_000, tags: 20, tag: 40 };

class NotFoundError extends Error {
    constructor(id) {
        super(`Note ${id} not found.`);
        this.status = 404;
    }
}

class ValidationError extends Error {
    constructor(message) {
        super(message);
        this.status = 400;
    }
}

// ─── Users ──────────────────────────────────────────────────────────────────

/** Find or create the user for an email; new users get a few welcome notes. */
function signIn(email) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new ValidationError('Enter a valid email address.');

    const existing = store.data.users.find((u) => u.email === normalized);
    if (existing) return existing;

    return store.write((data) => {
        const user = { id: `u_${randomUUID().slice(0, 8)}`, email: normalized, createdAt: now() };
        data.users.push(user);
        for (const seed of welcomeNotes()) data.notes.push(buildNote(user.id, seed));
        return user;
    });
}

// ─── Notes ──────────────────────────────────────────────────────────────────

/**
 * List a user's notes, pinned first, then most recently updated.
 * Options: `query` (matches title, body and tags), `tag`, `archived` (default false), `limit`.
 */
function listNotes(userId, { query, tag, archived = false, limit } = {}) {
    const q = query ? String(query).trim().toLowerCase() : '';
    const t = tag ? normalizeTag(tag) : '';

    const notes = store.data.notes
        .filter((n) => n.ownerId === userId)
        .filter((n) => archived === 'all' || n.archived === Boolean(archived))
        .filter((n) => !t || n.tags.includes(t))
        .filter((n) => !q || `${n.title}\n${n.body}\n${n.tags.join(' ')}`.toLowerCase().includes(q))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

    return limit ? notes.slice(0, limit) : notes;
}

function getNote(userId, id) {
    const note = store.data.notes.find((n) => n.id === id && n.ownerId === userId);
    if (!note) throw new NotFoundError(id);
    return note;
}

function createNote(userId, fields = {}) {
    const note = buildNote(userId, validate(fields, { partial: false }));
    store.write((data) => data.notes.push(note));
    emit(userId, 'created', note);
    return note;
}

/** Update any of: title, body, tags, pinned, archived. */
function updateNote(userId, id, fields = {}) {
    const note = getNote(userId, id);
    const changes = validate(fields, { partial: true });
    store.write(() => Object.assign(note, changes, { updatedAt: now() }));
    emit(userId, 'updated', note);
    return note;
}

/** Append text to the end of a note's body, on a new line. */
function appendToNote(userId, id, text) {
    const note = getNote(userId, id);
    const addition = String(text || '').trim();
    if (!addition) throw new ValidationError('Nothing to append.');
    const body = note.body ? `${note.body.replace(/\s+$/, '')}\n${addition}` : addition;
    return updateNote(userId, id, { body });
}

function deleteNote(userId, id) {
    const note = getNote(userId, id);
    store.write((data) => data.notes.splice(data.notes.indexOf(note), 1));
    emit(userId, 'deleted', { id });
    return { id, deleted: true };
}

/** Every tag the user has used on a non-archived note, with counts. */
function listTags(userId) {
    const counts = new Map();
    for (const note of listNotes(userId)) {
        for (const tag of note.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Subscribe to a user's note changes. Returns an unsubscribe function. */
function onChange(userId, listener) {
    const channel = `change:${userId}`;
    events.on(channel, listener);
    return () => events.off(channel, listener);
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function buildNote(ownerId, { title = '', body = '', tags = [], pinned = false }) {
    const ts = now();
    return { id: `n_${randomUUID().slice(0, 8)}`, ownerId, title, body, tags, pinned, archived: false, createdAt: ts, updatedAt: ts };
}

function validate(fields, { partial }) {
    const out = {};
    if ('title' in fields || !partial) out.title = cleanString(fields.title, 'title', LIMITS.title);
    if ('body' in fields || !partial) out.body = cleanString(fields.body, 'body', LIMITS.body, { trim: false });
    if ('tags' in fields || !partial) out.tags = cleanTags(fields.tags);
    if ('pinned' in fields || !partial) out.pinned = Boolean(fields.pinned);
    if ('archived' in fields) out.archived = Boolean(fields.archived);

    if (!partial && !out.title && !out.body.trim()) throw new ValidationError('A note needs a title or some text.');
    return out;
}

function cleanString(value, name, max, { trim = true } = {}) {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') throw new ValidationError(`${name} must be text.`);
    const s = trim ? value.trim() : value;
    if (s.length > max) throw new ValidationError(`${name} is too long (max ${max} characters).`);
    return s;
}

function cleanTags(value) {
    if (value === undefined || value === null || value === '') return [];
    const list = Array.isArray(value) ? value : parseTagString(String(value));
    const tags = [...new Set(list.map(normalizeTag).filter(Boolean))];
    if (tags.length > LIMITS.tags) throw new ValidationError(`A note can have at most ${LIMITS.tags} tags.`);
    return tags;
}

/** "work, ideas" from the UI, or '["work","ideas"]' when a model sends the array as a JSON string. */
function parseTagString(value) {
    const trimmed = value.trim();
    if (trimmed.startsWith('[')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) return parsed.map(String);
        } catch {
            // not JSON: fall back to splitting on commas below
        }
    }
    return trimmed.split(',');
}

function normalizeTag(tag) {
    return String(tag).trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-').slice(0, LIMITS.tag);
}

function emit(userId, type, note) {
    events.emit(`change:${userId}`, { type, note });
}

function now() {
    return new Date().toISOString();
}

function welcomeNotes() {
    return [
        {
            title: 'Welcome to Notes',
            body: 'Write here and it saves automatically.\n\n- Pin important notes to keep them on top\n- Add tags (comma separated) and filter by them in the sidebar\n- Archive notes you are done with\n\nOpen the chat bubble and try: "Summarise my notes tagged work" or "Add buy oat milk to my shopping list".',
            tags: ['getting-started'],
            pinned: true,
        },
        {
            title: 'Shopping list',
            body: '- Coffee beans\n- Bread\n- Tomatoes',
            tags: ['personal'],
        },
        {
            title: 'Q3 planning',
            body: 'Goals:\n1. Ship the public API\n2. Halve onboarding time\n\nOpen question: do we hire before or after the launch?',
            tags: ['work', 'planning'],
        },
    ];
}

module.exports = {
    NotFoundError,
    ValidationError,
    signIn,
    listNotes,
    getNote,
    createNote,
    updateNote,
    appendToNote,
    deleteNote,
    listTags,
    onChange,
};
