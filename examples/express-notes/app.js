// examples/express-notes
// A multi-user notes app with Corgents fully wired in:
//   - REST API under /api (used by the page in public/)
//   - hand-written Corgents actions in corgents/actions/notes.js that call the
//     same service layer, acting as the signed-in user
//   - a server-sent event stream so the page updates live when the agent edits notes
require('dotenv').config();
const path = require('path');
const express = require('express');
const Notes = require('./services/notes');
const { checkPassword, signToken, verifyToken, requireAuth } = require('./lib/auth');
const corgents = require('./corgents');

const app = express();
app.use(express.json({ limit: '200kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ─── Auth ───────────────────────────────────────────────────────────────────

app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!checkPassword(password)) return res.status(401).json({ error: 'Use any email with the password "demo".' });
    const user = Notes.signIn(email);
    res.json({ token: signToken(user), user: { id: user.id, email: user.email } });
});

app.get('/api/me', requireAuth, (req, res) => res.json({ user: req.user }));

// ─── Notes ──────────────────────────────────────────────────────────────────

app.get('/api/notes', requireAuth, (req, res) => {
    const { q, tag, archived } = req.query;
    const notes = Notes.listNotes(req.user.id, { query: q, tag, archived: archived === 'true' });
    res.json({ notes, total: notes.length });
});

app.get('/api/notes/:id', requireAuth, (req, res) => {
    res.json(Notes.getNote(req.user.id, req.params.id));
});

app.post('/api/notes', requireAuth, (req, res) => {
    res.status(201).json(Notes.createNote(req.user.id, req.body));
});

app.patch('/api/notes/:id', requireAuth, (req, res) => {
    res.json(Notes.updateNote(req.user.id, req.params.id, req.body));
});

app.delete('/api/notes/:id', requireAuth, (req, res) => {
    res.json(Notes.deleteNote(req.user.id, req.params.id));
});

app.get('/api/tags', requireAuth, (req, res) => {
    res.json({ tags: Notes.listTags(req.user.id) });
});

// Live updates. EventSource cannot send headers, so the token comes in the
// query string; fine for a demo, prefer a cookie or a short-lived ticket in production.
app.get('/api/events', (req, res) => {
    let user;
    try {
        user = verifyToken(String(req.query.token || ''));
    } catch (error) {
        return res.status(401).json({ error: error.message });
    }

    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': connected\n\n');

    const unsubscribe = Notes.onChange(user.id, (event) => res.write(`data: ${JSON.stringify(event)}\n\n`));
    const keepAlive = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
        clearInterval(keepAlive);
        unsubscribe();
    });
});

// ─── Corgents ───────────────────────────────────────────────────────────────

corgents.attach(app); // mounts /corgents/* (widget, chat, execute callback)

// ─── Errors ─────────────────────────────────────────────────────────────────

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use((error, req, res, _next) => {
    const status = error.status || error.statusCode || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : error.message });
});

const PORT = process.env.PORT || 4002;
app.listen(PORT, () => console.log(`Notes: http://localhost:${PORT}`));
