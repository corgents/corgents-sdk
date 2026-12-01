// packages/parser/src/detectors/FrameworkDetector.ts
// Detect web frameworks from project files

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import type { FrameworkInfo } from '../types/index.js';

export class FrameworkDetector {
    constructor(private projectRoot: string) { }

    async detect(): Promise<FrameworkInfo[]> {
        const frameworks: FrameworkInfo[] = [];

        // Check Node.js frameworks via package.json
        const packageJson = this.readPackageJson();
        if (packageJson) {
            // Express
            if (this.hasDep(packageJson, 'express')) {
                frameworks.push({
                    name: 'express',
                    version: this.getDepVersion(packageJson, 'express'),
                    entryPoint: this.findEntryPoint([
                        'src/server.ts', 'src/app.ts', 'src/index.ts',
                        'server.ts', 'app.ts', 'index.ts',
                        'server.js', 'app.js', 'index.js',
                    ]),
                    configFiles: [],
                });
            }

            // NestJS
            if (this.hasDep(packageJson, '@nestjs/core')) {
                frameworks.push({
                    name: 'nestjs',
                    version: this.getDepVersion(packageJson, '@nestjs/core'),
                    entryPoint: this.findEntryPoint(['src/main.ts', 'main.ts']),
                    configFiles: ['nest-cli.json', 'tsconfig.json'],
                });
            }

            // Fastify
            if (this.hasDep(packageJson, 'fastify')) {
                frameworks.push({
                    name: 'fastify',
                    version: this.getDepVersion(packageJson, 'fastify'),
                    entryPoint: this.findEntryPoint([
                        'src/server.ts', 'src/app.ts', 'src/index.ts',
                        'server.ts', 'app.ts', 'index.ts',
                        'server.js', 'app.js', 'index.js',
                    ]),
                    configFiles: [],
                });
            }

            // Hapi
            if (this.hasDep(packageJson, '@hapi/hapi')) {
                frameworks.push({
                    name: 'hapi',
                    version: this.getDepVersion(packageJson, '@hapi/hapi'),
                    entryPoint: this.findEntryPoint(['server.js', 'index.js', 'src/server.ts']),
                    configFiles: [],
                });
            }

            // Koa
            if (this.hasDep(packageJson, 'koa')) {
                frameworks.push({
                    name: 'koa',
                    version: this.getDepVersion(packageJson, 'koa'),
                    entryPoint: this.findEntryPoint(['app.js', 'index.js', 'src/app.ts']),
                    configFiles: [],
                });
            }
        }

        // Django (Python)
        if (existsSync(join(this.projectRoot, 'manage.py'))) {
            frameworks.push({
                name: 'django',
                version: this.getPythonDepVersion('Django'),
                entryPoint: 'manage.py',
                configFiles: this.findDjangoConfigs(),
            });
        }

        // Flask (Python)
        if (this.hasPythonDep('flask') || this.hasPythonDep('Flask')) {
            frameworks.push({
                name: 'flask',
                version: this.getPythonDepVersion('Flask'),
                entryPoint: this.findEntryPoint(['app.py', 'main.py', 'wsgi.py']),
                configFiles: [],
            });
        }

        return frameworks;
    }

    private readPackageJson(): Record<string, unknown> | null {
        try {
            const path = join(this.projectRoot, 'package.json');
            return JSON.parse(readFileSync(path, 'utf-8'));
        } catch {
            return null;
        }
    }

    private hasDep(pkg: Record<string, unknown>, name: string): boolean {
        const deps = pkg.dependencies as Record<string, string> | undefined;
        const devDeps = pkg.devDependencies as Record<string, string> | undefined;
        return !!(deps?.[name] || devDeps?.[name]);
    }

    private getDepVersion(pkg: Record<string, unknown>, name: string): string | undefined {
        const deps = pkg.dependencies as Record<string, string> | undefined;
        const devDeps = pkg.devDependencies as Record<string, string> | undefined;
        return deps?.[name] ?? devDeps?.[name];
    }

    private findEntryPoint(candidates: string[]): string {
        for (const candidate of candidates) {
            if (existsSync(join(this.projectRoot, candidate))) {
                return candidate;
            }
        }
        return candidates[0]; // fallback to first candidate
    }

    private readRequirementsTxt(): string {
        try {
            return readFileSync(join(this.projectRoot, 'requirements.txt'), 'utf-8');
        } catch {
            return '';
        }
    }

    private hasPythonDep(name: string): boolean {
        const reqs = this.readRequirementsTxt();
        return reqs.toLowerCase().includes(name.toLowerCase());
    }

    private getPythonDepVersion(name: string): string | undefined {
        const reqs = this.readRequirementsTxt();
        const regex = new RegExp(`${name}==([0-9.]+)`, 'i');
        const match = reqs.match(regex);
        return match?.[1];
    }

    private findDjangoConfigs(): string[] {
        const configs: string[] = [];
        // Look for common Django config locations
        const candidates = [
            'settings.py',
            'urls.py',
            'config/settings.py',
            'config/urls.py',
        ];
        for (const candidate of candidates) {
            if (existsSync(join(this.projectRoot, candidate))) {
                configs.push(candidate);
            }
        }
        return configs;
    }
}
