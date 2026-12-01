// packages/parser/src/analyzers/universal/OpenAPIAnalyzer.ts
// Universal OpenAPI 3.x / Swagger 2.x → Corgents Action[] converter.
// Bypasses framework-specific AST analysis entirely.

import { readFileSync } from 'fs';
import { resolve } from 'path';
import type {
    Action,
    ActionParameterSchema,
    AuthenticationConfig,
    HttpMethod,
    ResponseSchema,
} from '../../types/index.js';

/** Minimal shape of an OpenAPI 3.x spec (only the fields we need) */
interface OpenAPISpec {
    openapi?: string;      // "3.x.x"
    swagger?: string;      // "2.0"
    info?: { title?: string; version?: string; description?: string };
    servers?: Array<{ url: string }>;
    paths: Record<string, Record<string, OpenAPIOperation>>;
    components?: { securitySchemes?: Record<string, OpenAPISecurityScheme> };
    securityDefinitions?: Record<string, OpenAPISecurityScheme>; // Swagger 2.0
}

interface OpenAPIOperation {
    operationId?: string;
    summary?: string;
    description?: string;
    parameters?: OpenAPIParameter[];
    requestBody?: {
        required?: boolean;
        content?: Record<string, { schema?: JSONSchema }>;
    };
    security?: Array<Record<string, string[]>>;
    tags?: string[];
    responses?: Record<string, unknown>;
}

interface OpenAPIParameter {
    name: string;
    in: 'path' | 'query' | 'header' | 'cookie';
    required?: boolean;
    description?: string;
    schema?: { type?: string; format?: string; description?: string };
    type?: string; // Swagger 2.0
}

interface JSONSchema {
    type?: string;
    properties?: Record<string, JSONSchema>;
    required?: string[];
    description?: string;
    items?: JSONSchema;
    $ref?: string;
}

interface OpenAPISecurityScheme {
    type: string;
    scheme?: string;
    bearerFormat?: string;
    name?: string;
    in?: string;
}

const HTTP_METHODS: string[] = ['get', 'post', 'put', 'delete', 'patch', 'head', 'options'];
const IGNORED_PATHS = ['/documentation', '/admin', '/_health', '/swagger'];

export class OpenAPIAnalyzer {
    /**
     * Analyze an OpenAPI spec and return Corgents Actions.
     * @param specPath  Absolute or relative file path to the spec JSON/YAML
     * @param projectRoot  Project root for resolving relative paths
     */
    async analyze(specPath: string, projectRoot: string): Promise<Action[]> {
        const spec = await this.loadSpec(specPath, projectRoot);
        const actions: Action[] = [];
        const globalSecurity = this.resolveGlobalSecurity(spec);

        for (const [path, methods] of Object.entries(spec.paths)) {
            // Skip non-API paths
            if (IGNORED_PATHS.some((ip) => path.startsWith(ip))) continue;

            for (const [method, operation] of Object.entries(methods)) {
                if (!HTTP_METHODS.includes(method.toLowerCase())) continue;

                const action = this.operationToAction(
                    path,
                    method.toUpperCase() as HttpMethod,
                    operation,
                    spec,
                    globalSecurity,
                );
                actions.push(action);
            }
        }

        return actions;
    }

    // ─── Private ──────────────────────────────────────────────────────────────

    private async loadSpec(specPath: string, projectRoot: string): Promise<OpenAPISpec> {
        let raw: string;

        if (specPath.startsWith('http://') || specPath.startsWith('https://')) {
            // Fetch from URL
            const response = await fetch(specPath, { signal: AbortSignal.timeout(15000) });
            if (!response.ok) {
                throw new Error(`Failed to fetch OpenAPI spec from ${specPath}: HTTP ${response.status}`);
            }
            raw = await response.text();
        } else {
            // Read from disk
            const absPath = resolve(projectRoot, specPath);
            raw = readFileSync(absPath, 'utf-8');
        }

        // Parse JSON (YAML support can be added later)
        try {
            return JSON.parse(raw) as OpenAPISpec;
        } catch {
            throw new Error(`Failed to parse OpenAPI spec as JSON. If using YAML, convert to JSON first.`);
        }
    }

