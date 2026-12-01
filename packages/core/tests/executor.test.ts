import { afterEach, describe, it, expect, vi } from 'vitest';
import { ActionExecutor, redactUrl } from '../src/executor';
import type { ClientContextConfig } from '../src/types';

function executor(clientContext?: ClientContextConfig) {
    return new ActionExecutor({ baseUrl: 'http://app.test', retryEnabled: false, clientContext });
}

function mockFetch(body: unknown = { ok: true }, status = 200) {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('ActionExecutor: handler actions', () => {
    it('calls the handler with flat args and the resolved context', async () => {
        const ex = executor({ localStorageKeys: ['accessToken'] });
        const handler = vi.fn(async (args: { name: string }) => ({ hello: args.name }));
        ex.registerAction({ id: 'greet', description: '', method: 'POST', path: '/execute/greet', params: {}, handler });

        const result = await ex.execute({
            actionId: 'greet',
            params: { name: 'Ada', empty: '', missing: null },
            clientContext: { accessToken: 'tok', extra: 'dropped' },
            endUser: { id: 'u1' },
            session: { key: 's1' },
        });

        expect(result).toMatchObject({ actionId: 'greet', success: true, status: 200, data: { hello: 'Ada' } });
        expect(typeof result.duration).toBe('number');
        expect(handler).toHaveBeenCalledWith(
            { name: 'Ada' },
            expect.objectContaining({ client: { accessToken: 'tok' }, endUser: { id: 'u1' }, session: { key: 's1' } }),
        );
    });

    it('turns a thrown error into a failed result instead of crashing', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const ex = executor();
        ex.registerAction({
            id: 'boom', description: '', method: 'POST', path: '/x', params: {},
            handler: () => { throw new Error('Out of stock'); },
        });

        expect(await ex.execute({ actionId: 'boom' })).toMatchObject({ success: false, status: 500, error: 'Out of stock' });
    });

    it('returns 404 for unknown actions', async () => {
        expect(await executor().execute({ actionId: 'nope' })).toMatchObject({ success: false, status: 404 });
    });

    it('accepts pre-split `parameters` from older callers', async () => {
        const ex = executor();
        const handler = vi.fn((args) => args);
        ex.registerAction({ id: 'a', description: '', method: 'POST', path: '/x/:id', params: {}, handler });
        const result = await ex.execute({ actionId: 'a', parameters: { path: { id: '1' }, body: { name: 'n' } } });
        expect(result.data).toEqual({ id: '1', name: 'n' });
    });

    it('last registration of an id wins', () => {
        const ex = executor();
        ex.registerAction({ id: 'a', description: 'first', method: 'GET', path: '/a', params: {} });
        ex.registerAction({ id: 'a', description: 'second', method: 'GET', path: '/a', params: {} });
        expect(ex.getActions()).toHaveLength(1);
        expect(ex.getAction('a')!.description).toBe('second');
    });
});

describe('ActionExecutor: proxy actions', () => {
    it('routes params to path, query and body by method and path template', async () => {
        const fetchMock = mockFetch();
        const ex = executor();
        ex.registerAction({ id: 'get', description: '', method: 'GET', path: '/users/:id', params: {} });
        ex.registerAction({ id: 'put', description: '', method: 'PUT', path: '/users/:id', params: {} });

        await ex.execute({ actionId: 'get', params: { id: 'a b', page: 2 } });
        await ex.execute({ actionId: 'put', params: { id: '7', name: 'Ada' } });

        expect(fetchMock.mock.calls[0][0]).toBe('http://app.test/users/a%20b?page=2');
        expect(fetchMock.mock.calls[1][0]).toBe('http://app.test/users/7');
        expect(fetchMock.mock.calls[1][1]!.body).toBe(JSON.stringify({ name: 'Ada' }));
    });

    it('injects mapped client context and lets it override the execute Authorization header', async () => {
        const fetchMock = mockFetch();
        const ex = executor({
            localStorageKeys: ['accessToken', 'tenantId'],
            mapping: {
                accessToken: { target: 'header', name: 'Authorization', format: 'Bearer %s' },
                tenantId: { target: 'query', name: 'tenant_id' },
            },
        });
        ex.registerAction({ id: 'accounts', description: '', method: 'GET', path: '/accounts', params: {} });

        const result = await ex.execute({
            actionId: 'accounts',
            authToken: 'Bearer from-request',
            clientContext: { accessToken: 'tok', tenantId: 't1' },
            session: { key: 's1' },
        });

        expect(result).toMatchObject({ success: true, status: 200, data: { ok: true } });
        const [url, init] = fetchMock.mock.calls[0];
        const headers = init!.headers as Record<string, string>;
        expect(url).toBe('http://app.test/accounts?tenant_id=t1');
        expect(headers.Authorization).toBe('Bearer tok');
        expect(headers['x-corgents-session']).toBe('s1');
        expect(ex.getContextManager().verifySession('s1', headers['x-corgents-signature'])).toBe(true);
    });

    it('does not forward undeclared values implicitly', async () => {
        const fetchMock = mockFetch();
        const ex = executor({ localStorageKeys: ['accessToken'] }); // declared but not mapped
        ex.registerAction({ id: 'me', description: '', method: 'GET', path: '/me', params: {} });

        await ex.execute({ actionId: 'me', clientContext: { accessToken: 'tok' } });
        expect((fetchMock.mock.calls[0][1]!.headers as Record<string, string>).Authorization).toBeUndefined();
    });

    it('reports 4xx responses as failed results with the response body', async () => {
        mockFetch({ error: 'Unauthorized' }, 401);
        const ex = executor();
        ex.registerAction({ id: 'me', description: '', method: 'GET', path: '/me', params: {} });
        expect(await ex.execute({ actionId: 'me' })).toMatchObject({ success: false, status: 401, error: 'HTTP 401', data: { error: 'Unauthorized' } });
    });

    it('retries idempotent requests on 5xx', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(new Response('down', { status: 503 }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ ok: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        vi.stubGlobal('fetch', fetchMock);
        const ex = new ActionExecutor({ baseUrl: 'http://app.test' });
        ex.registerAction({ id: 'list', description: '', method: 'GET', path: '/list', params: {} });

        expect(await ex.execute({ actionId: 'list' })).toMatchObject({ success: true, data: { ok: 1 } });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('redacts secret-looking query values in logs', () => {
        expect(redactUrl('http://x.test/a?api_key=k&token=t&page=2'))
            .toBe('http://x.test/a?api_key=%5BREDACTED%5D&token=%5BREDACTED%5D&page=2');
    });
});
