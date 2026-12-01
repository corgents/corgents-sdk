// packages/parser/src/generators/MCPGenerator.ts
// Generate MCP (Model Context Protocol) tool definitions from Action schemas

import type { Action, ActionParameterSchema } from '../types/index.js';

export interface MCPTool {
    name: string;
    description: string;
    inputSchema: {
        type: 'object';
        properties: Record<string, unknown>;
        required?: string[];
    };
}

export interface MCPServerConfig {
    name: string;
    version: string;
    tools: MCPTool[];
}

export class MCPGenerator {
    /**
     * Generate MCP tool definitions from actions
     */
    generate(
        actions: Action[],
        serverName: string,
        serverVersion: string
    ): MCPServerConfig {
        return {
            name: serverName,
            version: serverVersion,
            tools: actions.map((action) => this.actionToTool(action)),
        };
    }

    private actionToTool(action: Action): MCPTool {
        const inputProperties: Record<string, unknown> = {};
        const required: string[] = [];

        const params = action.parameters as ActionParameterSchema;

        // Flatten path, query, body into a single input schema for MCP
        if (params.properties.path) {
            const pathProps = params.properties.path as { properties?: Record<string, unknown>; required?: string[] };
            if (pathProps.properties) {
                for (const [name, schema] of Object.entries(pathProps.properties)) {
                    inputProperties[name] = {
                        ...(schema as Record<string, unknown>),
                        description: `Path parameter: ${name}`,
                    };
                    required.push(name);
                }
            }
        }

        if (params.properties.query) {
            const queryProps = params.properties.query as { properties?: Record<string, unknown> };
            if (queryProps.properties) {
                for (const [name, schema] of Object.entries(queryProps.properties)) {
                    inputProperties[name] = {
                        ...(schema as Record<string, unknown>),
                        description: `Query parameter: ${name}`,
                    };
                }
            }
        }

        if (params.properties.body) {
            const bodyProps = params.properties.body as { properties?: Record<string, unknown> };
            if (bodyProps.properties) {
                for (const [name, schema] of Object.entries(bodyProps.properties)) {
                    inputProperties[name] = {
                        ...(schema as Record<string, unknown>),
                        description: `Body field: ${name}`,
                    };
                }
            }
        }

        // Add auth hint if required
        if (action.authentication.required) {
            const authHint = action.authentication.type === 'jwt'
                ? 'JWT Bearer token'
                : action.authentication.type === 'apiKey'
                    ? 'API Key'
                    : 'Authentication credential';

            inputProperties['_auth_token'] = {
                type: 'string',
                description: `${authHint} (required for this action)`,
            };
            required.push('_auth_token');
        }

        return {
            name: action.id,
            description: this.buildToolDescription(action),
            inputSchema: {
                type: 'object',
                properties: inputProperties,
                ...(required.length > 0 ? { required } : {}),
            },
        };
    }

    private buildToolDescription(action: Action): string {
        const parts: string[] = [action.description];

        if (action.authentication.required) {
            parts.push(`🔐 Requires ${action.authentication.type} authentication.`);
        }

        if (action.execution.retryable) {
            parts.push('♻️ Safe to retry.');
        }

        return parts.join(' ');
    }
}
