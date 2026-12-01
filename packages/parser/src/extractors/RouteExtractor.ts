// packages/parser/src/extractors/RouteExtractor.ts
// Coordinate analyzers to extract Route[] from all detected files.
// Two-pass architecture:
//   Pass 1 — analyze all files, collect routes + mount information
//   Pass 2 — resolve mount prefixes cross-file

import { ExpressAnalyzer } from '../analyzers/javascript/ExpressAnalyzer.js';
import type { RouterMount } from '../analyzers/javascript/ExpressAnalyzer.js';
import { FastifyAnalyzer } from '../analyzers/javascript/FastifyAnalyzer.js';
import { NestJSAnalyzer } from '../analyzers/javascript/NestJSAnalyzer.js';
import { RouteDetector } from '../detectors/RouteDetector.js';
import { Cache } from '../core/Cache.js';
import type { Route, FrameworkInfo } from '../types/index.js';

export class RouteExtractor {
    private cache: Cache;

    constructor(
        private projectRoot: string,
        private frameworks: FrameworkInfo[]
    ) {
        this.cache = new Cache(projectRoot);
    }

    /**
     * Extract all routes from the project with cross-file prefix resolution.
     */
    async extract(includes?: string[], excludes?: string[]): Promise<Route[]> {
        const allRoutes: Route[] = [];
        /** Mount prefix → resolved sub-router file path */
        const mountMap = new Map<string, string>();
        /** Files that were the target of a mount (need prefix applied) */
        const mountedFileRoutes = new Map<string, Route[]>();

        for (const framework of this.frameworks) {
            const detector = new RouteDetector(this.projectRoot);
            const files = await detector.findRouteFiles(framework.name, includes, excludes);

            // ── Pass 1: analyze every file, collect routes + mounts ──
            const fileMounts: RouterMount[] = [];

            for (const file of files) {
                // Check cache first
                const cached = this.cache.get(file);
                if (cached) {
                    allRoutes.push(...cached);
                    continue;
                }

                if (framework.name === 'express') {
                    const analyzer = new ExpressAnalyzer(file);
                    const routes = await analyzer.analyze();
                    const mounts = analyzer.getMounts();

                    allRoutes.push(...routes);
                    fileMounts.push(...mounts);

                    this.cache.set(file, routes);
                } else {
                    const routes = await this.analyzeFile(file, framework.name);
                    allRoutes.push(...routes);
                    this.cache.set(file, routes);
                }
            }

            // ── Pass 2: apply mount prefixes to sub-router routes ──
            for (const mount of fileMounts) {
                if (!mount.resolvedFile) continue;
                mountMap.set(mount.resolvedFile, mount.prefix);
            }
        }

        // Apply prefixes: for each route whose source file is a mounted sub-router,
        // prepend the mount prefix to its path.
        for (const route of allRoutes) {
            const sourceFile = route.source.file || route.handler.file;
            const prefix = mountMap.get(sourceFile);
            if (prefix && !route.path.startsWith(prefix)) {
                // Normalize: avoid double slashes
                const normalizedPrefix = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
                const normalizedPath = route.path.startsWith('/') ? route.path : `/${route.path}`;
                // router.get('/') under app.use('/api/orders') is '/api/orders', not '/api/orders/'
                route.path = normalizedPath === '/' ? normalizedPrefix || '/' : `${normalizedPrefix}${normalizedPath}`;
            }
        }

        // Save cache
        this.cache.save();

        // Deduplicate
        return this.deduplicateRoutes(allRoutes);
    }

    private async analyzeFile(filePath: string, framework: string): Promise<Route[]> {
        try {
            switch (framework) {
                case 'express':
                    return await new ExpressAnalyzer(filePath).analyze();
                case 'fastify':
                    return await new FastifyAnalyzer(filePath).analyze();
                case 'nestjs':
                    return await new NestJSAnalyzer(filePath).analyze();
                default:
                    return await new ExpressAnalyzer(filePath).analyze();
            }
        } catch (error) {
            console.warn(`Warning: Could not parse ${filePath}: ${(error as Error).message}`);
            return [];
        }
    }

    private deduplicateRoutes(routes: Route[]): Route[] {
        const seen = new Map<string, Route>();

        for (const route of routes) {
            const key = `${route.method}:${route.path}`;
            const existing = seen.get(key);
            if (!existing) {
                seen.set(key, route);
            } else {
                // Keep the route with more parameter info
                const existingParamCount = this.countParams(existing);
                const newParamCount = this.countParams(route);
                if (newParamCount > existingParamCount) {
                    seen.set(key, route);
                }
            }
        }

        return Array.from(seen.values());
    }

    private countParams(route: Route): number {
        let count = 0;
        if (route.parameters.path) count += Object.keys(route.parameters.path).length;
        if (route.parameters.query) count += Object.keys(route.parameters.query).length;
        if (route.parameters.body) count += Object.keys(route.parameters.body).length;
        if (route.parameters.headers) count += Object.keys(route.parameters.headers).length;
        return count;
    }
}
