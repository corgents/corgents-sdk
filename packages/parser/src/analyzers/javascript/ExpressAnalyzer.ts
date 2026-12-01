// packages/parser/src/analyzers/javascript/ExpressAnalyzer.ts
// Parse Express route definitions via Babel AST
// Supports: app.get(), router.post(), router.route().get().post(),
//           app.use('/prefix', router), and external controller handlers

import * as babelParser from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import type { Route, HttpMethod, RouteParameters } from '../../types/index.js';

const HTTP_METHODS: string[] = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];

/**
 * Records a router mount: app.use('/prefix', routerVar)
 * The routerVar is the local variable name; requirePath is its require() source.
 */
export interface RouterMount {
    prefix: string;
    variableName: string;
    requirePath?: string;     // e.g. './routes/userRouter'
    resolvedFile?: string;    // absolute path
}

export class ExpressAnalyzer {
    private routes: Route[] = [];
    /** Mounts detected in this file (app.use('/x', router)) */
    private mounts: RouterMount[] = [];
    /** Map variable name → require() source path */
    private requireMap = new Map<string, string>();
    /** Map variable name → 'router' or 'app' (heuristic) */
    private routerVars = new Set<string>();

    constructor(private filePath: string) { }

    /**
     * Full analysis: parse routes + detect mounts
     */
    async analyze(): Promise<Route[]> {
        this.routes = [];
        this.mounts = [];
        this.requireMap.clear();
        this.routerVars.clear();

        const code = readFileSync(this.filePath, 'utf-8');
        const ast = babelParser.parse(code, {
            sourceType: 'unambiguous',
            plugins: ['typescript', 'jsx', 'decorators-legacy', 'classProperties'],
            errorRecovery: true,
        });

        traverse(ast, {
            ImportDeclaration: (path) => {
                const node = path.node;
                const source = node.source.value;
                for (const specifier of node.specifiers) {
                    if (t.isImportDefaultSpecifier(specifier) || t.isImportSpecifier(specifier)) {
                        this.requireMap.set(specifier.local.name, source);
                    }
                }
            },
            VariableDeclarator: (path) => {
                const node = path.node;
                if (!t.isIdentifier(node.id)) return;
                const varName = node.id.name;

                // const X = require('...')
                if (
                    t.isCallExpression(node.init) &&
                    t.isIdentifier(node.init.callee, { name: 'require' }) &&
                    node.init.arguments.length > 0 &&
                    t.isStringLiteral(node.init.arguments[0])
                ) {
                    this.requireMap.set(varName, node.init.arguments[0].value);
                }

                // const router = require('express').Router()
                if (
                    t.isCallExpression(node.init) &&
                    t.isMemberExpression(node.init.callee) &&
                    t.isIdentifier(node.init.callee.property, { name: 'Router' })
                ) {
                    this.routerVars.add(varName);
                }

                // const router = express.Router()  or  Router()
                if (
                    t.isCallExpression(node.init) &&
                    t.isIdentifier(node.init.callee, { name: 'Router' })
                ) {
                    this.routerVars.add(varName);
                }

                // const router = require('express').Router()  (nested call)
                if (
                    t.isCallExpression(node.init) &&
                    t.isMemberExpression(node.init.callee) &&
                    t.isCallExpression(node.init.callee.object) &&
                    t.isIdentifier(node.init.callee.object.callee, { name: 'require' }) &&
                    t.isIdentifier(node.init.callee.property, { name: 'Router' })
                ) {
                    this.routerVars.add(varName);
                }
            },
        });

        // ── Pass 2: extract routes, mounts, and chained routes ──
        traverse(ast, {
            CallExpression: (path) => {
                // Direct route: app.get('/path', handler) or router.post('/path', handler)
                if (this.isDirectRoute(path.node)) {
                    const route = this.extractDirectRoute(path.node);
                    if (route) this.routes.push(route);
                }

                // Chained: router.route('/path').get(handler).post(handler)
                else if (this.isChainedRouteMethod(path.node)) {
                    const route = this.extractChainedRoute(path.node);
                    if (route) this.routes.push(route);
                }

                // Mount: app.use('/prefix', routerVar)
                if (this.isRouterMount(path.node)) {
                    this.handleRouterMount(path.node);
                }
            },
        });

        return this.routes;
    }

    /**
     * Return detected mounts so RouteExtractor can resolve cross-file prefixes.
     */
    getMounts(): RouterMount[] {
        return this.mounts;
    }

    // ─── Detection helpers ───────────────────────────────────────────────

    /**
     * Is this a direct route? e.g. router.get('/path', handler)
     * The callee must be obj.method where method is an HTTP verb.
     */
    private isDirectRoute(node: t.CallExpression): boolean {
        if (!t.isMemberExpression(node.callee)) return false;
        const property = node.callee.property;
        if (!t.isIdentifier(property)) return false;
        if (!HTTP_METHODS.includes(property.name)) return false;
        // The object must be a simple identifier (app, router, etc.) not a chained call
        // If the object is another CallExpression, it's a chained route
        return t.isIdentifier(node.callee.object);
    }

