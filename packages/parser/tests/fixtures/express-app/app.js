// Fixture for parser tests: a small Express API with public and JWT-protected routes.
const express = require('express');
const jwt = require('jsonwebtoken');
const ordersRouter = require('./routes/orders');

const app = express();
app.use(express.json());

function authMiddleware(req, res, next) {
    const token = (req.headers.authorization || '').split(' ')[1];
    try {
        req.user = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch {
        res.status(401).json({ error: 'Unauthorized' });
    }
}

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;
    res.json({ token: jwt.sign({ email }, process.env.JWT_SECRET) });
});

app.get('/api/users', (req, res) => {
    const { page, limit } = req.query;
    res.json({ users: [], page, limit });
});

app.get('/api/users/:id', (req, res) => res.json({ id: req.params.id }));

app.post('/api/users', authMiddleware, (req, res) => {
    const { name, email } = req.body;
    res.status(201).json({ name, email });
});

app.delete('/api/users/:id', authMiddleware, (req, res) => res.status(204).end());

app.use('/api/orders', ordersRouter);

module.exports = app;
