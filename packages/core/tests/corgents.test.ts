// End-to-end tests for the Corgents class against a fake Corgents Cloud.
// The key property: client-context values reach your routes, never the cloud.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Server } from 'http';
import { Corgents } from '../src/Corgents';
import { DEFAULT_SERVER_URL, resolveApiKey, resolveServerUrl } from '../src/cloud';

const CLOUD = 'http://cloud.test';
const realFetch = globalThis.fetch;

/** Stub fetch: requests to CLOUD are answered and recorded, everything else is real. */
function fakeCloud() {
    const calls: { url: string; method: string; body: any }[] = [];
    vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
        const url = String(input);
        if (!url.startsWith(CLOUD)) return realFetch(input, init);

        calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
        if (url.startsWith(`${CLOUD}/api/connect`)) {
            return Response.json({ project: { name: 'Demo', clientId: 'c1' }, syncedTools: 3 });
        }
        if (url.startsWith(`${CLOUD}/api/sdk/chat`)) {
            return new Response('data: {"content":"Hello"}\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
        }
        if (url.startsWith(`${CLOUD}/api/sdk/widget`)) return new Response('console.log("widget")');
        return new Response('not found', { status: 404 });
    });
    return calls;
}

function listen(app: express.Application): Promise<{ server: Server; base: string }> {
    return new Promise((resolve) => {
        const server = app.listen(0, () => {
            const { port } = server.address() as { port: number };
            resolve({ server, base: `http://localhost:${port}` });
        });
    });
}

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('Corgents: registering actions', () => {
    it('registers actions from the constructor and .action(), without exposing handlers', () => {
        const corgents = new Corgents({
            apiKey: 'k',
            actions: [{ id: 'ping', description: 'Ping', handler: () => 'pong' }],
        }).action('get_user', { description: 'Proxy', method: 'get', path: '/api/users/:id', tags: ['users'] });

        expect(corgents.listActions()).toEqual([
            { id: 'ping', description: 'Ping', method: 'POST', path: '/execute/ping', params: {} },
            { id: 'get_user', description: 'Proxy', method: 'GET', path: '/api/users/:id', params: {}, tags: ['users'] },
        ]);
    });

    it('rejects actions with neither a handler nor a path', () => {
        expect(() => new Corgents().action('x', { description: 'nothing to run' })).toThrow(/needs a handler/);
    });

    it('loads a manifest and warns (without throwing) when it is missing', () => {
        const dir = mkdtempSync(join(tmpdir(), 'corgents-'));
        const file = join(dir, 'actions.json');
        writeFileSync(file, JSON.stringify({ name: 'a', version: '1', actions: [{ id: 'users_get', description: 'List', method: 'GET', path: '/api/users', params: {} }] }));

        const corgents = new Corgents().loadActions(file).loadActions(join(dir, 'missing.json'));
        expect(corgents.listActions().map((a) => a.id)).toEqual(['users_get']);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('missing.json'));
    });
});

describe('Corgents: attach()', () => {
    it('mounts the router and discovers routes, skipping ones already loaded', async () => {
        const app = express();
        app.get('/api/users', (_req, res) => { res.json([]); });
        app.get('/api/health', (_req, res) => { res.json({}); });

        const corgents = new Corgents({ mountPath: '/ai' })
            .action('list_users', { description: 'List users', method: 'GET', path: '/api/users' })
            .attach(app);

        const res = await request(app).get('/ai/actions');
        expect(res.body.actions.map((a: { id: string }) => a.id)).toEqual(['list_users', 'health_get']);
        expect(corgents.listActions()).toHaveLength(2);
    });

    it('can turn route discovery off', async () => {
        const app = express();
        app.get('/api/health', (_req, res) => { res.json({}); });
        new Corgents({ discoverRoutes: false }).attach(app);
        expect((await request(app).get('/corgents/health')).body.actions).toBe(0);
    });

    it('refuses chat and widget requests without an API key', async () => {
        vi.stubEnv('CORGENTS_API_KEY', '');
        vi.stubEnv('CORGENTS_KEY', '');
        const app = express();
        new Corgents().attach(app);
        expect((await request(app).post('/corgents/chat').send({})).status).toBe(401);
        expect((await request(app).get('/corgents/widget.js')).status).toBe(401);
    });
});

