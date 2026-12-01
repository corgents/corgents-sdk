// router.ts
// CorgentsRouter: the Express router Corgents Cloud talks to.
//
//   GET  /health              liveness + action count
//   GET  /actions             list registered actions (no handlers)
//   GET  /actions/:actionId   one action
//   POST /execute/:actionId   run an action (the cloud's tool-call callback)
//   POST /execute             run several actions: { actions: ExecutionRequest[] }
//   GET  /logs                last 50 executions (id, status, timing only)
//
// The widget/chat routes are added on top of this by Corgents.attach().

import { Router, json, type Request } from 'express';
import { ActionExecutor, type ExecutorConfig } from './executor.js';
import type { CorgentsAction, ExecutionRequest, RuntimeAction } from './types.js';

export interface CorgentsRouterConfig extends ExecutorConfig {
    /** Use an existing executor instead of creating one from this config. */
    executor?: ActionExecutor;
    /** Whether load() reads the manifest from disk. Defaults to true. */
    autoLoad?: boolean;
}

export interface RequestLog {
    timestamp: string;
    actionId: string;
    method: string;
    status: number;
    duration: number;
    success: boolean;
}

/** Body keys of an execute request that are metadata, not action arguments. */
const RESERVED_KEYS = new Set([
    'actionId', 'params', 'parameters', 'sessionId', 'session',
    'clientContext', 'clientHeaders', 'clientQueryParams', 'endUser',
]);

const MAX_LOGS = 1000;

/** Strip the handler so an action can be sent as JSON. */
export function toPublicAction(action: RuntimeAction): CorgentsAction {
    const { handler: _handler, ...rest } = action;
    return rest;
}

/** Translate the body of `POST /execute/:actionId` into an ExecutionRequest. */
export function parseExecuteRequest(actionId: string, req: Request): ExecutionRequest {
    const body = (req.body ?? {}) as Record<string, any>;
    let params: Record<string, unknown> | undefined = body.params || undefined;

    // Callers may also send the arguments flat at the top level of the body.
    if (!params && !body.parameters) {
        const flat = Object.fromEntries(Object.entries(body).filter(([key]) => !RESERVED_KEYS.has(key)));
        if (Object.keys(flat).length > 0) params = flat;
    }

    return {
        actionId,
        params,
        parameters: body.parameters || undefined,
        authToken: req.headers['authorization'] || undefined,
        clientContext: body.clientContext || undefined,
        clientHeaders: body.clientHeaders || undefined,
        clientQueryParams: body.clientQueryParams || undefined,
        endUser: body.endUser || undefined,
        session: body.sessionId ? { id: body.sessionId, key: body.sessionId } : undefined,
    };
}

export class CorgentsRouter {
    readonly router: Router;
    readonly executor: ActionExecutor;
    /** Called after every single-action execution. */
    onRequest?: (log: RequestLog) => void;

    private readonly logs: RequestLog[] = [];
    private readonly autoLoad: boolean;

    constructor(config: CorgentsRouterConfig = {}) {
        this.executor = config.executor ?? new ActionExecutor(config);
        this.autoLoad = config.autoLoad ?? true;
        this.router = Router();
        this.setupRoutes();
    }

    /** Load actions from the manifest on disk (unless autoLoad is false). */
    load(): void {
        if (this.autoLoad) this.executor.load();
    }

    get actionCount(): number {
        return this.executor.getActions().length;
    }

    private setupRoutes(): void {
        const { router, executor } = this;
        router.use(json());

        router.get('/health', (_req, res) => {
            res.json({ status: 'ok', actions: executor.getActions().length, uptime: process.uptime() });
        });

        router.get('/actions', (_req, res) => {
            const actions = executor.getActions().map(({ id, description, method, path, params }) =>
                ({ id, description, method, path, params }));
            res.json({ actions, total: actions.length });
        });

        router.get('/actions/:actionId', (req, res) => {
            const action = executor.getAction(req.params.actionId);
            if (!action) {
                res.status(404).json({ error: `Action not found: "${req.params.actionId}"` });
                return;
            }
            res.json(toPublicAction(action));
        });

        router.post('/execute/:actionId', async (req, res) => {
            const { actionId } = req.params;
            const action = executor.getAction(actionId);
            if (!action) {
                res.status(404).json({ success: false, error: `Action not found: "${actionId}"` });
                return;
            }

            const result = await executor.execute(parseExecuteRequest(actionId, req));
            this.record({
                timestamp: result.timestamp,
                actionId,
                method: action.method,
                status: result.status,
                duration: result.duration,
                success: result.success,
            });

            // A failed action is reported as 502: the SDK is a gateway to your code.
            res.status(result.status >= 500 ? 502 : result.status).json(result);
        });

        router.post('/execute', async (req, res) => {
            const requests: ExecutionRequest[] = req.body?.actions;
            if (!Array.isArray(requests) || requests.length === 0) {
                res.status(400).json({ error: 'Provide an array of actions to execute in { "actions": [...] }' });
                return;
            }
            const results = await Promise.all(requests.map((r) => executor.execute(r)));
            const succeeded = results.filter((r) => r.success).length;
            res.json({ results, summary: { total: results.length, succeeded, failed: results.length - succeeded } });
        });

        router.get('/logs', (_req, res) => {
            res.json({ logs: this.logs.slice(-50).reverse(), total: this.logs.length });
        });
    }

    private record(log: RequestLog): void {
        this.logs.push(log);
        if (this.logs.length > MAX_LOGS) this.logs.shift();
        this.onRequest?.(log);
    }
}
