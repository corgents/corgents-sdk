// types.ts
// Public types shared by the runtime and the CLI/parser.
//
// Three groups:
//   1. Action manifest  - the shape of corgents/actions.json (written by the parser, read by the SDK)
//   2. Action authoring - what developers pass to corgents.action(id, config)
//   3. Execution        - context, requests and results flowing through the executor

// ─── 1. Action manifest (corgents/actions.json) ─────────────────────────────

/** JSON-schema-like description of one action parameter. */
export interface CorgentsParamDef {
    type: string;
    required?: boolean;
    description?: string;
    /** For `type: 'object'`: the shape of the object. */
    properties?: Record<string, CorgentsParamDef>;
    /** For `type: 'array'`: the schema of each item. */
    items?: CorgentsParamDef;
    enum?: unknown[];
}

/** An action as it appears in the manifest and in the payload synced to Corgents Cloud. */
export interface CorgentsAction {
    id: string;
    description: string;
    method: string;
    path: string;
    params: Record<string, CorgentsParamDef>;
    tags?: string[];
}

/** The full corgents/actions.json file. */
export interface CorgentsJSON {
    name: string;
    version: string;
    base_url?: string;
    actions: CorgentsAction[];
}

// ─── 2. Action authoring ────────────────────────────────────────────────────

export type ActionParamType = 'string' | 'number' | 'boolean' | 'object' | 'array';

/** Parameter schema for actions you write by hand. */
export interface ActionParamDef extends CorgentsParamDef {
    type: ActionParamType;
    properties?: Record<string, ActionParamDef>;
    items?: ActionParamDef;
}

/**
 * An action handler. Receives the flat, merged arguments chosen by the LLM and
 * the end user's context. Return any JSON-serializable value; throw to fail.
 */
export type ActionHandler = (args: any, context: ActionContext) => unknown | Promise<unknown>;

/** Config for `corgents.action(id, config)`. */
export interface ActionConfig {
    /** What the action does. The LLM reads this to decide when to call it. */
    description: string;
    params?: Record<string, ActionParamDef>;
    /** Runs in your server process. If omitted, the action proxies to `method` + `path`. */
    handler?: ActionHandler;
    tags?: string[];
    /** HTTP method of an existing route to proxy to (only used when there is no handler). */
    method?: string;
    /** Path of an existing route to proxy to, e.g. `/api/users/:id` (only used when there is no handler). */
    path?: string;
}

/** An action registered at runtime: manifest fields plus an optional local handler. */
export interface RuntimeAction extends CorgentsAction {
    handler?: ActionHandler;
}

// ─── 3. Client context and execution ────────────────────────────────────────

/** How a client-context key is forwarded to a proxied route. */
export interface ClientContextMapping {
    target: 'header' | 'query';
    /** Header or query-parameter name, e.g. `Authorization` or `tenant_id`. */
    name: string;
    /** Optional template; `%s` is replaced by the value, e.g. `Bearer %s`. */
    format?: string;
}

/**
 * Declares which end-user values the widget may collect and how the SDK may
 * forward them. Values stay on your server; Corgents Cloud only sees key names.
 */
export interface ClientContextConfig {
    /** Keys the widget reads from `localStorage`. */
    localStorageKeys?: string[];
    /** Keys the widget reads from `sessionStorage`. */
    sessionStorageKeys?: string[];
    /** Forward a key to proxied routes as a header or query parameter. */
    mapping?: Record<string, ClientContextMapping>;
    /** Header names that may be set directly via `setClientHeaders`. */
    allowedHeaders?: string[];
    /** Query-parameter names that may be set directly via `setClientQueryParams`. */
    allowedQueryParams?: string[];
}

/** End-user identity passed from the widget. */
export interface EndUserInfo {
    id?: string;
    name?: string;
    email?: string;
    metadata?: Record<string, unknown>;
}

/** Second argument of every action handler. */
export interface ActionContext {
    /** Declared client-context values, e.g. `{ accessToken: '...' }`. */
    client: Record<string, unknown>;
    /** End-user identity from the widget. */
    endUser: EndUserInfo;
    /** Chat session the call belongs to. */
    session: { id?: string; key?: string };
    /** Headers and query params that will be forwarded to a proxied route. */
    forward?: {
        headers: Record<string, string>;
        query: Record<string, string>;
    };
}

/** One request to execute an action (built from the cloud's execute callback). */
export interface ExecutionRequest {
    actionId: string;
    /** Flat arguments (preferred). */
    params?: Record<string, unknown>;
    /** Pre-split arguments (older callers). */
    parameters?: {
        path?: Record<string, unknown>;
        query?: Record<string, unknown>;
        body?: Record<string, unknown>;
        headers?: Record<string, string>;
    };
    /** `Authorization` header of the execute request, forwarded to proxied routes. */
    authToken?: string;
    clientContext?: Record<string, unknown>;
    clientHeaders?: Record<string, string>;
    clientQueryParams?: Record<string, string>;
    endUser?: EndUserInfo;
    session?: { id?: string; key?: string };
}

/** Result of one action execution; also the JSON body of `POST /corgents/execute/:actionId`. */
export interface ExecutionResult {
    actionId: string;
    success: boolean;
    status: number;
    data?: unknown;
    error?: string;
    duration: number;
    timestamp: string;
}

// ─── Optional static credentials (.corgents/auth.json) ──────────────────────

export interface AuthCredential {
    type: 'bearer' | 'api-key' | 'header' | 'basic';
    value: string;
    /** Header name for `api-key` / `header` credentials, e.g. `X-API-Key`. */
    header_name?: string;
}

export interface AuthVault {
    default?: AuthCredential;
    /** Per-action overrides keyed by action id. */
    actions?: Record<string, AuthCredential>;
    updatedAt: string;
}
