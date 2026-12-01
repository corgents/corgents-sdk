import { describe, it, expect } from 'vitest';
import { join } from 'path';
import { ExpressAnalyzer } from '../src/analyzers/javascript/ExpressAnalyzer.js';

const APP = join(__dirname, 'fixtures/express-app/app.js');

describe('ExpressAnalyzer', () => {
    it('extracts routes declared on the app', async () => {
        const routes = await new ExpressAnalyzer(APP).analyze();
        const keys = routes.map((r) => `${r.method} ${r.path}`);

        expect(keys).toContain('GET /api/health');
        expect(keys).toContain('GET /api/users/:id');
        expect(keys).toContain('DELETE /api/users/:id');
    });

    it('extracts path, query and body parameters', async () => {
        const routes = await new ExpressAnalyzer(APP).analyze();
        const find = (method: string, path: string) => routes.find((r) => r.method === method && r.path === path)!;

        expect(find('GET', '/api/users/:id').parameters.path).toEqual({ id: expect.objectContaining({ type: 'string', required: true }) });
        expect(Object.keys(find('GET', '/api/users').parameters.query!)).toEqual(['page', 'limit']);
        expect(Object.keys(find('POST', '/api/users').parameters.body!)).toEqual(['name', 'email']);
    });

    it('records route middleware', async () => {
        const routes = await new ExpressAnalyzer(APP).analyze();
        const find = (method: string, path: string) => routes.find((r) => r.method === method && r.path === path)!;

        expect(find('POST', '/api/users').middlewares).toContain('authMiddleware');
        expect(find('POST', '/api/auth/login').middlewares).toEqual([]);
    });
});
