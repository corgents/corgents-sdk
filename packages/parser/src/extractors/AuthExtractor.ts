// packages/parser/src/extractors/AuthExtractor.ts
// Map middleware chains and AST patterns to AuthenticationConfig per route

import { ASTWalker } from '../core/ASTWalker.js';
import { AuthDetector } from '../detectors/AuthDetector.js';
import { AuthPatternMatcher } from '../detectors/AuthPatternMatcher.js';
import type { Route, AuthenticationConfig, AuthConfig } from '../types/index.js';

export class AuthExtractor {
    private authDetector: AuthDetector;
    private patternMatcher: AuthPatternMatcher;
    private projectAuth: AuthConfig | null = null;

    constructor(private projectRoot: string) {
        this.authDetector = new AuthDetector();
        this.patternMatcher = new AuthPatternMatcher();
    }

    /**
     * Analyze the entire project for auth patterns first
     */
    async initialize(): Promise<void> {
        this.projectAuth = await this.patternMatcher.analyzeProject(this.projectRoot);
    }

    /**
     * Determine the authentication config for a specific route
     */
    getAuthForRoute(route: Route): AuthenticationConfig {
        // 1. Check route-specific auth (from middleware analysis)
        const routeAuth = this.detectRouteAuth(route);
        if (routeAuth && routeAuth.type !== 'none') {
            return routeAuth;
        }

        // 2. Check route-specific patterns from project analysis
        if (this.projectAuth?.routeSpecific.has(`${route.method}:${route.path}`)) {
            const pattern = this.projectAuth.routeSpecific.get(`${route.method}:${route.path}`)!;
            return {
                type: pattern.type,
                required: true,
                location: pattern.location,
                headerName: pattern.headerName,
                middleware: pattern.middleware,
                provider: pattern.provider,
            };
        }

        // 3. Fall back to global auth
        if (this.projectAuth?.global) {
            const global = this.projectAuth.global;
            return {
                type: global.type,
                required: !!global.middleware,
                location: global.location,
                headerName: global.headerName,
                secretEnv: global.secretEnv,
                middleware: global.middleware,
                provider: global.provider,
            };
        }

        // 4. No auth detected
        return { type: 'none', required: false };
    }

    /**
     * Detect auth from route middlewares by parsing the source file
     */
    private detectRouteAuth(route: Route): AuthenticationConfig | null {
        // If route has auth-related middleware names, analyze the file
        const authKeywords = ['auth', 'jwt', 'passport', 'guard', 'protect', 'verify', 'token'];
        const hasAuthMiddleware = route.middlewares.some((mw) =>
            authKeywords.some((kw) => mw.toLowerCase().includes(kw))
        );

        if (!hasAuthMiddleware && route.middlewares.length === 0) {
            return null;
        }

        try {
            const ast = ASTWalker.parseFile(route.source.file);
            return this.authDetector.detect(ast, route.middlewares);
        } catch {
            // If we can't parse but there are auth-keyword middlewares, assume custom auth
            if (hasAuthMiddleware) {
                return {
                    type: 'custom',
                    required: true,
                    middleware: route.middlewares.find((mw) =>
                        authKeywords.some((kw) => mw.toLowerCase().includes(kw))
                    ),
                };
            }
            return null;
        }
    }
}