    /**
     * Is this a chained route method call?
     * e.g. router.route('/path').get(handler)
     * The callee object is itself a CallExpression.
     */
    private isChainedRouteMethod(node: t.CallExpression): boolean {
        if (!t.isMemberExpression(node.callee)) return false;
        const property = node.callee.property;
        if (!t.isIdentifier(property)) return false;
        if (!HTTP_METHODS.includes(property.name)) return false;
        // The object is a CallExpression → could be .route() or another chained .get()
        return t.isCallExpression(node.callee.object) || t.isMemberExpression(node.callee.object);
    }

    private isRouterMount(node: t.CallExpression): boolean {
        if (!t.isMemberExpression(node.callee)) return false;
        if (!t.isIdentifier(node.callee.property, { name: 'use' })) return false;
        // Must have at least 2 args: path and router
        return node.arguments.length >= 2;
    }

    // ─── Route extraction ────────────────────────────────────────────────

    /**
     * Extract a route from a direct call like router.get('/path', handler)
     */
    private extractDirectRoute(node: t.CallExpression): Route | null {
        const callee = node.callee as t.MemberExpression;
        const method = (callee.property as t.Identifier).name.toUpperCase() as HttpMethod;

        // First argument should be the path
        const pathArg = node.arguments[0];
        if (!t.isStringLiteral(pathArg)) return null;
        const routePath = pathArg.value;

        // Extract handler info
        const handlerArg = node.arguments[node.arguments.length - 1];
        const handlerInfo = this.resolveHandler(handlerArg);

        // Arguments between path and handler are middleware
        const middlewareArgs = node.arguments.slice(1, -1);
        const middlewares = this.extractMiddlewares(middlewareArgs);

        // Infer parameters
        const parameters = this.inferParameters(routePath, handlerInfo.body, handlerInfo.file, handlerInfo.name);

        return {
            method,
            path: routePath,
            handler: {
                name: handlerInfo.name,
                file: handlerInfo.file || this.filePath,
            },
            middlewares,
            parameters,
            source: {
                file: this.filePath,
                line: node.loc?.start.line,
            },
        };
    }

    /**
     * Extract a route from a chained call like router.route('/path').get(handler)
     * Walk up the chain to find the .route('/path') call and extract the base path.
     */
    private extractChainedRoute(node: t.CallExpression): Route | null {
        const callee = node.callee as t.MemberExpression;
        const method = (callee.property as t.Identifier).name.toUpperCase() as HttpMethod;

        // Walk up the chain to find .route('/path')
        const routePath = this.findRoutePathInChain(callee.object);
        if (!routePath) return null;

        // Handler is the first (or last) argument of the method call
        const handlerArg = node.arguments.length > 0
            ? node.arguments[node.arguments.length - 1]
            : null;

        let handlerInfo = { name: undefined as string | undefined, body: undefined as t.Node | undefined, file: undefined as string | undefined };
        let middlewares: string[] = [];

        if (handlerArg) {
            handlerInfo = this.resolveHandler(handlerArg);
            // If there are multiple args, earlier ones are middleware
            if (node.arguments.length > 1) {
                middlewares = this.extractMiddlewares(
                    node.arguments.slice(0, -1) as t.Node[]
                );
            }
        }

        const parameters = this.inferParameters(routePath, handlerInfo.body, handlerInfo.file, handlerInfo.name);

        return {
            method,
            path: routePath,
            handler: {
                name: handlerInfo.name,
                file: handlerInfo.file || this.filePath,
            },
            middlewares,
            parameters,
            source: {
                file: this.filePath,
                line: node.loc?.start.line,
            },
        };
    }

    /**
     * Walk up a chained call to find .route('/path').
     * e.g. router.route('/').get(h) → callee.object is router.route('/') call
     * e.g. router.route('/').get(h).post(h) → callee.object is .get(h) call, walk up again
     */
    private findRoutePathInChain(node: t.Node): string | null {
        // Base case: this is a CallExpression of .route('/path')
        if (t.isCallExpression(node)) {
            if (
                t.isMemberExpression(node.callee) &&
                t.isIdentifier(node.callee.property, { name: 'route' }) &&
                node.arguments.length > 0 &&
                t.isStringLiteral(node.arguments[0])
            ) {
                return node.arguments[0].value;
            }
            // This could be another chained call like .get(h) — walk into its callee
            if (t.isMemberExpression(node.callee)) {
                return this.findRoutePathInChain(node.callee.object);
            }
        }
        return null;
    }

    // ─── Handler resolution ──────────────────────────────────────────────

