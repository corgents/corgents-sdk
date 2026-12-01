// examples/express-basic
// A plain Express users API with no Corgents yet. Add it yourself: see README.md.
require('dotenv').config();
const express = require('express');

const app = express();
app.use(express.json());
app.use(express.static('public'));

// In-memory data store
let users = [
    { id: '1', name: 'Alice', email: 'alice@example.com' },
    { id: '2', name: 'Bob', email: 'bob@example.org' },
];

app.get('/api/users', (req, res) => {
    const { search } = req.query;
    const result = search ? users.filter((u) => u.name.toLowerCase().includes(String(search).toLowerCase())) : users;
    res.json({ users: result, total: result.length });
});

app.get('/api/users/:id', (req, res) => {
    const user = users.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
});

app.post('/api/users', (req, res) => {
    const { name, email } = req.body;
    if (!name || !email) return res.status(400).json({ error: 'name and email are required' });
    const user = { id: String(Date.now()), name, email };
    users.push(user);
    res.status(201).json(user);
});

app.delete('/api/users/:id', (req, res) => {
    const before = users.length;
    users = users.filter((u) => u.id !== req.params.id);
    if (users.length === before) return res.status(404).json({ error: 'User not found' });
    res.json({ deleted: req.params.id });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`App: http://localhost:${PORT}`));
