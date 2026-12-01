# Contributing

Thanks for helping improve Corgents. Bug reports, docs fixes and pull requests are all welcome.

## Setup

```bash
npm install
npm run build
npm test
npm run typecheck   # also type-checks the tests
```

Node.js 20+ is required. Packages build with TypeScript project references (`tsc -b`), so `npm run build` from the root builds `core`, then `parser`, then `cli`.

## Where things live

- `packages/core`: the runtime SDK. Start at `src/Corgents.ts`; each file has a header comment describing its role.
- `packages/parser`: static analysis (detectors -> analyzers -> extractors -> generators).
- `packages/cli`: the `corgents` command and the coding-agent skill template (`templates/SKILL.md`).
- `examples/`: small apps that use the workspace packages.
- `docs/`: the user guides linked from the README. Keep them short, with an example for each feature.

## Pull requests

- Keep changes focused, and add or update tests (`packages/*/tests`, run with `npm test`).
- Prefer plain, readable code over clever abstractions.
- The HTTP contract with Corgents Cloud lives in `packages/core/src/cloud.ts` and `router.ts` (the execute callback). Changes there must stay backward compatible; open an issue first.
- Never commit secrets. Use `.env.example` files for configuration templates.

## Reporting security issues

Please do not open a public issue for vulnerabilities. Contact the maintainer privately through their GitHub profile instead.