    private operationToAction(
        path: string,
        method: HttpMethod,
        op: OpenAPIOperation,
        spec: OpenAPISpec,
        globalSecurity: AuthenticationConfig,
    ): Action {
        const actionId = this.generateActionId(path, method, op.operationId);
        const description = this.generateDescription(path, method, op);
        const parameters = this.extractParameters(op, spec);
        const authentication = this.resolveAuth(op, spec, globalSecurity);
        const tags = this.generateTags(path, method, op);

        return {
            id: actionId,
            version: spec.info?.version || '1.0.0',
            description,
            method,
            path,
            authentication,
            parameters,
            response: this.generateResponseSchema(method),
            execution: {
                type: 'http',
                timeout: 30000,
                retryable: method === 'GET',
                idempotent: ['GET', 'PUT', 'DELETE'].includes(method),
            },
            source: {
                file: 'openapi',
                framework: 'openapi',
            },
            tags,
            createdAt: new Date().toISOString(),
        };
    }

    /**
     * Generate a stable, readable action ID.
     * Priority: operationId > path+method derivation
     */
    private generateActionId(path: string, method: HttpMethod, operationId?: string): string {
        if (operationId) {
            // Sanitize operationId: lowercase, replace dots/spaces with underscores
            return operationId.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
        }

        // Derive from path + method (same logic as ActionSchemaGenerator)
        const parts = path
            .replace(/^\/api\//, '/')
            .replace(/^\/{/, '{')   // handle {param} style
            .replace(/^\//, '')
            .split('/')
            .filter(Boolean);

        const resource = parts
            .filter((p) => !p.startsWith(':') && !p.startsWith('{'))
            .join('_') || 'root';

        const paramNames = parts
            .filter((p) => p.startsWith(':') || p.startsWith('{'))
            .map((p) => p.replace(/[:{}\s]/g, ''));

        const m = method.toLowerCase();
        if (paramNames.length > 0) {
            return `${resource}_${m}_by_${paramNames.join('_and_')}`;
        }
        return `${resource}_${m}`;
    }

    private generateDescription(path: string, method: HttpMethod, op: OpenAPIOperation): string {
        const parts: string[] = [];

        // Start with summary or basic route info
        if (op.summary) {
            parts.push(op.summary);
        } else {
            parts.push(`${method} ${path}`);
        }

        // Add parameter hints
        const pathParams = (op.parameters || []).filter((p) => p.in === 'path');
        if (pathParams.length > 0) {
            parts.push(`(path params: ${pathParams.map((p) => p.name).join(', ')})`);
        }

        return parts.join(' | ');
    }

    /**
     * Extract all parameters (path, query, body) from an OpenAPI operation.
     */
    private extractParameters(op: OpenAPIOperation, spec: OpenAPISpec): ActionParameterSchema {
        const schema: ActionParameterSchema = {
            type: 'object',
            properties: {},
            required: [],
        };

        const pathProps: Record<string, unknown> = {};
        const queryProps: Record<string, unknown> = {};
        const bodyProps: Record<string, unknown> = {};
        const bodyRequired: string[] = [];

        // 1. Extract path & query parameters
        for (const param of op.parameters || []) {
            const paramDef = {
                type: param.schema?.type || param.type || 'string',
                description: param.description || param.schema?.description || `The ${param.name} parameter`,
                required: param.required ?? (param.in === 'path'),
            };

            if (param.in === 'path') {
                pathProps[param.name] = paramDef;
            } else if (param.in === 'query') {
                queryProps[param.name] = paramDef;
            }
            // Skip header/cookie params (handled by auth)
        }

        // 2. Extract request body (OpenAPI 3.x)
        if (op.requestBody?.content) {
            const jsonContent = op.requestBody.content['application/json'];
            if (jsonContent?.schema) {
                const resolved = this.resolveSchema(jsonContent.schema, spec);
                if (resolved.properties) {
                    for (const [name, propSchema] of Object.entries(resolved.properties)) {
                        bodyProps[name] = {
                            type: propSchema.type || 'string',
                            description: propSchema.description || `The ${name} field`,
                        };
                    }
                }
                if (resolved.required) {
                    bodyRequired.push(...resolved.required);
                }
            }
        }

        // 3. Build the ActionParameterSchema
        if (Object.keys(pathProps).length > 0) {
            schema.properties.path = {
                type: 'object',
                properties: pathProps,
                required: Object.keys(pathProps),
            };
            schema.required!.push('path');
        }

        if (Object.keys(queryProps).length > 0) {
            schema.properties.query = {
                type: 'object',
                properties: queryProps,
            };
        }

        if (Object.keys(bodyProps).length > 0) {
            schema.properties.body = {
                type: 'object',
                properties: bodyProps,
                ...(bodyRequired.length > 0 ? { required: bodyRequired } : {}),
            };
            schema.required!.push('body');
        }

        return schema;
    }

    /**
     * Very simple $ref resolver — handles `#/components/schemas/X` refs.
     */
    private resolveSchema(schema: JSONSchema, spec: OpenAPISpec): JSONSchema {
        if (!schema.$ref) return schema;

        const refPath = schema.$ref.replace('#/', '').split('/');
        let current: any = spec;
        for (const segment of refPath) {
            current = current?.[segment];
        }
        return (current as JSONSchema) || schema;
    }

    private resolveGlobalSecurity(spec: OpenAPISpec): AuthenticationConfig {
        const schemes = spec.components?.securitySchemes || spec.securityDefinitions;
        if (!schemes) return { type: 'none', required: false };

        // Check for Bearer JWT
        for (const scheme of Object.values(schemes)) {
            if (scheme.type === 'http' && scheme.scheme === 'bearer') {
                return { type: 'jwt', required: true };
            }
            if (scheme.type === 'apiKey') {
                return {
                    type: 'apiKey',
                    required: true,
                    headerName: scheme.in === 'header' ? scheme.name : undefined,
                    queryParam: scheme.in === 'query' ? scheme.name : undefined,
                };
            }
        }

        return { type: 'none', required: false };
    }

    private resolveAuth(
        op: OpenAPIOperation,
        spec: OpenAPISpec,
        globalSecurity: AuthenticationConfig,
    ): AuthenticationConfig {
        // If the operation explicitly declares empty security, it's public
        if (op.security && op.security.length === 0) {
            return { type: 'none', required: false };
        }

        // If operation has its own security, resolve it
        if (op.security && op.security.length > 0) {
            const schemes = spec.components?.securitySchemes || spec.securityDefinitions;
            if (schemes) {
                const schemeName = Object.keys(op.security[0])[0];
                const scheme = schemes[schemeName];
                if (scheme) {
                    if (scheme.type === 'http' && scheme.scheme === 'bearer') {
                        return { type: 'jwt', required: true };
                    }
                    if (scheme.type === 'apiKey') {
                        return {
                            type: 'apiKey',
                            required: true,
                            headerName: scheme.in === 'header' ? scheme.name : undefined,
                        };
                    }
                }
            }
        }

        // Fall back to global security
        return globalSecurity;
    }

    private generateTags(path: string, method: HttpMethod, op: OpenAPIOperation): string[] {
        const tags: string[] = [];

        // Use OpenAPI tags if present
        if (op.tags?.length) {
            tags.push(...op.tags.map((t) => t.toLowerCase().replace(/\s+/g, '-')));
        } else {
            // Extract resource from path
            const match = path.match(/^\/(?:api\/)?([^\/]+)/);
            if (match) tags.push(match[1].replace(/[{}:]/g, ''));
        }

        tags.push(method.toLowerCase());
        return Array.from(new Set(tags));
    }

    private generateResponseSchema(method: string): Record<string, ResponseSchema> {
        const responses: Record<string, ResponseSchema> = {
            '200': { type: 'object', description: 'Successful response' },
        };
        if (method === 'POST') {
            responses['201'] = { type: 'object', description: 'Resource created' };
        }
        responses['400'] = { type: 'object', description: 'Bad request', properties: { error: { type: 'string' } } };
        responses['401'] = { type: 'object', description: 'Unauthorized', properties: { error: { type: 'string' } } };
        responses['500'] = { type: 'object', description: 'Internal server error', properties: { error: { type: 'string' } } };
        return responses;
    }
}
