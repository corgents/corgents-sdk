# @corgents/parser

Static analysis for Corgents. Scans a codebase with Babel, finds HTTP routes, their path/query/body parameters and auth middleware, and generates action schemas for AI agents. Used by `corgents generate`.

```bash
npm install @corgents/parser
```

```ts
import { Parser, CorgentsJSONGenerator } from '@corgents/parser';

const result = await new Parser('./my-express-app').parseWithStats();
const manifest = new CorgentsJSONGenerator().generate(result, 'my-app', '1.0.0');
// manifest.actions: [{ id: 'users_get_by_id', method: 'GET', path: '/api/users/:id', params: {...} }, ...]
```

## What it understands

- **Frameworks:** Express (including routers mounted across files), Fastify, NestJS, or an OpenAPI 3 / Swagger JSON spec (`openapi` in `.corgentsrc.json`).
- **Parameters:** path params, destructured or direct `req.body` / `req.query` access, simple TypeScript types.
- **Auth:** JWT, API key, session and custom middleware patterns.

## Outputs

| Generator | Output |
|---|---|
| `CorgentsJSONGenerator` | `corgents/actions.json`, loaded by `@corgents/core` (keeps hand-edited descriptions on regeneration) |
| `OpenAPIGenerator` | OpenAPI 3.0 spec (`parser.generateOpenAPI()`) |
| `MCPGenerator` | MCP tool definitions (`parser.generateMCP()`) |

## Pipeline

```
src/
├── core/         Parser (orchestrator), Config, ASTWalker, Cache (.corgents/cache.json)
├── detectors/    which framework, which files have routes, auth and type hints
├── analyzers/    per-framework AST analysis (Express, Fastify, NestJS, OpenAPI)
├── extractors/   routes, parameters, auth and services from the analyzed files
├── generators/   rich Action schemas, then Corgents JSON / OpenAPI / MCP
└── types/        parser types (runtime types are re-exported from @corgents/core)
```

See the [main README](../../README.md) for how this fits into Corgents.
