// lib/auth.js
// Demo authentication: sign in with any email and the password "demo".
// Tokens are JWTs; the browser keeps one in localStorage.accessToken, which is
// also where the Corgents widget reads it from (see corgents/index.js).
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-secret';
const DEMO_PASSWORD = 'demo';

if (!process.env.JWT_SECRET) {
    console.warn('[notes] JWT_SECRET is not set; using an insecure development secret.');
}

class AuthError extends Error {
    constructor(message = 'You need to sign in.') {
        super(message);
        this.status = 401;
    }
}

function checkPassword(password) {
    return password === DEMO_PASSWORD;
}

function signToken(user) {
    return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}

/** Returns `{ id, email }` for a valid token, throws AuthError otherwise. */
function verifyToken(token) {
    if (!token || typeof token !== 'string') throw new AuthError();
    try {
        const payload = jwt.verify(token, JWT_SECRET);
        return { id: payload.sub, email: payload.email };
    } catch {
        throw new AuthError('Your session has expired. Sign in again.');
    }
}

/** Express middleware: sets req.user from `Authorization: Bearer <token>`. */
function requireAuth(req, res, next) {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    try {
        req.user = verifyToken(token);
        next();
    } catch (error) {
        res.status(401).json({ error: error.message });
    }
}

module.exports = { AuthError, checkPassword, signToken, verifyToken, requireAuth };
