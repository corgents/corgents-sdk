// discovery.ts
// Runtime route discovery: walks an Express app's router stack and describes
// each route as a proxy action (method + path + guessed params). This is the
// zero-config fallback; `corgents generate` (static analysis) produces richer
// descriptions in corgents/actions.json.
//
// Supports Express 4 fully. On Express 5 only top-level routes are found, because
// Express 5 no longer exposes the mount path of sub-routers.

import type { ActionParamDef } from './types.js';

export interface DiscoveredRoute {
    method: string;
    path: string;
    params: Record<string, ActionParamDef>;
    tags: string[];
}

/** Find all routes on an Express app, skipping any path that starts with one of `excludePrefixes`. */
export function discoverExpressRoutes(app: unknown, excludePrefixes: string[] = []): DiscoveredRoute[] {
    const stack = getStack(app);
    if (!stack) return [];

    const routes = new Map<string, DiscoveredRoute>();
    walk(stack, '', (route) => {
        const excluded = excludePrefixes.some((prefix) => route.path === prefix || route.path.startsWith(`${prefix}/`));
        const key = `${route.method} ${route.path}`;
        if (!excluded && !routes.has(key)) routes.set(key, route);
    });
    return [...routes.values()];
}

/** Stable action id for a route: `/api/users/:id` + GET -> `users_id_get`. */
export function routeActionId(method: string, path: string): string {
    const base = path
        .replace(/^\/api\//, '/')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '') || 'action';
    return `${base}_${method.toLowerCase()}`;
}

// ─── Internals ──────────────────────────────────────────────────────────────

function getStack(app: any): any[] | undefined {
    if (!app || typeof app.use !== 'function') return undefined;
    // Express 4 creates `app._router` lazily (and its `app.router` getter throws).
    if (typeof app.lazyrouter === 'function') return app._router?.stack;
    return app.router?.stack;
}

function walk(stack: any[], basePath: string, emit: (route: DiscoveredRoute) => void): void {
    for (const layer of stack) {
        if (layer.route) {
            const path = normalizePath(basePath + layer.route.path);
            const handlers: any[] = layer.route.stack ?? [];
            const source = String(handlers[handlers.length - 1]?.handle ?? '');
            const params = { ...pathParams(path), ...bodyAndQueryParams(source) };

            for (const method of Object.keys(layer.route.methods)) {
                if (!layer.route.methods[method] || method === '_all') continue;
                const upper = method.toUpperCase();
                emit({ method: upper, path, params, tags: tagsFor(path, upper) });
            }
        } else if (layer.name === 'router' && layer.handle?.stack) {
            const mountPath = mountPathOf(layer);
            // Skip sub-routers whose mount path cannot be recovered rather than guess wrong paths.
            if (mountPath !== undefined) walk(layer.handle.stack, basePath + mountPath, emit);
        }
    }
}

function normalizePath(path: string): string {
    return path.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
}

/** Recover the mount path of a sub-router from the regexp Express 4 compiled for it. */
function mountPathOf(layer: any): string | undefined {
    if (layer.regexp?.fast_slash) return '';
    if (!layer.regexp) return undefined;

    const source = (layer.regexp.source as string)
        .replace(/^\^/, '')
        .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '') // trailing  \/?(?=\/|$)
        .replace(/\\\//g, '/');
    if (source.includes('(?')) return undefined; // parameterised mount paths are not recoverable
    return source.startsWith('/') ? source : `/${source}`;
}

function pathParams(path: string): Record<string, ActionParamDef> {
    const params: Record<string, ActionParamDef> = {};
    for (const match of path.matchAll(/:(\w+)/g)) {
        params[match[1]] = { type: 'string', required: true, description: `Path parameter ${match[1]}` };
    }
    return params;
}

/** Guess params from handler source: `const { a, b } = req.body` and `req.query.c`. */
function bodyAndQueryParams(source: string): Record<string, ActionParamDef> {
    const params: Record<string, ActionParamDef> = {};
    const add = (name: string, from: string) => {
        if (name && !params[name]) params[name] = { type: 'string', description: `From req.${from}.${name}` };
    };

    for (const match of source.matchAll(/(?:const|let|var)\s+\{\s*([^}]+)\s*\}\s*=\s*req\.(body|query)/g)) {
        for (const prop of match[1].split(',')) add(prop.split(':')[0].split('=')[0].trim(), match[2]);
    }
    for (const match of source.matchAll(/req\.(body|query)\.(\w+)/g)) add(match[2], match[1]);
    return params;
}

function tagsFor(path: string, method: string): string[] {
    const tags = ['runtime-extracted', method.toLowerCase()];
    const resource = path.match(/^\/(?:api\/)?([^/:]+)/)?.[1];
    if (resource && !tags.includes(resource)) tags.push(resource);
    return tags;
}
