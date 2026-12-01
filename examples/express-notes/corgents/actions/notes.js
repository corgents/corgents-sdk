// corgents/actions/notes.js
// Notes actions for the agent. Each handler verifies the end user's token and
// then calls the same service functions the REST API uses, so the agent can
// only ever see and change the signed-in user's own notes.
const Notes = require('../../services/notes');
const { verifyToken } = require('../../lib/auth');

/** The signed-in user for this chat session; throws if there is none. */
const currentUser = (context) => verifyToken(context.client.accessToken);

/** What the agent sees for a note in lists: enough to pick one, not the whole body. */
const summary = (note) => ({
    id: note.id,
    title: note.title || '(untitled)',
    preview: note.body.slice(0, 160),
    tags: note.tags,
    pinned: note.pinned,
    archived: note.archived,
    updatedAt: note.updatedAt,
});

const full = ({ ownerId, ...note }) => note;

const noteId = { type: 'string', required: true, description: 'Note id, e.g. "n_1a2b3c4d". Get it from list_notes or search_notes.' };
const tags = { type: 'array', items: { type: 'string' }, description: 'Tags, lowercase, without "#", e.g. ["work", "ideas"].' };

module.exports = function registerNoteActions(corgents) {
    corgents.action('list_notes', {
        description:
            "List the signed-in user's notes (pinned first, then most recently edited). Returns id, title, a short preview and tags for each. " +
            'Use get_note to read a full note.',
        params: {
            tag: { type: 'string', description: 'Only notes with this tag.' },
            archived: { type: 'boolean', description: 'List archived notes instead of active ones. Default false.' },
            limit: { type: 'number', description: 'Maximum number of notes to return. Default 25.' },
        },
        handler: async ({ tag, archived, limit = 25 }, context) => {
            const user = currentUser(context);
            const notes = Notes.listNotes(user.id, { tag, archived: Boolean(archived) });
            return { total: notes.length, notes: notes.slice(0, limit).map(summary) };
        },
    });

    corgents.action('search_notes', {
        description: "Search the signed-in user's notes by words in the title, text or tags. Also searches archived notes.",
        params: {
            query: { type: 'string', required: true, description: 'Words to look for, e.g. "oat milk".' },
        },
        handler: async ({ query }, context) => {
            const user = currentUser(context);
            const notes = Notes.listNotes(user.id, { query, archived: 'all', limit: 25 });
            return { total: notes.length, notes: notes.map(summary) };
        },
    });

    corgents.action('get_note', {
        description: 'Read one note in full, including its whole text. Use before summarising, rewriting or answering questions about a note.',
        params: { id: noteId },
        handler: async ({ id }, context) => full(Notes.getNote(currentUser(context).id, id)),
    });

    corgents.action('create_note', {
        description: 'Create a new note for the signed-in user. Returns the created note.',
        params: {
            title: { type: 'string', description: 'Short title. Write one if the user did not give one.' },
            body: { type: 'string', description: 'The note text. Markdown-style lists ("- item") are fine.' },
            tags,
            pinned: { type: 'boolean', description: 'Pin the note to the top. Default false.' },
        },
        handler: async (args, context) => full(Notes.createNote(currentUser(context).id, args)),
    });

    corgents.action('update_note', {
        description:
            'Change a note. Only the fields you pass are changed; `body` and `tags` replace the existing values entirely, ' +
            'so to add a line to a note use append_to_note instead. Also use this to pin, unpin, archive or restore a note.',
        params: {
            id: noteId,
            title: { type: 'string', description: 'New title.' },
            body: { type: 'string', description: 'New full text, replacing the old text.' },
            tags: { ...tags, description: 'New full list of tags, replacing the old ones.' },
            pinned: { type: 'boolean', description: 'true to pin, false to unpin.' },
            archived: { type: 'boolean', description: 'true to archive, false to restore.' },
        },
        handler: async ({ id, ...fields }, context) => full(Notes.updateNote(currentUser(context).id, id, fields)),
    });

    corgents.action('append_to_note', {
        description: 'Add text to the end of an existing note on a new line, e.g. add an item to a list. Keeps the rest of the note unchanged.',
        params: {
            id: noteId,
            text: { type: 'string', required: true, description: 'Text to add, e.g. "- Oat milk".' },
        },
        handler: async ({ id, text }, context) => full(Notes.appendToNote(currentUser(context).id, id, text)),
    });

    corgents.action('delete_note', {
        description:
            'Permanently delete a note. This cannot be undone: confirm with the user first, and suggest archiving instead if they may want it later.',
        params: { id: noteId },
        handler: async ({ id }, context) => Notes.deleteNote(currentUser(context).id, id),
    });

    corgents.action('list_tags', {
        description: "List the tags used on the signed-in user's active notes, with how many notes have each.",
        handler: async (_args, context) => ({ tags: Notes.listTags(currentUser(context).id) }),
    });
};
