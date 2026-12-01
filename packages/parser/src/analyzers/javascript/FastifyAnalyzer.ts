// packages/parser/src/analyzers/javascript/FastifyAnalyzer.ts
// Parse Fastify route definitions via Babel AST

import * as babelParser from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { readFileSync } from 'fs';
import type { Route, HttpMethod, RouteParameters, ParameterSchema } from '../../types/index.js';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];

export class FastifyAnalyzer {
    private routes: Route[] = [];

    constructor(private filePath: string) { }

    async analyze(): Promise<Route[]> {
        this.routes = [];
        const code = readFileSync(this.filePath, 'utf-8');

        const ast = babelParser.parse(code, {
            sourceType: 'unambiguous',
            plugins: ['typescript', 'jsx', 'decorators-legacy', 'classProperties'],
            errorRecovery: true,
        });

        traverse(ast, {
            CallExpression: (path) => {
                const node = path.node;

                // fastify.get('/path', options, handler)
                if (this.isFastifyRoute(node)) {
                    const route = this.extractShorthandRoute(node);
                    if (route) this.routes.push(route);
                }

                // fastify.route({ method, url, handler, schema })
                if (this.isFastifyRouteMethod(node)) {
                    const route = this.extractFullRoute(node);
                    if (route) this.routes.push(route);
                }
            },
        });

        return this.routes;
    }

    private isFastifyRoute(node: t.CallExpression): boolean {
        if (!t.isMemberExpression(node.callee)) return false;
        if (!t.isIdentifier(node.callee.property)) return false;
        return HTTP_METHODS.includes(node.callee.property.name);
    }

    private isFastifyRouteMethod(node: t.CallExpression): boolean {
        if (!t.isMemberExpression(node.callee)) return false;
        if (!t.isIdentifier(node.callee.property)) return false;
        return node.callee.property.name === 'route';
    }

    private extractShorthandRoute(node: t.CallExpression): Route | null {
        const callee = node.callee as t.MemberExpression;
        const method = (callee.property as t.Identifier).name.toUpperCase() as HttpMethod;

        const pathArg = node.arguments[0];
        if (!t.isStringLiteral(pathArg)) return null;
        const routePath = pathArg.value;

        // Second arg can be options object or handler
        let schemaObj: t.ObjectExpression | undefined;
        let handlerName: string | undefined;

        for (let i = 1; i < node.arguments.length; i++) {
            const arg = node.arguments[i];
            if (t.isObjectExpression(arg)) {
                // Check if it has a 'schema' property
                const schemaProp = arg.properties.find(
                    (p) => t.isObjectProperty(p) && t.isIdentifier(p.key, { name: 'schema' })
                );
                if (schemaProp && t.isObjectProperty(schemaProp) && t.isObjectExpression(schemaProp.value)) {
                    schemaObj = schemaProp.value;
                }
            }
            if (t.isIdentifier(arg)) {
                handlerName = arg.name;
            }
        }

        const parameters = this.inferParameters(routePath, schemaObj);

        return {
            method,
            path: routePath,
            handler: {
                name: handlerName,
                file: this.filePath,
            },
            middlewares: [],
            parameters,
            source: {
                file: this.filePath,
                line: node.loc?.start.line,
            },
        };
    }

    private extractFullRoute(node: t.CallExpression): Route | null {
        const optionsArg = node.arguments[0];
        if (!t.isObjectExpression(optionsArg)) return null;

        let method: HttpMethod = 'GET';
        let routePath: string | undefined;
        let handlerName: string | undefined;
        let schemaObj: t.ObjectExpression | undefined;

        for (const prop of optionsArg.properties) {
            if (!t.isObjectProperty(prop) || !t.isIdentifier(prop.key)) continue;

            switch (prop.key.name) {
                case 'method':
                    if (t.isStringLiteral(prop.value)) {
                        method = prop.value.value.toUpperCase() as HttpMethod;
                    }
                    break;
                case 'url':
                case 'path':
                    if (t.isStringLiteral(prop.value)) {
                        routePath = prop.value.value;
                    }
                    break;
                case 'handler':
                    if (t.isIdentifier(prop.value)) {
                        handlerName = prop.value.name;
                    }
                    break;
                case 'schema':
                    if (t.isObjectExpression(prop.value)) {
                        schemaObj = prop.value;
                    }
                    break;
            }
        }

        if (!routePath) return null;

        const parameters = this.inferParameters(routePath, schemaObj);

        return {
            method,
            path: routePath,
            handler: {
                name: handlerName,
                file: this.filePath,
            },
            middlewares: [],
            parameters,
            source: {
                file: this.filePath,
                line: node.loc?.start.line,
            },
        };
    }

    private inferParameters(path: string, schema?: t.ObjectExpression): RouteParameters {
        const params: RouteParameters = {
            path: {},
            query: {},
            body: {},
            headers: {},
        };

        // Extract path parameters: /users/:id
        const pathParamRegex = /:(\w+)/g;
        let match;
        while ((match = pathParamRegex.exec(path)) !== null) {
            params.path![match[1]] = { type: 'string', required: true };
        }

        // Fastify also uses /users/{id} syntax
        const braceParamRegex = /\{(\w+)\}/g;
        while ((match = braceParamRegex.exec(path)) !== null) {
            params.path![match[1]] = { type: 'string', required: true };
        }

        // Extract from Fastify schema object if available
        if (schema) {
            this.extractSchemaParams(schema, params);
        }

        return params;
    }

    private extractSchemaParams(schema: t.ObjectExpression, params: RouteParameters): void {
        for (const prop of schema.properties) {
            if (!t.isObjectProperty(prop) || !t.isIdentifier(prop.key)) continue;

            const target = prop.key.name as 'params' | 'querystring' | 'body' | 'headers';
            const destKey = target === 'params' ? 'path' : target === 'querystring' ? 'query' : target;

            if (!t.isObjectExpression(prop.value)) continue;

            // Look for 'properties' in the JSON Schema object
            const propertiesProp = prop.value.properties.find(
                (p) => t.isObjectProperty(p) && t.isIdentifier(p.key, { name: 'properties' })
            );

            if (propertiesProp && t.isObjectProperty(propertiesProp) && t.isObjectExpression(propertiesProp.value)) {
                for (const schemaProp of propertiesProp.value.properties) {
                    if (!t.isObjectProperty(schemaProp) || !t.isIdentifier(schemaProp.key)) continue;
                    const paramName = schemaProp.key.name;

                    let paramType: ParameterSchema['type'] = 'any';
                    if (t.isObjectExpression(schemaProp.value)) {
                        const typeProp = schemaProp.value.properties.find(
                            (p) => t.isObjectProperty(p) && t.isIdentifier(p.key, { name: 'type' })
                        );
                        if (typeProp && t.isObjectProperty(typeProp) && t.isStringLiteral(typeProp.value)) {
                            paramType = typeProp.value.value as ParameterSchema['type'];
                        }
                    }

                    const dest = params[destKey as keyof RouteParameters]!;
                    dest[paramName] = {
                        type: paramType,
                        required: destKey === 'path',
                    };
                }
            }
        }
    }
}
