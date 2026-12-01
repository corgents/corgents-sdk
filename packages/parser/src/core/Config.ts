// packages/parser/src/core/Config.ts
// Configuration loader for Corgents parser

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import type { ParserConfig } from '../types/index.js';

const DEFAULT_CONFIG: ParserConfig = {
    project: {
        name: 'unknown',
        version: '0.0.0',
    },
    include: ['src/**/*.ts', 'src/**/*.js', 'routes/**/*.ts', 'routes/**/*.js', '*.ts', '*.js'],
    exclude: ['node_modules', 'dist', 'build', '.git', 'test', 'tests', '__tests__'],
    output: './corgents/actions.json',
};

const CONFIG_FILES = [
    '.corgentsrc.json',
    '.corgentsrc',
    'corgents.config.json',
];

export class Config {
    private config: ParserConfig;

    constructor(private projectRoot: string) {
        this.config = { ...DEFAULT_CONFIG };
    }

    async load(overridePath?: string): Promise<ParserConfig> {
        // 1. Try override path first
        if (overridePath) {
            const loaded = this.loadFile(join(this.projectRoot, overridePath));
            if (loaded) {
                this.config = this.merge(this.config, loaded);
                return this.config;
            }
        }

        // 2. Search for config files
        for (const fileName of CONFIG_FILES) {
            const filePath = join(this.projectRoot, fileName);
            const loaded = this.loadFile(filePath);
            if (loaded) {
                this.config = this.merge(this.config, loaded);
                break;
            }
        }

        // 3. Try to extract project info from package.json
        this.enrichFromPackageJson();

        return this.config;
    }

    getConfig(): ParserConfig {
        return this.config;
    }

    private loadFile(filePath: string): Partial<ParserConfig> | null {
        if (!existsSync(filePath)) return null;

        try {
            const content = readFileSync(filePath, 'utf-8');
            return JSON.parse(content) as Partial<ParserConfig>;
        } catch {
            return null;
        }
    }

    private enrichFromPackageJson(): void {
        const pkgPath = join(this.projectRoot, 'package.json');
        if (!existsSync(pkgPath)) return;

        try {
            const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
            if (this.config.project.name === 'unknown' && pkg.name) {
                this.config.project.name = pkg.name;
            }
            if (this.config.project.version === '0.0.0' && pkg.version) {
                this.config.project.version = pkg.version;
            }
        } catch {
            // Ignore parse errors
        }
    }

    private merge(base: ParserConfig, override: Partial<ParserConfig>): ParserConfig {
        return {
            project: {
                ...base.project,
                ...override.project,
            },
            include: override.include ?? base.include,
            exclude: override.exclude ?? base.exclude,
            output: override.output ?? base.output,
            framework: override.framework ?? base.framework,
        };
    }
}
