// packages/parser/src/generators/ActionSchemaGenerator.ts
// Convert Route[] into executable Action schemas

import type { Route, AuthenticationConfig, Action, ActionParameterSchema, ResponseSchema, ProjectInfo } from '../types/index.js';

export class ActionSchemaGenerator {
    /**
     * Generate Action schemas from routes
     */
    generate(
        routes: Route[],
        globalAuth: AuthenticationConfig,
        projectInfo: ProjectInfo
    ): Action[] {
        return routes.map((route) =>
            this.generateAction(route, globalAuth, projectInfo)
        );
    }

    private generateAction(
        route: Route,
        globalAuth: AuthenticationConfig,
        projectInfo: ProjectInfo
    ): Action {
        const actionId = this.generateActionId(route);

        return {
            id: actionId,
            version: '1.0.0',
            description: this.generateDescription(route),

            method: route.method,
            path: route.path,

            authentication: this.mergeAuth(route.authentication, globalAuth),

            parameters: this.generateParameterSchema(route.parameters),

            response: this.generateResponseSchema(route.method),

            execution: {
                type: 'http',
                timeout: 30000,
                retryable: route.method === 'GET',
                idempotent: ['GET', 'PUT', 'DELETE'].includes(route.method),
            },

            source: {
                file: route.source.file,
                line: route.source.line,
                handler: route.handler.name,
                framework: projectInfo.framework,
            },

            tags: this.generateTags(route),
            createdAt: new Date().toISOString(),
        };
    }

    private generateActionId(route: Route): string {
        // /api/users/:id  +  GET  →  users_get_by_id
        // /api/users      +  POST →  users_post
        // /health         +  GET  →  health_get

        const pathParts = route.path
            .replace(/^\/api\//, '/')
            .replace(/^\//, '')
            .split('/')
            .filter(Boolean);

        const resource = pathParts
            .filter((p) => !p.startsWith(':'))
            .join('_') || 'root';

        const method = route.method.toLowerCase();

        const paramNames = pathParts
            .filter((p) => p.startsWith(':'))
            .map((p) => p.replace(':', ''));

        if (paramNames.length > 0) {
            return `${resource}_${method}_by_${paramNames.join('_and_')}`;
        }

        return `${resource}_${method}`;
    }



    private generateDescription(route: Route): string {
        const hasPathParams = route.path.includes(':');
        const hasBody = route.parameters.body && Object.keys(route.parameters.body).length > 0;
        const hasQuery = route.parameters.query && Object.keys(route.parameters.query).length > 0;

        let desc = `${route.method} ${route.path}`;

        if (hasPathParams) {
            const params = route.path.match(/:(\w+)/g)?.map((p) => p.slice(1)) ?? [];
            desc += ` (path params: ${params.join(', ')})`;
        }

        if (hasBody) {
            const fields = Object.keys(route.parameters.body!);
            desc += ` | body: ${fields.join(', ')}`;
        }

        if (hasQuery) {
            const fields = Object.keys(route.parameters.query!);
            desc += ` | query: ${fields.join(', ')}`;
        }

        return desc;
    }

    private mergeAuth(
        routeAuth?: AuthenticationConfig,
        globalAuth?: AuthenticationConfig
    ): AuthenticationConfig {
        if (routeAuth && routeAuth.type !== 'none') return routeAuth;
        if (globalAuth && globalAuth.type !== 'none') return globalAuth;
        return { type: 'none', required: false };
    }

    private generateParameterSchema(params: Route['parameters']): ActionParameterSchema {
        const schema: ActionParameterSchema = {
            type: 'object',
            properties: {},
            required: [],
        };

        if (params.path && Object.keys(params.path).length > 0) {
            schema.properties.path = {
                type: 'object',
                properties: params.path,
                required: Object.keys(params.path),
            };
            schema.required!.push('path');
        }

        if (params.query && Object.keys(params.query).length > 0) {
            schema.properties.query = {
                type: 'object',
                properties: params.query,
            };
        }

        if (params.body && Object.keys(params.body).length > 0) {
            schema.properties.body = {
                type: 'object',
                properties: params.body,
            };
            schema.required!.push('body');
        }

        if (params.headers && Object.keys(params.headers).length > 0) {
            schema.properties.headers = {
                type: 'object',
                properties: params.headers,
            };
        }

        return schema;
    }

    private generateResponseSchema(method: string): Record<string, ResponseSchema> {
        const responses: Record<string, ResponseSchema> = {
            '200': {
                type: 'object',
                description: 'Successful response',
            },
        };

        if (method === 'POST') {
            responses['201'] = {
                type: 'object',
                description: 'Resource created',
            };
        }

        responses['400'] = {
            type: 'object',
            description: 'Bad request',
            properties: { error: { type: 'string' } },
        };

        responses['401'] = {
            type: 'object',
            description: 'Unauthorized',
            properties: { error: { type: 'string' } },
        };

        responses['500'] = {
            type: 'object',
            description: 'Internal server error',
            properties: { error: { type: 'string' } },
        };

        return responses;
    }

    private generateTags(route: Route): string[] {
        const tags: string[] = [];

        // Extract resource from path
        const match = route.path.match(/^\/(?:api\/)?([^\/]+)/);
        if (match) tags.push(match[1]);

        tags.push(route.method.toLowerCase());

        if (route.authentication?.required) {
            tags.push('authenticated');
        } else {
            tags.push('public');
        }

        // Heuristic for Auth/Login actions
        const lowerPath = route.path.toLowerCase();
        if (lowerPath.includes('/login') || lowerPath.includes('/signin') || lowerPath.includes('/auth')) {
            tags.push('auth');
            if (route.method === 'POST') {
                tags.push('login');
            }
        }

        return Array.from(new Set(tags)); // Unique tags
    }
}
