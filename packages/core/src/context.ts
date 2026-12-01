// context.ts
// ContextManager: the security boundary for end-user values ("client context").
//
// The widget sends values such as an access token with each chat message. They
// are filtered to the keys you declared, cached here per chat session, and used
// only on your server: handlers see them as `context.client`, and proxied routes
// receive them as mapped headers/query params. Corgents Cloud only ever gets the
// key names (see getKeys()).
//
// Rules enforced here:
//   - undeclared client keys are dropped
//   - headers/query params are forwarded only if mapped or explicitly allowlisted
//   - cookie, host, proxy-* and sec-* headers are never forwarded
//   - per-request values win over cached values, which win over mapped defaults

import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { ActionContext, ClientContextConfig, EndUserInfo } from './types.js';

type StringMap = Record<string, string>;

/** Direct (allowlisted) header/query values supplied by the widget or your server. */
export interface ForwardValues {
    headers?: StringMap;
    query?: StringMap;
}

/** What is cached per chat session. Mapped forwards are recomputed from `client`. */
interface SessionState {
    client: Record<string, unknown>;
    endUser: EndUserInfo;
    headers: StringMap;
    query: StringMap;
    expiresAt: number;
}

const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

function isBlockedHeader(name: string): boolean {
    const n = name.toLowerCase();
    return n === 'cookie' || n === 'set-cookie' || n === 'host' || n === 'content-length'
        || n === 'connection' || n.startsWith('proxy-') || n.startsWith('sec-');
}

function toStringValue(value: unknown): string | undefined {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    return undefined;
}

export class ContextManager {
    private config: ClientContextConfig;
    private sessions = new Map<string, SessionState>();
    private lastSweep = 0;
    /** Per-process secret used to sign the session header on proxied requests. */
    private readonly secret = randomBytes(32);

    constructor(config: ClientContextConfig = {}) {
        this.config = config;
    }

    // ─── Declared keys (safe to share with the cloud) ───────────────────────

    /** Declared client-context key names. These names, never values, are sent to the cloud. */
    getKeys(): string[] {
        return [...new Set([
            ...(this.config.localStorageKeys ?? []),
            ...(this.config.sessionStorageKeys ?? []),
        ])];
    }

    /** Which browser storage the widget should read each key from. */
    getClientStorageConfig(): { localStorageKeys: string[]; sessionStorageKeys: string[] } {
        return {
            localStorageKeys: [...(this.config.localStorageKeys ?? [])],
            sessionStorageKeys: [...(this.config.sessionStorageKeys ?? [])],
        };
    }

    /** Header and query names that may be forwarded (mapping targets plus allowlists). */
    getForwardConfig(): { allowedHeaders: string[]; allowedQueryParams: string[] } {
        return {
            allowedHeaders: [...this.allowedNames('header')],
            allowedQueryParams: [...this.allowedNames('query')],
        };
    }

    // ─── Building contexts ──────────────────────────────────────────────────

    /**
     * Build the context for one action execution.
     * If the request carries no client values (the normal case: the cloud never
     * has them), the session's cached values are used.
     */
    resolve(
        rawClient?: Record<string, unknown>,
        endUser?: EndUserInfo,
        session: { id?: string; key?: string } = {},
        forward?: ForwardValues,
    ): ActionContext {
        const state = this.buildState(rawClient, endUser, session.key ?? session.id, forward);
        return this.toContext(state, session);
    }

    /**
     * Called for each chat message from the widget: filter and cache the values
     * it sent. If it sent no client values, the existing session is kept and
     * only updated with any new header/query values.
     */
    remember(
        sessionId: string | undefined,
        input: { client?: Record<string, unknown>; endUser?: EndUserInfo } & ForwardValues,
    ): ActionContext {
        const state = this.buildState(input.client, input.endUser, sessionId, input);
        if (sessionId) this.save(sessionId, state);
        return this.toContext(state, { key: sessionId });
    }

    /** Merge new values into a session (used by the `req.corgents.*` setters). */
    update(sessionId: string, updates: { client?: Record<string, unknown> } & ForwardValues): void {
        const current = this.getSession(sessionId) ?? this.emptyState();
        this.save(sessionId, {
            ...current,
            client: { ...current.client, ...this.filterClient(updates.client) },
            headers: { ...current.headers, ...this.sanitize(updates.headers, 'header') },
            query: { ...current.query, ...this.sanitize(updates.query, 'query') },
        });
    }

    // ─── Session header signing ─────────────────────────────────────────────
    // Proxied requests to your own routes carry `x-corgents-session` so that
    // contextMiddleware() can expose req.corgents. The signature proves the
    // header came from this SDK instance and not from an outside caller.

