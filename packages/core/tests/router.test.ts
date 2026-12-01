import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { CorgentsRouter } from '../src/router';
import type { ActionContext } from '../src/types';

function appWithRouter() {
    const corgentsRouter = new CorgentsRouter({ baseUrl: 'http://app.test', retryEnabled: false, autoLoad: false });
    const handler = vi.fn(async (args: Record<string, unknown>, _context: ActionContext) => ({ received: args }));
    corgentsRouter.executor.registerAction({
        id: 'echo', description: 'Echo args', method: 'POST', path: '/execute/echo',
        params: { text: { type: 'string' } }, handler,
    });
    corgentsRouter.executor.registerAction({
        id: 'fail', description: '', method: 'POST', path: '/execute/fail', params: {},
        handler: () => { throw new Error('nope'); },
    });
    const app = express();
    app.use('/corgents', corgentsRouter.router);
    return { app, handler, corgentsRouter };
}

describe('CorgentsRouter', () => {
    it('GET /health reports status and action count', async () => {
        const res = await request(appWithRouter().app).get('/corgents/health');
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ status: 'ok', actions: 2 });
    });

    it('GET /actions lists actions without handlers', async () => {
        const res = await request(appWithRouter().app).get('/corgents/actions');
        expect(res.body.total).toBe(2);
        expect(res.body.actions[0]).toEqual({
            id: 'echo', description: 'Echo args', method: 'POST', path: '/execute/echo', params: { text: { type: 'string' } },
        });
    });

    it('POST /execute/:id runs the action with { params }', async () => {
        const { app, handler } = appWithRouter();
        const res = await request(app).post('/corgents/execute/echo').send({ params: { text: 'hi' }, sessionId: 's1' });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ actionId: 'echo', success: true, status: 200, data: { received: { text: 'hi' } } });
        expect(handler.mock.calls[0]![1].session).toEqual({ id: 's1', key: 's1' });
    });

    it('accepts flat arguments and strips metadata keys from them', async () => {
        const { app, handler } = appWithRouter();
        await request(app).post('/corgents/execute/echo')
            .send({ text: 'hi', sessionId: 's1', endUser: { id: 'u' }, clientHeaders: {}, clientQueryParams: {} });
        expect(handler.mock.calls[0][0]).toEqual({ text: 'hi' });
    });

    it('returns 404 for unknown actions and 502 when an action fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { app } = appWithRouter();

        const missing = await request(app).post('/corgents/execute/missing').send({});
        expect(missing.status).toBe(404);
        expect(missing.body).toEqual({ success: false, error: 'Action not found: "missing"' });

        const failed = await request(app).post('/corgents/execute/fail').send({});
        expect(failed.status).toBe(502);
        expect(failed.body).toMatchObject({ success: false, status: 500, error: 'nope' });
    });

    it('POST /execute runs a batch and GET /logs records executions', async () => {
        const { app } = appWithRouter();
        const batch = await request(app).post('/corgents/execute')
            .send({ actions: [{ actionId: 'echo', params: { text: 'a' } }, { actionId: 'missing' }] });
        expect(batch.body.summary).toEqual({ total: 2, succeeded: 1, failed: 1 });

        await request(app).post('/corgents/execute/echo').send({});
        const logs = await request(app).get('/corgents/logs');
        expect(logs.body.logs[0]).toMatchObject({ actionId: 'echo', status: 200, success: true });
    });
});