    /**
     * Resolve a handler argument into name + body + file.
     * Supports: inline arrows, function expressions, identifiers, and member expressions.
     */
    private resolveHandler(handlerArg: t.Node): {
        name: string | undefined;
        body: t.Node | undefined;
        file: string | undefined;
    } {
        // Inline arrow or function expression
        if (t.isArrowFunctionExpression(handlerArg) || t.isFunctionExpression(handlerArg)) {
            return {
                name: t.isFunctionExpression(handlerArg) && handlerArg.id
                    ? handlerArg.id.name
                    : undefined,
                body: handlerArg.body,
                file: this.filePath,
            };
        }

        // Simple identifier: e.g. getUsers
        if (t.isIdentifier(handlerArg)) {
            return { name: handlerArg.name, body: undefined, file: this.filePath };
        }

        // Member expression: e.g. userCtrl.registerUser
        if (t.isMemberExpression(handlerArg) && t.isIdentifier(handlerArg.object) && t.isIdentifier(handlerArg.property)) {
            const objName = handlerArg.object.name;
            const propName = handlerArg.property.name;
            const requireSource = this.requireMap.get(objName);

            if (requireSource) {
                // Resolve the controller file
                const controllerFile = this.resolveRequirePath(requireSource);
                if (controllerFile) {
                    const handlerBody = this.extractControllerHandlerBody(controllerFile, propName);
                    return {
                        name: `${objName}.${propName}`,
                        body: handlerBody ?? undefined,
                        file: controllerFile,
                    };
                }
            }

            return { name: `${objName}.${propName}`, body: undefined, file: undefined };
        }

        return { name: undefined, body: undefined, file: undefined };
    }

    /**
     * Resolve a require path relative to the current file.
     * Tries .js, .ts, /index.js, /index.ts extensions.
     */
    private resolveRequirePath(requirePath: string): string | null {
        if (!requirePath.startsWith('.')) return null; // skip node_modules
        const base = resolve(dirname(this.filePath), requirePath);
        const candidates = [
            base,
            `${base}.js`,
            `${base}.ts`,
            `${base}/index.js`,
            `${base}/index.ts`,
        ];
        for (const candidate of candidates) {
            if (existsSync(candidate)) return candidate;
        }
        return null;
    }

    /**
     * Parse a controller file and extract the handler body by property name.
     * Handles patterns:
     *   - module.exports = { registerUser: async (req, res) => { ... } }
     *   - const ctrl = { registerUser: async (req, res) => { ... } }; module.exports = ctrl;
     */
    private extractControllerHandlerBody(filePath: string, handlerName: string): t.Node | null {
        try {
            const code = readFileSync(filePath, 'utf-8');
            const ast = babelParser.parse(code, {
                sourceType: 'unambiguous',
                plugins: ['typescript', 'jsx', 'decorators-legacy', 'classProperties'],
                errorRecovery: true,
            });

            let handlerBody: t.Node | null = null;

            traverse(ast, {
                // Look for: { handlerName: (req, res) => { ... } }
                ObjectProperty(path) {
                    if (handlerBody) return; // already found
                    if (!t.isIdentifier(path.node.key, { name: handlerName })) return;

                    const value = path.node.value;
                    if (t.isArrowFunctionExpression(value) || t.isFunctionExpression(value)) {
                        handlerBody = value.body;
                    }
                },

                // Look for: function handlerName(req, res) { ... }
                FunctionDeclaration(path) {
                    if (handlerBody) return;
                    if (t.isIdentifier(path.node.id, { name: handlerName })) {
                        handlerBody = path.node.body;
                    }
                },

                // Look for: const handlerName = (req, res) => { ... }
                VariableDeclarator(path) {
                    if (handlerBody) return;
                    if (!t.isIdentifier(path.node.id, { name: handlerName })) return;
                    const init = path.node.init;
                    if (t.isArrowFunctionExpression(init) || t.isFunctionExpression(init)) {
                        handlerBody = init.body;
                    }
                },
            });

            return handlerBody;
        } catch {
            return null;
        }
    }

    // ─── Mount handling ──────────────────────────────────────────────────

    private handleRouterMount(node: t.CallExpression): void {
        const firstArg = node.arguments[0];
        if (!t.isStringLiteral(firstArg)) return;

        const prefix = firstArg.value;
        const routerArg = node.arguments[node.arguments.length - 1];

        if (t.isIdentifier(routerArg)) {
            const requirePath = this.requireMap.get(routerArg.name);
            const resolvedFile = requirePath ? this.resolveRequirePath(requirePath) : undefined;

            this.mounts.push({
                prefix,
                variableName: routerArg.name,
                requirePath: requirePath,
                resolvedFile: resolvedFile ?? undefined,
            });
        }
    }

    // ─── Middleware extraction ────────────────────────────────────────────

