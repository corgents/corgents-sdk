// Integration test: the full pipeline on a fixture Express app -> the actions
// that `corgents generate` writes to corgents/actions.json.

import { describe, it, expect } from 'vitest';
import { join } from 'path';
import { Parser } from '../src/core/Parser.js';
import { CorgentsJSONGenerator } from '../src/generators/CorgentsJSONGenerator.js';

const FIXTURE = join(__dirname, 'fixtures/express-app');

async function generateManifest() {
    const result = await new Parser(FIXTURE).parseWithStats();
    return { result, manifest: new CorgentsJSONGenerator().generate(result, 'fixture', '1.0.0') };
}

describe('Parser on a fixture Express app', () => {
    it('detects Express and every route, including a mounted router in another file', async () => {
        const { result } = await generateManifest();

        expect(result.frameworks.map((f) => f.name)).toEqual(['express']);
        expect(result.actions.map((a) => `${a.method} ${a.path}`).sort()).toEqual([
            'DELETE /api/users/:id',
            'GET /api/health',
            'GET /api/orders',
            'GET /api/users',
            'GET /api/users/:id',
            'POST /api/auth/login',
            'POST /api/orders/:orderId/cancel',
            'POST /api/users',
        ]);
        expect(result.statistics).toMatchObject({ total: 8, authenticated: 2, public: 6 });
    });

    it('produces the expected actions.json entries', async () => {
        const { manifest } = await generateManifest();
        const byId = Object.fromEntries(manifest.actions.map((a) => [a.id, a]));

        expect(manifest).toMatchObject({ name: 'fixture', version: '1.0.0' });
        expect(Object.keys(byId).sort()).toEqual([
            'auth_login_post',
            'health_get',
            'orders_cancel_post_by_orderId',
            'orders_get',
            'users_delete_by_id',
            'users_get',
            'users_get_by_id',
            'users_post',
        ]);

        // path params are required strings; body/query params come from destructuring
        expect(byId.users_get_by_id).toMatchObject({ method: 'GET', path: '/api/users/:id', params: { id: { type: 'string', required: true } } });
        expect(Object.keys(byId.users_get.params)).toEqual(['page', 'limit']);
        expect(Object.keys(byId.users_post.params)).toEqual(['name', 'email']);
        expect(Object.keys(byId.orders_cancel_post_by_orderId.params).sort()).toEqual(['orderId', 'reason']);
    });

    it('marks routes behind auth middleware as authenticated', async () => {
        const { result } = await generateManifest();
        const auth = (method: string, path: string) =>
            result.actions.find((a) => a.method === method && a.path === path)!.authentication;

        expect(auth('POST', '/api/users').required).toBe(true);
        expect(auth('DELETE', '/api/users/:id').required).toBe(true);
        expect(auth('POST', '/api/auth/login').required).toBe(false);
    });

    it('keeps user-edited descriptions when regenerating', async () => {
        const { result, manifest } = await generateManifest();
        manifest.actions[0].description = 'Edited by hand';
        const regenerated = new CorgentsJSONGenerator().generate(result, 'fixture', '1.0.0', manifest);

        expect(regenerated.actions.find((a) => a.id === manifest.actions[0].id)!.description).toBe('Edited by hand');
    });

    it('generates OpenAPI and MCP output from the same parse', async () => {
        const parser = new Parser(FIXTURE);
        const spec = await parser.generateOpenAPI('http://localhost:3000');
        expect(spec.openapi).toBe('3.0.3');
        expect(spec.paths['/api/users/{id}']).toBeDefined();

        const mcp = await new Parser(FIXTURE).generateMCP();
        expect(mcp.tools.map((t) => t.name)).toContain('users_get');
    });
});
