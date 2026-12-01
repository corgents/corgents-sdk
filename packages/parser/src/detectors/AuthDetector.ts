// packages/parser/src/detectors/AuthDetector.ts
// Detect authentication patterns from AST analysis

import traverse from '@babel/traverse';
import * as t from '@babel/types';
import type { AuthenticationConfig, AuthPattern } from '../types/index.js';

export class AuthDetector {
    private patterns: AuthPattern[] = [];

    /**
     * Detect authentication patterns from an AST and known middlewares
     */
    detect(ast: t.File, middlewares: string[]): AuthenticationConfig {
        this.patterns = [];

        // 1. Check middleware names for auth keywords
        const middlewareAuth = this.detectFromMiddlewareNames(middlewares);
        if (middlewareAuth) this.patterns.push(middlewareAuth);

        // 2. Traverse AST for auth-related patterns
        traverse(ast, {
            CallExpression: (path) => {
                const node = path.node;

                // jwt.verify(token, secret)
                if (this.isMethodCall(node, 'jwt', 'verify')) {
                    this.patterns.push({
                        type: 'jwt',
                        location: 'header',
                        headerName: 'Authorization',
                    });
                }

                // jwt.sign(payload, secret)
                if (this.isMethodCall(node, 'jwt', 'sign')) {
                    this.patterns.push({
                        type: 'jwt',
                        location: 'header',
                        headerName: 'Authorization',
                    });
                }

                // passport.authenticate('jwt')
                if (this.isMethodCall(node, 'passport', 'authenticate')) {
                    const strategy = this.extractFirstStringArg(node);
                    this.patterns.push({
                        type: strategy === 'jwt' ? 'jwt' : 'oauth',
                        middleware: 'passport',
                        provider: strategy !== 'jwt' ? strategy : undefined,
                    });
                }

                // bcrypt.compare / bcrypt.hash (password auth indicators)
                if (this.isMethodCall(node, 'bcrypt', 'compare') || this.isMethodCall(node, 'bcrypt', 'hash')) {
                    // Indicates password-based auth is used (useful context)
                }
            },

            MemberExpression: (path) => {
                const node = path.node;

                // req.headers.authorization
                if (this.isReqHeaderAuth(node)) {
                    this.patterns.push({
                        type: 'custom',
                        location: 'header',
                        headerName: 'Authorization',
                    });
                }

                // req.cookies / req.session
                if (this.isReqProp(node, 'session')) {
                    this.patterns.push({ type: 'session' });
                }
            },
        });

        return this.consolidatePatterns();
    }

    private detectFromMiddlewareNames(middlewares: string[]): AuthPattern | null {
        const authKeywords = ['auth', 'authenticate', 'verify', 'protect', 'guard', 'requireAuth', 'ensureAuth'];

        for (const mw of middlewares) {
            const lower = mw.toLowerCase();

            // Specific library middleware
            if (lower.includes('passport')) {
                return { type: 'oauth', middleware: mw };
            }
            if (lower.includes('jwt')) {
                return { type: 'jwt', middleware: mw };
            }
            if (lower.includes('apikey') || lower.includes('api-key') || lower.includes('api_key')) {
                return { type: 'apiKey', middleware: mw };
            }

            // Generic auth keywords
            if (authKeywords.some((kw) => lower.includes(kw))) {
                return { type: 'custom', middleware: mw };
            }
        }

        return null;
    }

    private isMethodCall(node: t.CallExpression, objName: string, methodName: string): boolean {
        if (!t.isMemberExpression(node.callee)) return false;
        if (!t.isIdentifier(node.callee.object)) return false;
        if (!t.isIdentifier(node.callee.property)) return false;
        return node.callee.object.name === objName && node.callee.property.name === methodName;
    }

    private extractFirstStringArg(node: t.CallExpression): string {
        const arg = node.arguments[0];
        if (t.isStringLiteral(arg)) return arg.value;
        return 'unknown';
    }

    private isReqHeaderAuth(node: t.MemberExpression): boolean {
        // Match: req.headers.authorization
        if (!t.isMemberExpression(node.object)) return false;
        if (!t.isIdentifier(node.object.object)) return false;
        if (node.object.object.name !== 'req') return false;
        if (!t.isIdentifier(node.object.property)) return false;
        if (node.object.property.name !== 'headers') return false;
        if (!t.isIdentifier(node.property)) return false;
        return node.property.name === 'authorization';
    }

    private isReqProp(node: t.MemberExpression, prop: string): boolean {
        if (!t.isIdentifier(node.object)) return false;
        if (node.object.name !== 'req') return false;
        if (!t.isIdentifier(node.property)) return false;
        return node.property.name === prop;
    }

    private consolidatePatterns(): AuthenticationConfig {
        if (this.patterns.length === 0) {
            return { type: 'none', required: false };
        }

        // Priority: jwt > oauth > apiKey > session > custom
        const jwt = this.patterns.find((p) => p.type === 'jwt');
        if (jwt) {
            return {
                type: 'jwt',
                required: true,
                location: jwt.location ?? 'header',
                headerName: jwt.headerName ?? 'Authorization',
                format: 'Bearer <token>',
                middleware: jwt.middleware,
            };
        }

        const oauth = this.patterns.find((p) => p.type === 'oauth');
        if (oauth) {
            return {
                type: 'oauth',
                required: true,
                provider: oauth.provider ?? 'custom',
                middleware: oauth.middleware,
            };
        }

        const apiKey = this.patterns.find((p) => p.type === 'apiKey');
        if (apiKey) {
            return {
                type: 'apiKey',
                required: true,
                location: apiKey.location ?? 'header',
                headerName: apiKey.headerName ?? 'X-API-Key',
                middleware: apiKey.middleware,
            };
        }

        const session = this.patterns.find((p) => p.type === 'session');
        if (session) {
            return {
                type: 'session',
                required: true,
            };
        }

        // Default to custom
        const first = this.patterns[0];
        return {
            type: 'custom',
            required: true,
            middleware: first.middleware,
            location: first.location,
            headerName: first.headerName,
        };
    }
}
