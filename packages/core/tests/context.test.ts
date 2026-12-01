import { describe, it, expect } from 'vitest';
import { ContextManager } from '../src/context';

const authConfig = {
    localStorageKeys: ['accessToken', 'locale'],
    sessionStorageKeys: ['tenantId'],
    mapping: {
        accessToken: { target: 'header' as const, name: 'Authorization', format: 'Bearer %s' },
        tenantId: { target: 'query' as const, name: 'tenant_id' },
    },
    allowedHeaders: ['X-Org-Id'],
    allowedQueryParams: ['preview'],
};

describe('ContextManager', () => {
    it('exposes declared key names (what the cloud is allowed to see)', () => {
        const cm = new ContextManager(authConfig);
        expect(cm.getKeys()).toEqual(['accessToken', 'locale', 'tenantId']);
        expect(cm.getClientStorageConfig()).toEqual({ localStorageKeys: ['accessToken', 'locale'], sessionStorageKeys: ['tenantId'] });
        expect(cm.getForwardConfig()).toEqual({ allowedHeaders: ['X-Org-Id', 'Authorization'], allowedQueryParams: ['preview', 'tenant_id'] });
    });

    it('drops undeclared client keys', () => {
        const cm = new ContextManager(authConfig);
        const ctx = cm.resolve({ accessToken: 'tok', locale: 'en', password: 'hunter2' });
        expect(ctx.client).toEqual({ accessToken: 'tok', locale: 'en' });
    });

    it('keeps nothing when no keys are declared', () => {
        expect(new ContextManager().resolve({ accessToken: 'tok' }).client).toEqual({});
    });

    it('maps client values to headers and query params', () => {
        const cm = new ContextManager(authConfig);
        const ctx = cm.resolve({ accessToken: 'tok', tenantId: 't1' });
        expect(ctx.forward).toEqual({ headers: { Authorization: 'Bearer tok' }, query: { tenant_id: 't1' } });
    });

    it('forwards direct headers/query params only when allowlisted', () => {
        const cm = new ContextManager(authConfig);
        const ctx = cm.resolve({}, undefined, {}, {
            headers: { 'X-Org-Id': 'org_1', 'X-Evil': 'x' },
            query: { preview: '1', api_key: 'nope' },
        });
        expect(ctx.forward).toEqual({ headers: { 'X-Org-Id': 'org_1' }, query: { preview: '1' } });
    });

    it('never forwards cookies or hop-by-hop headers, even if configured', () => {
        const cm = new ContextManager({
            localStorageKeys: ['sid'],
            mapping: { sid: { target: 'header', name: 'Cookie' } },
            allowedHeaders: ['Cookie', 'set-cookie', 'Host', 'Proxy-Authorization', 'X-Ok'],
        });
        const ctx = cm.resolve({ sid: 'secret' }, undefined, {}, {
            headers: { Cookie: 'sid=secret', 'set-cookie': 'a=b', Host: 'evil.com', 'Proxy-Authorization': 'x', 'X-Ok': 'yes' },
        });
        expect(ctx.forward!.headers).toEqual({ 'X-Ok': 'yes' });
        expect(cm.getForwardConfig().allowedHeaders).toEqual(['X-Ok']);
    });

    it('caches a chat session and reuses it for later executions', () => {
        const cm = new ContextManager(authConfig);
        cm.remember('s1', { client: { accessToken: 'tok' }, endUser: { id: 'u1' } });

        // The cloud's execute callback only carries the session id.
        const ctx = cm.resolve(undefined, undefined, { id: 's1', key: 's1' });
        expect(ctx.client).toEqual({ accessToken: 'tok' });
        expect(ctx.endUser).toEqual({ id: 'u1' });
        expect(ctx.forward!.headers).toEqual({ Authorization: 'Bearer tok' });
    });

    it('lets per-request values override cached ones', () => {
        const cm = new ContextManager(authConfig);
        cm.remember('s1', { client: { accessToken: 'tok' }, headers: { 'X-Org-Id': 'cached' } });
        const ctx = cm.resolve(undefined, undefined, { key: 's1' }, { headers: { 'X-Org-Id': 'fresh' } });
        expect(ctx.forward!.headers).toEqual({ Authorization: 'Bearer tok', 'X-Org-Id': 'fresh' });
    });

    it('update() merges into a session and re-maps changed values', () => {
        const cm = new ContextManager(authConfig);
        cm.remember('s1', { client: { accessToken: 'old', locale: 'en' } });
        cm.update('s1', { client: { accessToken: 'new', notDeclared: 'x' }, query: { preview: '1' } });

        const ctx = cm.resolve(undefined, undefined, { key: 's1' });
        expect(ctx.client).toEqual({ accessToken: 'new', locale: 'en' });
        expect(ctx.forward).toEqual({ headers: { Authorization: 'Bearer new' }, query: { preview: '1' } });
    });

    it('signs session ids so only this SDK can set req.corgents', () => {
        const cm = new ContextManager();
        const signature = cm.signSession('s1');
        expect(cm.verifySession('s1', signature)).toBe(true);
        expect(cm.verifySession('s2', signature)).toBe(false);
        expect(cm.verifySession('s1', 'deadbeef')).toBe(false);
        expect(cm.verifySession('s1', undefined)).toBe(false);
        expect(new ContextManager().verifySession('s1', signature)).toBe(false);
    });
});
