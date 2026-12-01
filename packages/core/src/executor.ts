// executor.ts
// ActionExecutor: runs one action and returns a uniform ExecutionResult.
//
// There are two kinds of action:
//   - handler actions run your function in-process: handler(args, context)
//   - proxy actions (no handler, e.g. from actions.json) call your existing
//     HTTP route at baseUrl + path, with client-context headers/query injected
//
// Errors never escape execute(): an unknown action is a 404 result, a thrown
// handler error or failed request is a 500 result with `error` set.

import { readFileSync } from 'fs';
import { resolve as resolvePath } from 'path';
import { AuthInjector } from './auth-vault.js';
import { ContextManager } from './context.js';
import { RetryHandler } from './retry.js';
import type {
    ActionContext,
    ClientContextConfig,
    CorgentsJSON,
    ExecutionRequest,
    ExecutionResult,
    RuntimeAction,
} from './types.js';

export interface ExecutorConfig {
    /** Project root used to resolve `actionsPath` and `.corgents/auth.json`. Defaults to cwd. */
    projectRoot?: string;
    /** Manifest loaded by load(). Defaults to `corgents/actions.json`. */
    actionsPath?: string;
    /** Timeout for proxied requests in ms. Defaults to 30000. */
    timeout?: number;
    /** Retry idempotent proxied requests on network errors / 5xx. Defaults to true. */
    retryEnabled?: boolean;
    /** Total attempts when retrying. Defaults to 3. */
    maxRetries?: number;
    /** Where proxy actions send requests, e.g. `http://localhost:3000`. */
    baseUrl?: string;
    clientContext?: ClientContextConfig;
    /** Share a ContextManager (and its session cache) with the rest of the SDK. */
    contextManager?: ContextManager;
    /** Log each proxied request (query secrets redacted). */
    debug?: boolean;
}

type ParamGroups = {
    path: Record<string, unknown>;
    query: Record<string, unknown>;
    body: Record<string, unknown>;
};

const QUERY_METHODS = ['GET', 'DELETE', 'HEAD', 'OPTIONS'];
const BODY_METHODS = ['POST', 'PUT', 'PATCH'];
const RETRYABLE_METHODS = ['GET', 'PUT', 'DELETE'];
const SENSITIVE_QUERY = /token|key|secret|auth|password|credential/i;

/** Read a corgents/actions.json manifest. Throws if the file is missing or invalid. */
export function readManifest(path: string): CorgentsJSON {
    const data = JSON.parse(readFileSync(path, 'utf-8')) as Partial<CorgentsJSON>;
    return { name: data.name ?? '', version: data.version ?? '', base_url: data.base_url, actions: data.actions ?? [] };
}

/** Replace secret-looking query values with [REDACTED] for logging. */
export function redactUrl(url: string): string {
    try {
        const parsed = new URL(url);
        for (const key of [...parsed.searchParams.keys()]) {
            if (SENSITIVE_QUERY.test(key)) parsed.searchParams.set(key, '[REDACTED]');
        }
        return parsed.toString();
    } catch {
        return url;
    }
}

export class ActionExecutor {
    private readonly actions = new Map<string, RuntimeAction>();
    private readonly contextManager: ContextManager;
    private readonly authInjector: AuthInjector;
    private readonly retryHandler: RetryHandler;
    private readonly config: Required<Pick<ExecutorConfig, 'projectRoot' | 'actionsPath' | 'timeout' | 'retryEnabled' | 'debug'>>;
    private baseUrl: string;

    constructor(config: ExecutorConfig = {}) {
        this.config = {
            projectRoot: config.projectRoot ?? process.cwd(),
            actionsPath: config.actionsPath ?? 'corgents/actions.json',
            timeout: config.timeout ?? 30_000,
            retryEnabled: config.retryEnabled ?? true,
            debug: config.debug ?? false,
        };
        this.baseUrl = config.baseUrl ?? '';
        this.contextManager = config.contextManager ?? new ContextManager(config.clientContext);
        this.authInjector = new AuthInjector(this.config.projectRoot);
        this.retryHandler = new RetryHandler({ maxAttempts: config.maxRetries ?? 3 });
    }

    // ─── Registry ───────────────────────────────────────────────────────────

    /** Load actions from the manifest file and credentials from .corgents/auth.json. */
    load(): void {
        const manifest = readManifest(resolvePath(this.config.projectRoot, this.config.actionsPath));
        for (const action of manifest.actions) this.registerAction(action);
        if (!this.baseUrl && manifest.base_url) this.baseUrl = manifest.base_url;
        this.authInjector.load();
    }

    /** Add or replace an action (last registration wins). */
    registerAction(action: RuntimeAction): void {
        this.actions.set(action.id, action);
    }

    getActions(): RuntimeAction[] {
        return [...this.actions.values()];
    }

    getAction(id: string): RuntimeAction | undefined {
        return this.actions.get(id);
    }

    /** Set where proxy actions send requests (the SDK does this once the app is listening). */
    setBaseUrl(url: string): void {
        this.baseUrl = url;
    }

    getContextManager(): ContextManager {
        return this.contextManager;
    }

    // ─── Execution ──────────────────────────────────────────────────────────