    signSession(sessionId: string): string {
        return createHmac('sha256', this.secret).update(sessionId).digest('hex');
    }

    verifySession(sessionId: string, signature: string | undefined): boolean {
        if (!signature) return false;
        const expected = Buffer.from(this.signSession(sessionId), 'hex');
        const given = Buffer.from(signature, 'hex');
        return given.length === expected.length && timingSafeEqual(given, expected);
    }

    // ─── Internals ──────────────────────────────────────────────────────────

    private buildState(
        rawClient: Record<string, unknown> | undefined,
        endUser: EndUserInfo | undefined,
        sessionId: string | undefined,
        forward: ForwardValues | undefined,
    ): SessionState {
        const hasClientValues = !!rawClient && Object.keys(rawClient).length > 0;
        const cached = !hasClientValues && sessionId ? this.getSession(sessionId) : undefined;
        const base = cached ?? { ...this.emptyState(), client: this.filterClient(rawClient) };

        return {
            ...base,
            endUser: endUser ?? base.endUser,
            headers: { ...base.headers, ...this.sanitize(forward?.headers, 'header') },
            query: { ...base.query, ...this.sanitize(forward?.query, 'query') },
        };
    }

    private toContext(state: SessionState, session: { id?: string; key?: string }): ActionContext {
        const mapped = this.mapClientValues(state.client);
        return {
            client: state.client,
            endUser: state.endUser,
            session,
            forward: {
                headers: { ...mapped.headers, ...state.headers },
                query: { ...mapped.query, ...state.query },
            },
        };
    }

    /** Keep only declared keys. */
    private filterClient(raw: Record<string, unknown> | undefined): Record<string, unknown> {
        const filtered: Record<string, unknown> = {};
        if (!raw) return filtered;
        for (const key of this.getKeys()) {
            if (key in raw) filtered[key] = raw[key];
        }
        return filtered;
    }

    /** Turn mapped client values into headers/query params, e.g. accessToken -> Authorization. */
    private mapClientValues(client: Record<string, unknown>): { headers: StringMap; query: StringMap } {
        const headers: StringMap = {};
        const query: StringMap = {};
        for (const [key, mapping] of Object.entries(this.config.mapping ?? {})) {
            const value = toStringValue(client[key]);
            if (value === undefined || !SAFE_NAME.test(mapping.name)) continue;
            const formatted = !mapping.format ? value
                : mapping.format.includes('%s') ? mapping.format.replace(/%s/g, value)
                : mapping.format + value;
            if (mapping.target === 'header') {
                if (!isBlockedHeader(mapping.name)) headers[mapping.name] = formatted;
            } else {
                query[mapping.name] = formatted;
            }
        }
        return { headers, query };
    }

    /** Drop any header/query name that is not mapped or allowlisted. */
    private sanitize(values: StringMap | undefined, target: 'header' | 'query'): StringMap {
        const result: StringMap = {};
        if (!values) return result;
        const allowed = this.allowedNames(target);
        for (const [name, value] of Object.entries(values)) {
            if (!allowed.has(name) || typeof value !== 'string') continue;
            if (target === 'header' && isBlockedHeader(name)) continue;
            result[name] = value;
        }
        return result;
    }

    private allowedNames(target: 'header' | 'query'): Set<string> {
        const explicit = target === 'header' ? this.config.allowedHeaders : this.config.allowedQueryParams;
        const mapped = Object.values(this.config.mapping ?? {})
            .filter((m) => m.target === target)
            .map((m) => m.name);
        const names = [...(explicit ?? []), ...mapped].filter((name) => SAFE_NAME.test(name));
        if (target === 'header') return new Set(names.filter((name) => !isBlockedHeader(name)));
        return new Set(names);
    }

    private emptyState(): SessionState {
        return { client: {}, endUser: {}, headers: {}, query: {}, expiresAt: 0 };
    }

    private getSession(sessionId: string): SessionState | undefined {
        const state = this.sessions.get(sessionId);
        if (state && state.expiresAt > Date.now()) return state;
        this.sessions.delete(sessionId);
        return undefined;
    }

    private save(sessionId: string, state: SessionState): void {
        this.sessions.set(sessionId, { ...state, expiresAt: Date.now() + SESSION_TTL_MS });
        this.sweepExpired();
    }

    /** Drop expired sessions, at most once a minute. */
    private sweepExpired(): void {
        const now = Date.now();
        if (now - this.lastSweep < 60_000) return;
        this.lastSweep = now;
        for (const [id, state] of this.sessions) {
            if (state.expiresAt <= now) this.sessions.delete(id);
        }
    }
}
