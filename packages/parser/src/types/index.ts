// types/index.ts
// Types for the static-analysis pipeline: routes found in source code and the
// rich `Action` schema generated from them.

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS' | 'HEAD';

export interface Route {
    method: HttpMethod;
    path: string;
    handler: {
        name?: string;
        body?: unknown;
        file: string;
    };
    middlewares: string[];
    parameters: RouteParameters;
    authentication?: AuthenticationConfig;
    source: {
        file: string;
        line?: number;
    };
}

export interface RouteParameters {
    path?: Record<string, ParameterSchema>;
    query?: Record<string, ParameterSchema>;
    body?: Record<string, ParameterSchema>;
    headers?: Record<string, ParameterSchema>;
}

export interface ParameterSchema {
    type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'any';
    required?: boolean;
    format?: string;
    description?: string;
    minLength?: number;
    maxLength?: number;
    minimum?: number;
    maximum?: number;
    pattern?: string;
    enum?: unknown[];
    default?: unknown;
    items?: ParameterSchema;
    properties?: Record<string, ParameterSchema>;
}

export interface AuthenticationConfig {
    type: 'none' | 'jwt' | 'oauth' | 'apiKey' | 'basic' | 'session' | 'custom';
    required: boolean;

    // JWT specific
    secretEnv?: string;
    algorithm?: string;

    // OAuth specific
    provider?: string;
    scopes?: string[];

    // API Key / Header specific
    location?: 'header' | 'query' | 'cookie';
    headerName?: string;
    queryParam?: string;
    cookieName?: string;

    // Session specific
    sessionName?: string;

    // General
    middleware?: string;
    format?: string; // e.g. "Bearer <token>"
}

export interface Action {
    id: string;
    version: string;
    description: string;

    method: HttpMethod;
    path: string;

    authentication: AuthenticationConfig;
    parameters: ActionParameterSchema;
    response: Record<string, ResponseSchema>;

    execution: {
        type: 'http' | 'grpc' | 'graphql';
        timeout: number;
        retryable: boolean;
        idempotent: boolean;
    };

    source: {
        file: string;
        line?: number;
        handler?: string;
        framework: string;
    };

    tags: string[];
    createdAt: string;
}

export interface ActionParameterSchema {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
}

export interface ResponseSchema {
    type: string;
    description?: string;
    properties?: Record<string, unknown>;
}

export interface ProjectInfo {
    name: string;
    version: string;
    framework: string;
    rootPath: string;
}

export interface FrameworkInfo {
    name: string;
    version?: string;
    entryPoint: string;
    configFiles: string[];
}

export interface ParserConfig {
    project: {
        name: string;
        version: string;
    };
    include?: string[];
    exclude?: string[];
    output?: string;
    framework?: string; // override auto-detection
    openapi?: string;   // path or URL to OpenAPI/Swagger spec (bypasses AST parsing)
}

export interface AuthPattern {
    type: 'jwt' | 'oauth' | 'apiKey' | 'session' | 'basic' | 'custom';
    middleware?: string;
    location?: 'header' | 'cookie' | 'query';
    headerName?: string;
    cookieName?: string;
    secretEnv?: string;
    scope?: string[];
    provider?: string;
}

export interface AuthConfig {
    global?: AuthPattern;
    routeSpecific: Map<string, AuthPattern>;
}

export interface ParseResult {
    actions: Action[];
    frameworks: FrameworkInfo[];
    statistics: {
        total: number;
        byMethod: Record<string, number>;
        authenticated: number;
        public: number;
    };
    generatedAt: string;
}

// ─── Manifest + runtime types ───
// These are defined once in @corgents/core (the runtime that consumes them) and
// re-exported here so existing `import { CorgentsAction } from '@corgents/parser'`
// keeps working.

export type {
    CorgentsAction,
    CorgentsJSON,
    CorgentsParamDef,
    AuthCredential,
    AuthVault,
    ClientContextConfig,
    EndUserInfo,
    ActionContext,
    ExecutionRequest,
    ExecutionResult,
} from '@corgents/core';
