// cloud.ts
// CloudClient: every HTTP call the SDK and CLI make to Corgents Cloud.
// This file is the SDK -> cloud protocol; the cloud -> SDK direction is the
// execute callback in router.ts. Payload types are exported so the cloud
// server can type its endpoints against them.
//
//   POST {serverUrl}/api/connect           register this server + sync actions (on listen)
//   PUT  {serverUrl}/api/connect           heartbeat every 30s
//   POST {serverUrl}/api/sdk/chat          proxy a chat turn; response is an SSE stream
//   GET  {serverUrl}/api/sdk/widget        widget JavaScript (configured per project)
//   POST {serverUrl}/api/knowledge/push    upload knowledge files (CLI)
//   GET  {serverUrl}/api/knowledge/pull    download knowledge files (CLI)

import type { CorgentsAction, EndUserInfo } from './types.js';

export const DEFAULT_SERVER_URL = 'https://app.corgents.com';

/** API key from config, then CORGENTS_API_KEY (CORGENTS_KEY is accepted as a legacy name). */
export function resolveApiKey(explicit?: string): string {
    return explicit || process.env.CORGENTS_API_KEY || process.env.CORGENTS_KEY || '';
}

/** Cloud URL from config, then CORGENTS_SERVER_URL (CORGENTS_APP_URL is accepted as a legacy name). */
export function resolveServerUrl(explicit?: string): string {
    const url = explicit || process.env.CORGENTS_SERVER_URL || process.env.CORGENTS_APP_URL || DEFAULT_SERVER_URL;
    return url.replace(/\/+$/, '');
}

/** Body of POST /api/connect. Actions never include handlers. */
export interface ConnectPayload {
    apiKey: string;
    /** Public URL of the mounted SDK, e.g. https://api.example.com/corgents */
    serverUrl: string;
    actions: CorgentsAction[];
    widgetConfig: {
        /** Declared client-context key names (never values). */
        clientContextKeys: string[];
        clientContext: { localStorageKeys: string[]; sessionStorageKeys: string[] };
    };
}

export interface ConnectResponse {
    project: { name: string; clientId: string };
    syncedTools: number;
}

/** Body of POST /api/sdk/chat. Client-context values are deliberately absent. */
export interface ChatPayload {
    apiKey: string;
    messages: unknown;
    userId?: unknown;
    sessionId?: string;
    endUser: EndUserInfo;
    clientContextKeys: string[];
}

export interface KnowledgeEntry {
    filename: string;
    content: string;
}

/** Answer of `POST /api/knowledge/push`: file names, grouped by what happened to them. */
export interface KnowledgePushResult {
    created: string[];
    updated: string[];
    unchanged: string[];
    deleted: string[];
    /** Stored but not searchable, e.g. too short. */
    failed: { filename: string; error: string }[];
}

/** A non-2xx answer from Corgents Cloud. `detail` is the cloud's `error` message, if it sent one. */
export class CloudError extends Error {
    constructor(
        readonly status: number,
        readonly detail?: string,
    ) {
        super(`Corgents Cloud returned ${status}${detail ? `: ${detail}` : ''}`);
        this.name = 'CloudError';
    }
}

/** The `error` field of a JSON error body, if there is one. */
async function errorMessage(res: Response): Promise<string | undefined> {
    try {
        const body = (await res.json()) as { error?: unknown };
        return typeof body?.error === 'string' ? body.error : undefined;
    } catch {
        return undefined;
    }
}

export class CloudClient {
    constructor(
        readonly serverUrl: string,
        readonly apiKey: string,
    ) {}

    /** URL of the widget script, e.g. for a <script> tag. */
    widgetUrl(extraParams: Record<string, string> = {}): string {
        const query = new URLSearchParams({ apiKey: this.apiKey, ...extraParams });
        return `${this.serverUrl}/api/sdk/widget?${query}`;
    }

    async fetchWidget(): Promise<string> {
        const res = await fetch(this.widgetUrl({ t: String(Date.now()) }));
        if (!res.ok) throw new Error(`Corgents Cloud returned ${res.status} for the widget`);
        return res.text();
    }

    /**
     * Send a chat turn. The caller streams `response.body` back to the widget.
     * Throws a CloudError carrying the cloud's own message (e.g. "No LLM model configured").
     * Aborting `signal` cancels the turn; the cloud then stops the agent.
     */
    async chat(payload: Omit<ChatPayload, 'apiKey'>, signal?: AbortSignal): Promise<Response> {
        const res = await this.post('/api/sdk/chat', { apiKey: this.apiKey, ...payload }, signal);
        if (!res.ok) throw new CloudError(res.status, await errorMessage(res));
        return res;
    }

    async connect(payload: Omit<ConnectPayload, 'apiKey'>): Promise<ConnectResponse> {
        const res = await this.post('/api/connect', { apiKey: this.apiKey, ...payload });
        if (!res.ok) throw new Error(`Corgents Cloud returned ${res.status} for connect`);
        return (await res.json()) as ConnectResponse;
    }

    async heartbeat(): Promise<void> {
        await fetch(`${this.serverUrl}/api/connect`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey: this.apiKey }),
        });
    }

    /** Mirror `entries` to the project's knowledge files: adds, updates and removes as needed. */
    async pushKnowledge(entries: KnowledgeEntry[], workspaceId?: string): Promise<KnowledgePushResult> {
        const res = await fetch(`${this.serverUrl}/api/knowledge/push`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-api-key': this.apiKey },
            body: JSON.stringify({ workspaceId, entries }),
        });
        if (!res.ok) throw new CloudError(res.status, await errorMessage(res));
        return (await res.json()) as KnowledgePushResult;
    }

    /** The knowledge files previously pushed to the project. */
    async pullKnowledge(workspaceId?: string): Promise<KnowledgeEntry[]> {
        const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
        const res = await fetch(`${this.serverUrl}/api/knowledge/pull${query}`, {
            headers: { 'x-api-key': this.apiKey },
        });
        if (!res.ok) throw new CloudError(res.status, await errorMessage(res));
        const data = (await res.json()) as { entries: KnowledgeEntry[] };
        return data.entries;
    }

    private post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
        return fetch(`${this.serverUrl}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal,
        });
    }
}
