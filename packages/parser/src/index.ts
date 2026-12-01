// packages/parser/src/index.ts
// Public API for @corgents/parser

export { Parser } from './core/Parser.js';
export { Config } from './core/Config.js';
export { ASTWalker } from './core/ASTWalker.js';
export { Cache } from './core/Cache.js';

// Detectors
export { FrameworkDetector } from './detectors/FrameworkDetector.js';
export { AuthDetector } from './detectors/AuthDetector.js';
export { AuthPatternMatcher } from './detectors/AuthPatternMatcher.js';
export { RouteDetector } from './detectors/RouteDetector.js';
export { TypeDetector } from './detectors/TypeDetector.js';

// Analyzers
export { ExpressAnalyzer } from './analyzers/javascript/ExpressAnalyzer.js';
export { FastifyAnalyzer } from './analyzers/javascript/FastifyAnalyzer.js';
export { NestJSAnalyzer } from './analyzers/javascript/NestJSAnalyzer.js';
export { OpenAPIAnalyzer } from './analyzers/universal/OpenAPIAnalyzer.js';

// Extractors
export { RouteExtractor } from './extractors/RouteExtractor.js';
export { ParameterExtractor } from './extractors/ParameterExtractor.js';
export { AuthExtractor } from './extractors/AuthExtractor.js';
export { ServiceExtractor } from './extractors/ServiceExtractor.js';

// Generators
export { ActionSchemaGenerator } from './generators/ActionSchemaGenerator.js';
export { OpenAPIGenerator } from './generators/OpenAPIGenerator.js';
export { MCPGenerator } from './generators/MCPGenerator.js';
export { CorgentsJSONGenerator } from './generators/CorgentsJSONGenerator.js';

// Types
export type {
    HttpMethod,
    Route,
    RouteParameters,
    ParameterSchema,
    AuthenticationConfig,
    Action,
    ActionParameterSchema,
    ResponseSchema,
    ProjectInfo,
    FrameworkInfo,
    ParserConfig,
    AuthPattern,
    AuthConfig,
    ParseResult,
    // New types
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
} from './types/index.js';

export type { OpenAPISpec } from './generators/OpenAPIGenerator.js';
export type { MCPTool, MCPServerConfig } from './generators/MCPGenerator.js';

