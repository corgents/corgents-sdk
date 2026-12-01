// Corgents.ts
// The `Corgents` class: the one object a developer creates. It
//   1. collects actions (corgents.action(), loadActions(), route discovery),
//   2. mounts the /corgents router on an Express app (attach()),
//   3. registers this server with Corgents Cloud when the app starts listening,
//   4. lets your own routes update a chat session's client context (contextMiddleware()).

import type { Application, RequestHandler } from 'express';
import type { Server } from 'http';
import { CloudClient, resolveApiKey, resolveServerUrl } from './cloud.js';
import { ContextManager } from './context.js';
import { discoverExpressRoutes, routeActionId } from './discovery.js';
import { ActionExecutor, readManifest } from './executor.js';
import { CorgentsRouter, toPublicAction } from './router.js';
import { mountWidgetRoutes } from './widget.js';
import type { ActionConfig, ClientContextConfig, CorgentsAction } from './types.js';

export interface CorgentsConfig {
    /** Project API key. Defaults to CORGENTS_API_KEY. */
    apiKey?: string;
    /** Corgents Cloud URL. Defaults to CORGENTS_SERVER_URL, then https://app.corgents.com. */
    serverUrl?: string;
    /** Where the Corgents routes are mounted on your app. Defaults to `/corgents`. */
    mountPath?: string;
    /** Reserved for workspaces with several services. Accepted, not yet sent to the cloud. */
    serviceId?: string;
    /** Actions to register up front; same as calling `.action(id, config)` for each. */
    actions?: (ActionConfig & { id: string })[];
    /** End-user values the widget may collect and how they may be forwarded. */
    clientContext?: ClientContextConfig;
    /**
     * Public base URL Corgents Cloud uses to reach this server, e.g.
     * `https://api.example.com`. Defaults to CORGENTS_PUBLIC_URL, then `http://localhost:<port>`.
     */
    publicUrl?: string;
    /** Register your existing Express routes as proxy actions. Defaults to true. */
    discoverRoutes?: boolean;
    /** Log proxied requests (query secrets are redacted). Defaults to CORGENTS_DEBUG=1. */
    debug?: boolean;
}

export interface ChatWidgetOptions {
    apiKey?: string;
    serverUrl?: string;
}

/** `req.corgents`: available in your routes when they are called by a Corgents action. */
export interface CorgentsRequestApi {
    /** Merge values into the chat session's client context, e.g. `{ accessToken }` after login. */
    setClientContext(updates: Record<string, unknown>): Promise<void>;
    /** Set allowlisted headers for later proxied calls in this session. */
    setClientHeaders(headers: Record<string, string>): Promise<void>;
    /** Set allowlisted query params for later proxied calls in this session. */
    setClientQueryParams(params: Record<string, string>): Promise<void>;
    getClientContextKeys(): string[];
}

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            corgents?: CorgentsRequestApi;
        }
    }
}

const HEARTBEAT_MS = 30_000;

export class Corgents {
    private readonly cloud: CloudClient;
    private readonly contextManager: ContextManager;
    private readonly executor: ActionExecutor;
    private readonly mountPath: string;
    private readonly publicUrl?: string;
    private readonly discoverRoutes: boolean;
    private heartbeat?: NodeJS.Timeout;

    constructor(config: CorgentsConfig = {}) {
        this.cloud = new CloudClient(resolveServerUrl(config.serverUrl), resolveApiKey(config.apiKey));
        this.mountPath = (config.mountPath || '/corgents').replace(/\/+$/, '');
        this.publicUrl = (config.publicUrl || process.env.CORGENTS_PUBLIC_URL)?.replace(/\/+$/, '');
        this.discoverRoutes = config.discoverRoutes ?? true;
        this.contextManager = new ContextManager(config.clientContext);
        this.executor = new ActionExecutor({
            contextManager: this.contextManager,
            debug: config.debug ?? process.env.CORGENTS_DEBUG === '1',
        });

        for (const { id, ...action } of config.actions ?? []) {
            this.action(id, action);
        }
    }

    /** Register an action. Give it a `handler`, or a `method` + `path` to proxy to. */
    action(id: string, config: ActionConfig): this {
        if (!id) throw new Error('Corgents: action id is required');
        if (!config.handler && !config.path) {
            throw new Error(`Corgents: action "${id}" needs a handler (or a method + path to proxy to)`);
        }
        this.executor.registerAction({
            id,
            description: config.description || '',
            method: (config.method || 'POST').toUpperCase(),
            path: config.path || `/execute/${id}`,
            params: config.params || {},
            ...(config.tags ? { tags: config.tags } : {}),
            handler: config.handler,
        });
        return this;
    }