    private extractMiddlewares(args: t.Node[]): string[] {
        const middlewares: string[] = [];
        for (const arg of args) {
            if (t.isIdentifier(arg)) {
                middlewares.push(arg.name);
            } else if (t.isCallExpression(arg) && t.isIdentifier(arg.callee)) {
                middlewares.push(arg.callee.name);
            } else if (
                t.isCallExpression(arg) &&
                t.isMemberExpression(arg.callee) &&
                t.isIdentifier(arg.callee.object) &&
                t.isIdentifier(arg.callee.property)
            ) {
                middlewares.push(`${arg.callee.object.name}.${arg.callee.property.name}`);
            }
        }
        return middlewares;
    }

    // ─── Parameter inference ─────────────────────────────────────────────

    private inferParameters(
        routePath: string,
        handlerBody?: t.Node,
        handlerFile?: string,
        handlerName?: string,
    ): RouteParameters {
        const params: RouteParameters = {
            path: {},
            query: {},
            body: {},
            headers: {},
        };

        // 1. Extract path parameters: /users/:id → { id: { type: 'string', required: true } }
        const pathParamRegex = /:([\w]+)/g;
        let match;
        while ((match = pathParamRegex.exec(routePath)) !== null) {
            params.path![match[1]] = { type: 'string', required: true };
        }

        // 2. Analyze handler body for req.query, req.body, req.params usage
        if (handlerBody && t.isBlockStatement(handlerBody)) {
            this.analyzeHandlerBody(handlerBody, params);
        }

        return params;
    }

    private analyzeHandlerBody(body: t.BlockStatement, params: RouteParameters): void {
        this.walkNode(body, (node: t.Node) => {
            // req.query.something or req.body.something
            if (t.isMemberExpression(node)) {
                const queryProp = this.extractReqProperty(node, 'query');
                if (queryProp) {
                    params.query![queryProp] = { type: 'string', required: false };
                }

                const bodyProp = this.extractReqProperty(node, 'body');
                if (bodyProp) {
                    params.body![bodyProp] = { type: 'any', required: false };
                }

                const paramProp = this.extractReqProperty(node, 'params');
                if (paramProp && !params.path![paramProp]) {
                    params.path![paramProp] = { type: 'string', required: true };
                }

                const headerProp = this.extractReqProperty(node, 'headers');
                if (headerProp) {
                    params.headers![headerProp] = { type: 'string', required: false };
                }
            }

            // Handle destructuring: const { name, email } = req.body;
            if (t.isVariableDeclarator(node)) {
                if (!t.isObjectPattern(node.id)) return;
                if (!t.isMemberExpression(node.init)) return;
                if (!t.isIdentifier(node.init.object)) return;
                if (node.init.object.name !== 'req') return;
                if (!t.isIdentifier(node.init.property)) return;

                const source = node.init.property.name as 'body' | 'query' | 'params';
                const target = source === 'params'
                    ? params.path!
                    : source === 'body'
                        ? params.body!
                        : source === 'query'
                            ? params.query!
                            : null;

                if (!target) return;

                for (const prop of node.id.properties) {
                    if (t.isObjectProperty(prop) && t.isIdentifier(prop.key)) {
                        if (!target[prop.key.name]) {
                            target[prop.key.name] = {
                                type: source === 'params' ? 'string' : 'any',
                                required: source === 'params',
                            };
                        }
                    } else if (t.isRestElement(prop)) {
                        // skip rest elements
                    }
                }
            }
        });
    }

    /**
     * Simple recursive AST walker — avoids Babel traverse scope requirements
     */
    private walkNode(node: t.Node, visitor: (n: t.Node) => void): void {
        visitor(node);
        for (const key of Object.keys(node)) {
            if (key === 'type' || key === 'loc' || key === 'start' || key === 'end'
                || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments') {
                continue;
            }
            const child = (node as unknown as Record<string, unknown>)[key];
            if (child && typeof child === 'object') {
                if (Array.isArray(child)) {
                    for (const item of child) {
                        if (item && typeof item === 'object' && 'type' in item) {
                            this.walkNode(item as t.Node, visitor);
                        }
                    }
                } else if ('type' in child) {
                    this.walkNode(child as t.Node, visitor);
                }
            }
        }
    }

    private extractReqProperty(node: t.MemberExpression, prop: string): string | null {
        // Match: req.{prop}.something
        if (!t.isMemberExpression(node.object)) return null;
        if (!t.isIdentifier(node.object.object)) return null;
        if (node.object.object.name !== 'req') return null;
        if (!t.isIdentifier(node.object.property)) return null;
        if (node.object.property.name !== prop) return null;

        if (t.isIdentifier(node.property)) return node.property.name;
        if (t.isStringLiteral(node.property)) return node.property.value;
        return null;
    }
}
