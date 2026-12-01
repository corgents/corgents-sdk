// packages/parser/src/detectors/AuthPatternMatcher.ts
// Project-wide auth detection from env vars, config files, and global middleware

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import type { AuthConfig, AuthPattern } from '../types/index.js';
import { ASTWalker } from '../core/ASTWalker.js';
import * as t from '@babel/types';

export class AuthPatternMatcher {
    private config: AuthConfig = {
        routeSpecific: new Map(),
    };

    /**
     * Detect authentication patterns across the entire project
     */
    async analyzeProject(projectRoot: string): Promise<AuthConfig> {
        // 1. Check environment variables for auth secrets
        await this.detectAuthFromEnv(projectRoot);

        // 2. Check for global middleware in entry files
        await this.detectGlobalAuth(projectRoot);

        // 3. Check config files for auth settings
        await this.detectAuthFromConfig(projectRoot);

        return this.config;
    }

    private async detectAuthFromEnv(projectRoot: string): Promise<void> {
        const envVars = this.parseEnvFile(join(projectRoot, '.env'));
        const envExampleVars = this.parseEnvFile(join(projectRoot, '.env.example'));
        const allVars = { ...envExampleVars, ...envVars };

        // JWT detection
        const jwtKeys = ['JWT_SECRET', 'JWT_PRIVATE_KEY', 'JWT_KEY', 'ACCESS_TOKEN_SECRET', 'TOKEN_SECRET'];
        for (const key of jwtKeys) {
            if (allVars[key] !== undefined) {
                this.config.global = {
                    type: 'jwt',
                    secretEnv: key,
                    location: 'header',
                    headerName: 'Authorization',
                };
                return; // JWT takes priority
            }
        }

        // OAuth detection
        const oauthProviders: Record<string, string> = {
            'GOOGLE_CLIENT_ID': 'google',
            'GITHUB_CLIENT_ID': 'github',
            'FACEBOOK_APP_ID': 'facebook',
            'AUTH0_DOMAIN': 'auth0',
            'OAUTH_CLIENT_ID': 'custom',
        };
        for (const [envKey, provider] of Object.entries(oauthProviders)) {
            if (allVars[envKey] !== undefined) {
                this.config.global = {
                    type: 'oauth',
                    provider,
                };
                return;
            }
        }

        // API Key detection
        const apiKeyNames = ['API_KEY', 'API_SECRET', 'X_API_KEY'];
        for (const key of apiKeyNames) {
            if (allVars[key] !== undefined) {
                this.config.global = {
                    type: 'apiKey',
                    secretEnv: key,
                    location: 'header',
                    headerName: 'X-API-Key',
                };
                return;
            }
        }
    }

    private async detectGlobalAuth(projectRoot: string): Promise<void> {
        // Look for app.use(auth) patterns in common entry files
        const entryFiles = [
            'src/app.ts', 'src/server.ts', 'src/index.ts',
            'app.ts', 'server.ts', 'index.ts',
            'app.js', 'server.js', 'index.js',
        ];

        for (const file of entryFiles) {
            const fullPath = join(projectRoot, file);
            if (!existsSync(fullPath)) continue;

            try {
                const ast = ASTWalker.parseFile(fullPath);
                this.analyzeGlobalMiddleware(ast);
            } catch {
                // Skip unparseable files
            }
        }
    }

    private analyzeGlobalMiddleware(ast: t.File): void {
        const authKeywords = ['auth', 'authenticate', 'passport', 'jwt', 'guard', 'protect'];

        ASTWalker.traverse(ast, {
            CallExpression: (path) => {
                const node = path.node;

                // Detect app.use(someAuthMiddleware)
                if (
                    t.isMemberExpression(node.callee) &&
                    t.isIdentifier(node.callee.property, { name: 'use' })
                ) {
                    for (const arg of node.arguments) {
                        let name: string | undefined;

                        if (t.isIdentifier(arg)) {
                            name = arg.name;
                        } else if (t.isCallExpression(arg) && t.isIdentifier(arg.callee)) {
                            name = arg.callee.name;
                        } else if (
                            t.isCallExpression(arg) &&
                            t.isMemberExpression(arg.callee) &&
                            t.isIdentifier(arg.callee.object)
                        ) {
                            name = `${arg.callee.object.name}.${t.isIdentifier(arg.callee.property) ? arg.callee.property.name : ''
                                }`;
                        }

                        if (name && authKeywords.some((kw) => name!.toLowerCase().includes(kw))) {
                            if (name.toLowerCase().includes('passport')) {
                                this.config.global = {
                                    type: 'oauth',
                                    middleware: name,
                                };
                            } else if (name.toLowerCase().includes('jwt')) {
                                this.config.global = {
                                    type: 'jwt',
                                    middleware: name,
                                    location: 'header',
                                    headerName: 'Authorization',
                                };
                            } else {
                                this.config.global = {
                                    type: 'custom',
                                    middleware: name,
                                };
                            }
                        }
                    }
                }
            },
        });
    }

    private async detectAuthFromConfig(projectRoot: string): Promise<void> {
        // Check for next-auth config
        const nextAuthPaths = [
            'pages/api/auth/[...nextauth].ts',
            'app/api/auth/[...nextauth]/route.ts',
            'src/pages/api/auth/[...nextauth].ts',
        ];
        for (const p of nextAuthPaths) {
            if (existsSync(join(projectRoot, p))) {
                this.config.global = { type: 'oauth', provider: 'next-auth' };
                return;
            }
        }
    }

    private parseEnvFile(path: string): Record<string, string> {
        if (!existsSync(path)) return {};

        try {
            const content = readFileSync(path, 'utf-8');
            const vars: Record<string, string> = {};

            for (const line of content.split('\n')) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) continue;

                const match = trimmed.match(/^([^=]+)=(.*)$/);
                if (match) {
                    const key = match[1].trim();
                    let value = match[2].trim();
                    // Remove surrounding quotes
                    if ((value.startsWith('"') && value.endsWith('"')) ||
                        (value.startsWith("'") && value.endsWith("'"))) {
                        value = value.slice(1, -1);
                    }
                    vars[key] = value;
                }
            }

            return vars;
        } catch {
            return {};
        }
    }
}