    async execute(request: ExecutionRequest): Promise<ExecutionResult> {
        const startedAt = Date.now();
        const finish = (result: Omit<ExecutionResult, 'duration' | 'timestamp'>): ExecutionResult => ({
            ...result,
            duration: Date.now() - startedAt,
            timestamp: new Date().toISOString(),
        });

        const action = this.actions.get(request.actionId);
        if (!action) {
            return finish({ actionId: request.actionId, success: false, status: 404, error: `Action not found: "${request.actionId}"` });
        }

        try {
            const context = this.contextManager.resolve(
                request.clientContext,
                request.endUser,
                request.session,
                { headers: request.clientHeaders, query: request.clientQueryParams },
            );
            const groups = this.splitParams(action, request);

            if (action.handler) {
                // Handlers get one flat object; path params win over query, query over body.
                const args = { ...groups.body, ...groups.query, ...groups.path };
                const data = await action.handler(args, context);
                return finish({ actionId: action.id, success: true, status: 200, data });
            }
            return finish(await this.proxy(action, groups, context, request.authToken));
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[corgents] Action "${action.id}" failed: ${message}`);
            return finish({ actionId: action.id, success: false, status: 500, error: message });
        }
    }

    /** Split arguments into path/query/body using the action's method and path template. */
    private splitParams(action: RuntimeAction, request: ExecutionRequest): ParamGroups {
        const hasFlatParams = !!request.params && Object.keys(request.params).length > 0;
        if (!hasFlatParams && request.parameters) {
            const { path = {}, query = {}, body = {} } = request.parameters;
            return { path, query, body };
        }

        const groups: ParamGroups = { path: {}, query: {}, body: {} };
        const method = action.method.toUpperCase();
        const pathParams = new Set(action.path.split('/').filter((s) => s.startsWith(':')).map((s) => s.slice(1)));
        for (const [key, value] of Object.entries(request.params ?? {})) {
            if (value === undefined || value === null || value === '') continue;
            if (pathParams.has(key)) groups.path[key] = value;
            else if (QUERY_METHODS.includes(method)) groups.query[key] = value;
            else groups.body[key] = value;
        }
        return groups;
    }

    /** Call the developer's own route for an action without a handler. */
    private async proxy(
        action: RuntimeAction,
        groups: ParamGroups,
        context: ActionContext,
        authToken: string | undefined,
    ): Promise<Omit<ExecutionResult, 'duration' | 'timestamp'>> {
        const method = action.method.toUpperCase();
        const url = this.buildUrl(action.path, groups.path, { ...groups.query, ...context.forward?.query });

        // Lowest to highest precedence: defaults < auth vault < execute-request
        // Authorization < client-context forwards (mapped + allowlisted).
        let headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'User-Agent': 'corgents-sdk',
        };
        headers = this.authInjector.injectHeaders(action.id, headers);
        if (authToken) headers['Authorization'] = authToken;
        const sessionId = context.session.key ?? context.session.id;
        if (sessionId) {
            headers['x-corgents-session'] = sessionId;
            headers['x-corgents-signature'] = this.contextManager.signSession(sessionId);
        }
        headers = { ...headers, ...context.forward?.headers };

        const init: RequestInit = { method, headers, signal: AbortSignal.timeout(this.config.timeout) };
        if (BODY_METHODS.includes(method) && Object.keys(groups.body).length > 0) {
            init.body = JSON.stringify(groups.body);
        }

        const send = async () => {
            if (this.config.debug) console.log(`[corgents] -> ${method} ${redactUrl(url)}`);
            const response = await fetch(url, init);
            if (this.config.debug) console.log(`[corgents] <- ${response.status} ${method} ${redactUrl(url)}`);
            if (response.status >= 500) {
                throw Object.assign(new Error(`HTTP ${response.status}: ${response.statusText}`), { status: response.status });
            }
            const isJson = response.headers.get('content-type')?.includes('application/json');
            const data: unknown = isJson ? await response.json() : await response.text();
            return {
                actionId: action.id,
                success: response.ok,
                status: response.status,
                data,
                error: response.ok ? undefined : `HTTP ${response.status}`,
            };
        };

        const retry = this.config.retryEnabled && RETRYABLE_METHODS.includes(method);
        return retry ? this.retryHandler.execute(send) : send();
    }

    private buildUrl(pathTemplate: string, pathParams: Record<string, unknown>, query: Record<string, unknown>): string {
        const baseUrl = this.baseUrl || process.env.CORGENTS_BASE_URL;
        if (!baseUrl) {
            throw new Error('No base URL for proxied actions yet. Call app.listen() after corgents.attach(app), or set CORGENTS_BASE_URL.');
        }

        const path = pathTemplate
            .split('/')
            .map((segment) => {
                const name = segment.startsWith(':') ? segment.slice(1) : undefined;
                return name !== undefined && name in pathParams ? encodeURIComponent(String(pathParams[name])) : segment;
            })
            .join('/');
        const search = new URLSearchParams();
        for (const [key, value] of Object.entries(query)) search.set(key, String(value));
        const queryString = search.toString() ? `?${search}` : '';

        return `${baseUrl.replace(/\/$/, '')}${path}${queryString}`;
    }
}
