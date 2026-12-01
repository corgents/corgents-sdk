import { describe, it, expect } from 'vitest';
import express from 'express';
import { discoverExpressRoutes, routeActionId } from '../src/discovery';

describe('discoverExpressRoutes', () => {
    it('finds app routes, nested routers and guesses params from handler code', () => {
        const app = express();
        app.get('/api/users/:id', (req, res) => { res.json({ id: req.params.id }); });
        app.post('/api/users', (req, res) => {
            const { name, email: mail } = req.body;
            res.json({ name, mail, page: req.query.page });
        });
        const orders = express.Router();
        orders.get('/:orderId', (_req, res) => { res.end(); });
        app.use('/api/orders', orders);
        app.use('/corgents', express.Router().get('/health', (_req, res) => { res.end(); }));

        const routes = discoverExpressRoutes(app, ['/corgents']);

        expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual([
            'GET /api/users/:id',
            'POST /api/users',
            'GET /api/orders/:orderId',
        ]);
        expect(routes[0].params).toEqual({ id: expect.objectContaining({ type: 'string', required: true }) });
        expect(Object.keys(routes[1].params)).toEqual(['name', 'email', 'page']);
        expect(routes[1].tags).toEqual(['runtime-extracted', 'post', 'users']);
    });

    it('returns nothing for non-Express values', () => {
        expect(discoverExpressRoutes({})).toEqual([]);
        expect(discoverExpressRoutes(undefined)).toEqual([]);
    });
});

describe('routeActionId', () => {
    it('builds stable ids from method and path', () => {
        expect(routeActionId('GET', '/api/users/:id')).toBe('users_id_get');
        expect(routeActionId('POST', '/')).toBe('action_post');
    });
});
