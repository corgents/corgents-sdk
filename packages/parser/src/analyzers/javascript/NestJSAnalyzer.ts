// packages/parser/src/analyzers/javascript/NestJSAnalyzer.ts
// Parse NestJS controller decorators via Babel AST

import * as babelParser from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { readFileSync } from 'fs';
import type { Route, HttpMethod, RouteParameters } from '../../types/index.js';

const DECORATOR_METHOD_MAP: Record<string, HttpMethod> = {
    Get: 'GET',
    Post: 'POST',
    Put: 'PUT',
    Patch: 'PATCH',
    Delete: 'DELETE',
    Options: 'OPTIONS',
    Head: 'HEAD',
};

export class NestJSAnalyzer {
    private routes: Route[] = [];

    constructor(private filePath: string) { }

    async analyze(): Promise<Route[]> {
        this.routes = [];
        const code = readFileSync(this.filePath, 'utf-8');

        const ast = babelParser.parse(code, {
            sourceType: 'unambiguous',
            plugins: ['typescript', 'decorators-legacy', 'classProperties', 'classPrivateProperties'],
            errorRecovery: true,
        });

        let controllerPrefix = '';
        const guards: string[] = [];

        traverse(ast, {
            ClassDeclaration: (path) => {
                const node = path.node;
                if (!node.decorators) return;

                // Extract @Controller('/prefix')
                for (const dec of node.decorators) {
                    if (!t.isCallExpression(dec.expression)) continue;
                    if (!t.isIdentifier(dec.expression.callee)) continue;

                    if (dec.expression.callee.name === 'Controller') {
                        const arg = dec.expression.arguments[0];
                        if (t.isStringLiteral(arg)) {
                            controllerPrefix = arg.value;
                        }
                    }

                    // @UseGuards(AuthGuard)
                    if (dec.expression.callee.name === 'UseGuards') {
                        for (const guardArg of dec.expression.arguments) {
                            if (t.isIdentifier(guardArg)) {
                                guards.push(guardArg.name);
                            }
                            if (t.isCallExpression(guardArg) && t.isIdentifier(guardArg.callee)) {
                                guards.push(guardArg.callee.name);
                            }
                        }
                    }
                }
            },

            ClassMethod: (path) => {
                const node = path.node;
                if (!node.decorators) return;

                let method: HttpMethod | undefined;
                let routePath = '';
                const methodGuards: string[] = [...guards]; // inherit class-level guards

                for (const dec of node.decorators) {
                    if (!t.isCallExpression(dec.expression) && !t.isIdentifier(dec.expression)) continue;

                    // @Get(), @Post(), etc.
                    if (t.isCallExpression(dec.expression) && t.isIdentifier(dec.expression.callee)) {
                        const decoratorName = dec.expression.callee.name;

                        if (DECORATOR_METHOD_MAP[decoratorName]) {
                            method = DECORATOR_METHOD_MAP[decoratorName];
                            const arg = dec.expression.arguments[0];
                            if (t.isStringLiteral(arg)) {
                                routePath = arg.value;
                            }
                        }

                        // @UseGuards at method level
                        if (decoratorName === 'UseGuards') {
                            for (const guardArg of dec.expression.arguments) {
                                if (t.isIdentifier(guardArg)) methodGuards.push(guardArg.name);
                            }
                        }
                    }

                    // Handle bare @Get (no parentheses)
                    if (t.isIdentifier(dec.expression) && DECORATOR_METHOD_MAP[dec.expression.name]) {
                        method = DECORATOR_METHOD_MAP[dec.expression.name];
                    }
                }

                if (!method) return;

                // Build full path
                const fullPath = this.joinPaths(controllerPrefix, routePath);

                // Extract parameters from method decorators and TS types
                const parameters = this.extractMethodParams(node);

                const handlerName = t.isIdentifier(node.key) ? node.key.name : undefined;

                this.routes.push({
                    method,
                    path: fullPath,
                    handler: {
                        name: handlerName,
                        file: this.filePath,
                    },
                    middlewares: methodGuards,
                    parameters,
                    source: {
                        file: this.filePath,
                        line: node.loc?.start.line,
                    },
                });
            },
        });

        return this.routes;
    }

    private joinPaths(...parts: string[]): string {
        const joined = parts
            .map((p) => p.replace(/^\/|\/$/g, ''))
            .filter(Boolean)
            .join('/');
        return '/' + joined;
    }

    private extractMethodParams(node: t.ClassMethod): RouteParameters {
        const params: RouteParameters = {
            path: {},
            query: {},
            body: {},
            headers: {},
        };

        for (const param of node.params) {
            if (!t.isIdentifier(param) && !t.isAssignmentPattern(param)) continue;

            const paramNode = t.isAssignmentPattern(param) ? param.left : param;
            if (!t.isIdentifier(paramNode)) continue;

            // Check decorators on parameter
            const decorators = (paramNode as unknown as { decorators?: t.Decorator[] }).decorators;
            if (!decorators) continue;

            for (const dec of decorators) {
                if (!t.isCallExpression(dec.expression)) continue;
                if (!t.isIdentifier(dec.expression.callee)) continue;

                const decoratorName = dec.expression.callee.name;
                const decoratorArg = dec.expression.arguments[0];
                const propName = t.isStringLiteral(decoratorArg) ? decoratorArg.value : paramNode.name;

                switch (decoratorName) {
                    case 'Param':
                        params.path![propName] = { type: 'string', required: true };
                        break;
                    case 'Query':
                        params.query![propName] = { type: 'string', required: false };
                        break;
                    case 'Body':
                        params.body![propName] = { type: 'any', required: false };
                        break;
                    case 'Headers':
                        params.headers![propName] = { type: 'string', required: false };
                        break;
                }
            }
        }

        // Also extract path params from the route path
        const pathMatch = this.routes.length > 0
            ? this.routes[this.routes.length - 1]?.path
            : undefined;

        return params;
    }
}
