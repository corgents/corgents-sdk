// packages/parser/src/detectors/RouteDetector.ts
// Identify files that likely contain route definitions

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { glob } from 'glob';

export class RouteDetector {
    constructor(private projectRoot: string) { }

    /**
     * Find all files that likely contain route definitions
     */
    async findRouteFiles(
        framework: string,
        includes?: string[],
        excludes?: string[]
    ): Promise<string[]> {
        const patterns = includes ?? this.getDefaultPatterns(framework);
        const ignore = excludes ?? ['node_modules/**', 'dist/**', 'build/**', '.git/**', '**/*.test.*', '**/*.spec.*'];

        const allFiles: string[] = [];

        for (const pattern of patterns) {
            const files = await glob(pattern, {
                cwd: this.projectRoot,
                absolute: true,
                ignore,
            });
            allFiles.push(...files);
        }

        // Deduplicate
        const unique = [...new Set(allFiles)];

        // Filter to files that actually contain route-like patterns
        return unique.filter((file) => this.likelyContainsRoutes(file, framework));
    }

    private getDefaultPatterns(framework: string): string[] {
        switch (framework) {
            case 'express':
            case 'fastify':
            case 'koa':
                return [
                    'src/**/*.ts', 'src/**/*.js',
                    'routes/**/*.ts', 'routes/**/*.js',
                    'api/**/*.ts', 'api/**/*.js',
                    'controllers/**/*.ts', 'controllers/**/*.js',
                    '*.ts', '*.js',
                ];
            case 'nestjs':
                return [
                    'src/**/*.controller.ts',
                    'src/**/*.module.ts',
                    'src/**/*.ts',
                ];
            case 'django':
                return ['**/urls.py', '**/views.py', '**/viewsets.py'];
            case 'flask':
                return ['**/*.py'];
            default:
                return ['src/**/*.ts', 'src/**/*.js', '**/*.ts', '**/*.js'];
        }
    }

    private likelyContainsRoutes(filePath: string, framework: string): boolean {
        try {
            const content = readFileSync(filePath, 'utf-8');
            const lower = content.toLowerCase();

            switch (framework) {
                case 'express':
                    return this.hasExpressRoutePatterns(content);
                case 'fastify':
                    return this.hasFastifyRoutePatterns(content);
                case 'nestjs':
                    return this.hasNestJSRoutePatterns(content);
                case 'django':
                    return lower.includes('urlpatterns') || lower.includes('path(');
                case 'flask':
                    return lower.includes('@app.route') || lower.includes('add_url_rule');
                default:
                    return this.hasExpressRoutePatterns(content) || this.hasFastifyRoutePatterns(content);
            }
        } catch {
            return false;
        }
    }

    private hasExpressRoutePatterns(content: string): boolean {
        const patterns = [
            /\.(get|post|put|patch|delete|options|head)\s*\(\s*['"`\/]/,
            /router\.(get|post|put|patch|delete|options|head)\s*\(/,
            /app\.(get|post|put|patch|delete|options|head)\s*\(/,
            /Router\s*\(\s*\)/,
            /\.route\s*\(\s*['\"`]/,       // router.route('/path')
            /app\.use\s*\(\s*['\"`]\//,     // app.use('/prefix', router) — entry points
        ];
        return patterns.some((p) => p.test(content));
    }

    private hasFastifyRoutePatterns(content: string): boolean {
        const patterns = [
            /fastify\.(get|post|put|patch|delete)\s*\(/,
            /\.route\s*\(\s*\{/,
            /server\.(get|post|put|patch|delete)\s*\(/,
        ];
        return patterns.some((p) => p.test(content));
    }

    private hasNestJSRoutePatterns(content: string): boolean {
        const patterns = [
            /@Controller\s*\(/,
            /@Get\s*\(/, /@Post\s*\(/, /@Put\s*\(/, /@Patch\s*\(/, /@Delete\s*\(/,
        ];
        return patterns.some((p) => p.test(content));
    }
}