    /** Load proxy actions from a manifest written by `corgents generate`. */
    loadActions(path: string): this {
        try {
            for (const action of readManifest(path).actions) this.executor.registerAction(action);
        } catch (error) {
            console.warn(`[corgents] Could not load actions from ${path}: ${(error as Error).message}`);
        }
        return this;
    }

    /** All registered actions, without handlers. */
    listActions(): CorgentsAction[] {
        return this.executor.getActions().map(toPublicAction);
    }

    /**
     * Express middleware that sets `req.corgents` when a request was made by a
     * Corgents proxy action (it carries a session header signed by this SDK).
     */
    contextMiddleware(): RequestHandler {
        const cm = this.contextManager;
        return (req, _res, next) => {
            const sessionId = req.headers['x-corgents-session'];
            const signature = req.headers['x-corgents-signature'];
            if (typeof sessionId === 'string' && typeof signature === 'string' && cm.verifySession(sessionId, signature)) {
                req.corgents = {
                    setClientContext: async (client) => cm.update(sessionId, { client }),
                    setClientHeaders: async (headers) => cm.update(sessionId, { headers }),
                    setClientQueryParams: async (query) => cm.update(sessionId, { query }),
                    getClientContextKeys: () => cm.getKeys(),
                };
            }
            next();
        };
    }

    /**
     * Mount the Corgents routes on your app (default `/corgents/*`). When the
     * app starts listening, the SDK learns its port and registers with the cloud.
     */
    attach(app: Application): this {
        const corgentsRouter = new CorgentsRouter({ executor: this.executor, autoLoad: false });
        mountWidgetRoutes(corgentsRouter.router, this.cloud, this.contextManager);

        this.discover(app); // routes defined before attach()
        app.use(this.mountPath, corgentsRouter.router);

        const listen = app.listen.bind(app) as (...args: unknown[]) => Server;
        app.listen = ((...args: unknown[]) => {
            const server = listen(...args);
            server.once('listening', () => void this.onListening(app, server));
            return server;
        }) as Application['listen'];

        return this;
    }

    /** Stop the cloud heartbeat (e.g. on shutdown or in tests). */
    close(): void {
        clearInterval(this.heartbeat);
    }

    /**
     * A <script> tag that loads the widget straight from Corgents Cloud.
     * Note: this puts the API key in the page; prefer `<script src="/corgents/widget.js">`.
     */
    static getChatScriptTag(options: ChatWidgetOptions = {}): string {
        const cloud = new CloudClient(resolveServerUrl(options.serverUrl), resolveApiKey(options.apiKey));
        return `<script src="${cloud.widgetUrl()}"></script>`;
    }

    // ─── Internals ──────────────────────────────────────────────────────────

    private async onListening(app: Application, server: Server): Promise<void> {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 3000;
        const localUrl = `http://localhost:${port}`;

        this.executor.setBaseUrl(localUrl); // proxy actions call this same server
        this.discover(app); // routes defined after attach()
        console.log(`[corgents] Mounted at ${localUrl}${this.mountPath}`);

        await this.connect(`${this.publicUrl ?? localUrl}${this.mountPath}`);
    }

    /** Register existing Express routes as proxy actions, skipping ones already known. */
    private discover(app: Application): void {
        if (!this.discoverRoutes) return;
        const known = new Set(this.executor.getActions().map((a) => `${a.method.toUpperCase()} ${a.path}`));

        for (const route of discoverExpressRoutes(app, [this.mountPath])) {
            const id = routeActionId(route.method, route.path);
            if (known.has(`${route.method} ${route.path}`) || this.executor.getAction(id)) continue;
            this.executor.registerAction({
                id,
                description: `${route.method} ${route.path} (auto-discovered route)`,
                ...route,
            });
        }
    }

    /** Tell the cloud where to reach this server and which actions it has. */
    private async connect(sdkUrl: string): Promise<void> {
        if (!this.cloud.apiKey) {
            console.log('[corgents] No API key (CORGENTS_API_KEY); not connecting to Corgents Cloud.');
            return;
        }
        try {
            const result = await this.cloud.connect({
                serverUrl: sdkUrl,
                actions: this.listActions(),
                widgetConfig: {
                    clientContextKeys: this.contextManager.getKeys(),
                    clientContext: this.contextManager.getClientStorageConfig(),
                },
            });
            console.log(`[corgents] Connected to project "${result.project.name}" (${result.syncedTools} tools synced)`);

            this.heartbeat = setInterval(() => void this.cloud.heartbeat().catch(() => {}), HEARTBEAT_MS);
            this.heartbeat.unref();
        } catch (error) {
            console.warn(`[corgents] Could not connect to Corgents Cloud: ${(error as Error).message}`);
        }
    }
}
