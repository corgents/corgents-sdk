// packages/parser/src/core/Parser.ts
// Main parser orchestrator — wires detectors → analyzers → extractors → generators

import { Config } from './Config.js';
import { FrameworkDetector } from '../detectors/FrameworkDetector.js';
import { RouteExtractor } from '../extractors/RouteExtractor.js';
import { AuthExtractor } from '../extractors/AuthExtractor.js';
import { ParameterExtractor } from '../extractors/ParameterExtractor.js';
import { ActionSchemaGenerator } from '../generators/ActionSchemaGenerator.js';
import { OpenAPIGenerator } from '../generators/OpenAPIGenerator.js';
import { MCPGenerator } from '../generators/MCPGenerator.js';
import { OpenAPIAnalyzer } from '../analyzers/universal/OpenAPIAnalyzer.js';
import type {
    Action,
    FrameworkInfo,
    ParserConfig,
    ParseResult,
    ProjectInfo,
} from '../types/index.js';
import type { OpenAPISpec } from '../generators/OpenAPIGenerator.js';
import type { MCPServerConfig } from '../generators/MCPGenerator.js';

export class Parser {
    private configLoader: Config;
    private config: ParserConfig | null = null;
    private frameworks: FrameworkInfo[] = [];

    constructor(
        private projectRoot: string,
        config?: Partial<ParserConfig>
    ) {
        this.configLoader = new Config(projectRoot);
        if (config) {
            this.config = {
                project: config.project ?? { name: 'unknown', version: '0.0.0' },
                include: config.include,
                exclude: config.exclude,
                output: config.output,
                framework: config.framework,
                openapi: config.openapi,
            };
        }
    }

    /**
     * Load configuration from disk or use provided config
     */
    async loadConfig(configPath?: string): Promise<ParserConfig> {
        if (!this.config) {
            this.config = await this.configLoader.load(configPath);
        }
        return this.config;
    }

    /**
     * Detect which frameworks are used in the project
     */
    async detectFrameworks(): Promise<FrameworkInfo[]> {
        const detector = new FrameworkDetector(this.projectRoot);
        this.frameworks = await detector.detect();

        // If config specifies a framework override, filter to just that
        if (this.config?.framework) {
            this.frameworks = this.frameworks.filter(
                (f) => f.name === this.config!.framework
            );
        }

        return this.frameworks;
    }

    /**
     * Full parse pipeline: detect → extract → enrich → generate
     */
    async parse(): Promise<Action[]> {
        // Ensure config is loaded
        if (!this.config) {
            await this.loadConfig();
        }

        // ── OpenAPI bypass: skip AST entirely ──
        if (this.config!.openapi) {
            const analyzer = new OpenAPIAnalyzer();
            return analyzer.analyze(this.config!.openapi, this.projectRoot);
        }

        // ── Standard AST pipeline ──
        // Ensure frameworks are detected
        if (this.frameworks.length === 0) {
            await this.detectFrameworks();
        }

        if (this.frameworks.length === 0) {
            return [];
        }

        const projectInfo: ProjectInfo = {
            name: this.config!.project.name,
            version: this.config!.project.version,
            framework: this.frameworks[0].name,
            rootPath: this.projectRoot,
        };

        // 1. Extract routes
        const routeExtractor = new RouteExtractor(this.projectRoot, this.frameworks);
        const routes = await routeExtractor.extract(
            this.config!.include,
            this.config!.exclude
        );

        // 2. Enrich with auth detection
        const authExtractor = new AuthExtractor(this.projectRoot);
        await authExtractor.initialize();

        for (const route of routes) {
            route.authentication = authExtractor.getAuthForRoute(route);
        }

        // 3. Enrich parameters
        for (const route of routes) {
            if (route.handler.name) {
                const enriched = ParameterExtractor.enrichParameters(
                    route.handler.file,
                    route.handler.name,
                    route.parameters
                );
                route.parameters = enriched;
            }
        }

        // 4. Generate action schemas
        const generator = new ActionSchemaGenerator();
        const globalAuth = authExtractor.getAuthForRoute({
            method: 'GET',
            path: '/__global__',
            handler: { file: '' },
            middlewares: [],
            parameters: {},
            source: { file: '' },
        });

        return generator.generate(routes, globalAuth, projectInfo);
    }

    /**
     * Full parse + build result with statistics
     */
    async parseWithStats(): Promise<ParseResult> {
        const actions = await this.parse();

        const byMethod: Record<string, number> = {};
        for (const action of actions) {
            byMethod[action.method] = (byMethod[action.method] || 0) + 1;
        }

        return {
            actions,
            frameworks: this.frameworks,
            statistics: {
                total: actions.length,
                byMethod,
                authenticated: actions.filter((a) => a.authentication.required).length,
                public: actions.filter((a) => !a.authentication.required).length,
            },
            generatedAt: new Date().toISOString(),
        };
    }

    /**
     * Generate OpenAPI 3.0 spec
     */
    async generateOpenAPI(serverUrl?: string): Promise<OpenAPISpec> {
        const actions = await this.parse();
        const generator = new OpenAPIGenerator();
        return generator.generate(
            actions,
            this.config!.project.name,
            this.config!.project.version,
            serverUrl
        );
    }

    /**
     * Generate MCP tool definitions
     */
    async generateMCP(): Promise<MCPServerConfig> {
        const actions = await this.parse();
        const generator = new MCPGenerator();
        return generator.generate(
            actions,
            this.config!.project.name,
            this.config!.project.version
        );
    }
}
