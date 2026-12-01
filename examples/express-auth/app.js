// examples/express-auth
// A plain Express API with JWT-protected routes and no Corgents yet. Add it yourself: see README.md.
// The page stores the JWT in localStorage.accessToken (see public/index.html).
require('dotenv').config();
const path = require('path');
const express = require('express');
const jwt = require('jsonwebtoken');
const { orders } = require('./data');
const corgents = require('./corgents');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-secret';

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

corgents.attach(app); // mounts /corgents/*, then app.listen() as usual

function requireAuth(req, res, next) {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    try {
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch {
        res.status(401).json({ error: 'Unauthorized' });
    }
}

app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;
    if (!email || password !== 'demo') return res.status(401).json({ error: 'Use any email with password "demo"' });

    const token = jwt.sign({ email }, JWT_SECRET, { expiresIn: '1h' });
    res.json({ token });
});

app.get('/api/profile', requireAuth, (req, res) => {
    res.json({ email: req.user.email });
});

app.get('/api/orders', requireAuth, (req, res) => {
    const { status } = req.query;
    const mine = orders.filter((o) => o.owner === req.user.email || o.owner === '*');
    res.json({ orders: status ? mine.filter((o) => o.status === status) : mine });
});

app.post('/api/orders/:orderId/cancel', requireAuth, (req, res) => {
    const order = orders.find((o) => o.id === req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    order.status = 'cancelled';
    res.json(order);
});

const PORT = process.env.PORT || 4001;
app.listen(PORT, () => console.log(`App: http://localhost:${PORT}`));