describe('Corgents: end to end with a fake cloud', () => {
    it('keeps client-context values local while actions act as the end user', async () => {
        const cloudCalls = fakeCloud();
        const app = express();
        app.use(express.json());

        const corgents = new Corgents({
            apiKey: 'test-key',
            serverUrl: CLOUD,
            clientContext: {
                localStorageKeys: ['accessToken'],
                mapping: { accessToken: { target: 'header', name: 'Authorization', format: 'Bearer %s' } },
            },
        });
        app.use(corgents.contextMiddleware());
        app.post('/api/login', async (req, res) => {
            await req.corgents?.setClientContext({ accessToken: 'tok-from-login' });
            res.json({ viaCorgents: !!req.corgents });
        });
        app.get('/api/me', (req, res) => { res.json({ authorization: req.headers.authorization ?? null }); });
        corgents.attach(app);

        const { server, base } = await listen(app);
        try {
            // 1. On listen, the SDK registers with the cloud: metadata only.
            await vi.waitFor(() => expect(cloudCalls.some((c) => c.url.endsWith('/api/connect'))).toBe(true));
            const connect = cloudCalls.find((c) => c.url.endsWith('/api/connect'))!.body;
            expect(connect).toEqual({
                apiKey: 'test-key',
                serverUrl: `${base}/corgents`,
                actions: expect.arrayContaining([expect.objectContaining({ id: 'me_get', method: 'GET', path: '/api/me' })]),
                widgetConfig: {
                    clientContextKeys: ['accessToken'],
                    clientContext: { localStorageKeys: ['accessToken'], sessionStorageKeys: [] },
                },
            });

            // 2. A chat turn: the widget sends a token; the cloud receives only key names.
            const chat = await realFetch(`${base}/corgents/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    messages: [{ role: 'user', content: 'who am I?' }],
                    sessionId: 's1',
                    clientContext: { accessToken: 'tok-widget', undeclared: 'secret-value' },
                    endUser: { id: 'u1' },
                }),
            });
            expect(chat.headers.get('content-type')).toContain('text/event-stream');
            expect(await chat.text()).toContain('data: {"content":"Hello"}');

            const chatCall = cloudCalls.find((c) => c.url === `${CLOUD}/api/sdk/chat`)!;
            expect(chatCall.body).toEqual({
                apiKey: 'test-key',
                messages: [{ role: 'user', content: 'who am I?' }],
                sessionId: 's1',
                endUser: { id: 'u1' },
                clientContextKeys: ['accessToken'],
            });
            expect(JSON.stringify(cloudCalls)).not.toMatch(/tok-widget|secret-value/);

            // 3. The cloud's tool call carries only the session id; the SDK injects the token.
            const execute = (actionId: string, sessionId: string) => realFetch(`${base}/corgents/execute/${actionId}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ params: {}, sessionId }),
            }).then((r) => r.json());

            expect((await execute('me_get', 's1')).data).toEqual({ authorization: 'Bearer tok-widget' });

            // 4. A route called by the agent can set context for later calls (e.g. after login).
            expect((await execute('login_post', 's2')).data).toEqual({ viaCorgents: true });
            expect((await execute('me_get', 's2')).data).toEqual({ authorization: 'Bearer tok-from-login' });

            // 5. An outside caller cannot forge the session header.
            const forged = await realFetch(`${base}/api/login`, { method: 'POST', headers: { 'x-corgents-session': 's1' } });
            expect(await forged.json()).toEqual({ viaCorgents: false });

            // 6. Widget routes proxy the cloud's script; the API key stays server-side for widget.js.
            const widget = await realFetch(`${base}/corgents/widget.js`);
            expect(widget.headers.get('content-type')).toContain('application/javascript');
            expect(await widget.text()).toBe('console.log("widget")');
            expect(await (await realFetch(`${base}/corgents/chat`)).text())
                .toContain(`src="${CLOUD}/api/sdk/widget?apiKey=test-key&autoOpen=1"`);
        } finally {
            corgents.close();
            server.close();
        }
    });

    it('streams an error event when the cloud is unreachable', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal('fetch', async () => { throw new Error('ECONNREFUSED'); });
        const app = express();
        new Corgents({ apiKey: 'k', serverUrl: CLOUD }).attach(app);

        const res = await request(app).post('/corgents/chat').send({ messages: [] });
        expect(res.text).toBe(
            'data: {"type":"error","content":"⚠️ The assistant could not be reached. Please try again."}\n\ndata: [DONE]\n\n',
        );
    });

    it('cancels the cloud request when the browser stops the reply', async () => {
        // The cloud streams one token and then keeps the turn open, like a slow agent.
        let cloudSignal: AbortSignal | undefined;
        vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
            if (!String(input).startsWith(CLOUD)) return realFetch(input, init);
            cloudSignal = init.signal ?? undefined;
            const body = new ReadableStream({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode('data: {"type":"token","content":"Hel"}\n\n'));
                    init.signal?.addEventListener('abort', () => controller.error(init.signal!.reason));
                },
            });
            return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
        });

        const app = express();
        app.use(express.json());
        const corgents = new Corgents({ apiKey: 'k', serverUrl: CLOUD, discoverRoutes: false });
        corgents.attach(app);
        const { server, base } = await listen(app);
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const browser = new AbortController();
            const res = await realFetch(`${base}/corgents/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId: 's1', messages: [{ role: 'user', content: 'hi' }] }),
                signal: browser.signal,
            });
            const reader = res.body!.getReader();
            expect(new TextDecoder().decode((await reader.read()).value)).toContain('"Hel"');
            expect(cloudSignal?.aborted).toBe(false);

            browser.abort(); // the user pressed Stop
            await vi.waitFor(() => expect(cloudSignal?.aborted).toBe(true));
            expect(errors).not.toHaveBeenCalled(); // stopping is not an error
        } finally {
            corgents.close();
            server.close();
        }
    });

    it("passes the cloud's error message to the widget as an error event", async () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal('fetch', async () => Response.json({ error: 'No LLM model configured.' }, { status: 500 }));
        const app = express();
        app.use(express.json());
        new Corgents({ apiKey: 'k', serverUrl: CLOUD }).attach(app);

        const res = await request(app).post('/corgents/chat').send({ messages: [{ role: 'user', content: 'hi' }] });
        expect(res.text).toBe(
            'data: {"type":"error","content":"⚠️ The assistant is unavailable: No LLM model configured."}\n\ndata: [DONE]\n\n',
        );
        expect(errors).toHaveBeenCalledWith('[corgents] Chat failed: Corgents Cloud returned 500: No LLM model configured.');
    });
});

describe('environment variables', () => {
    it('prefers CORGENTS_API_KEY / CORGENTS_SERVER_URL and accepts the legacy names', () => {
        vi.stubEnv('CORGENTS_API_KEY', '');
        vi.stubEnv('CORGENTS_SERVER_URL', '');
        vi.stubEnv('CORGENTS_KEY', 'legacy-key');
        vi.stubEnv('CORGENTS_APP_URL', 'http://legacy.test/');
        expect(resolveApiKey()).toBe('legacy-key');
        expect(resolveServerUrl()).toBe('http://legacy.test');

        vi.stubEnv('CORGENTS_API_KEY', 'new-key');
        vi.stubEnv('CORGENTS_SERVER_URL', 'http://new.test');
        expect(resolveApiKey()).toBe('new-key');
        expect(resolveServerUrl()).toBe('http://new.test');
        expect(resolveApiKey('explicit')).toBe('explicit');

        vi.stubEnv('CORGENTS_SERVER_URL', '');
        vi.stubEnv('CORGENTS_APP_URL', '');
        expect(resolveServerUrl()).toBe(DEFAULT_SERVER_URL);
    });
});
