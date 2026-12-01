// scaffold.ts
// Files created by `corgents init`. Existing files are never overwritten.
//
//   corgents/index.{js,ts}            creates the Corgents instance
//   corgents/actions.json             empty manifest (filled by `corgents generate`)
//   corgents/actions/example.{js,ts}  one sample handler action
//   .gitignore                        gains `.corgents/` (local parser cache / credentials)
//
// The flavor follows the project: TypeScript if there is a tsconfig.json,
// ES modules if package.json has "type": "module", CommonJS otherwise.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

export type Flavor = 'cjs' | 'esm' | 'ts';

export interface ScaffoldResult {
    file: string;
    status: 'created' | 'exists' | 'updated';
}

export function readPackageJson(root: string): { name?: string; version?: string; type?: string } {
    try {
        return JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'));
    } catch {
        return {};
    }
}

export function detectFlavor(root: string): Flavor {
    if (existsSync(join(root, 'tsconfig.json'))) return 'ts';
    return readPackageJson(root).type === 'module' ? 'esm' : 'cjs';
}

export function scaffold(root: string, flavor: Flavor = detectFlavor(root)): ScaffoldResult[] {
    const ext = flavor === 'ts' ? 'ts' : 'js';
    const pkg = readPackageJson(root);
    const manifest = { name: pkg.name ?? 'my-app', version: pkg.version ?? '0.0.0', actions: [] };

    return [
        writeNew(join(root, 'corgents', `index.${ext}`), INDEX[flavor]),
        writeNew(join(root, 'corgents', 'actions.json'), `${JSON.stringify(manifest, null, 2)}\n`),
        writeNew(join(root, 'corgents', 'actions', `example.${ext}`), EXAMPLE[flavor]),
        ensureGitignore(root, '.corgents/'),
    ];
}

function writeNew(file: string, content: string): ScaffoldResult {
    if (existsSync(file)) return { file, status: 'exists' };
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return { file, status: 'created' };
}

function ensureGitignore(root: string, entry: string): ScaffoldResult {
    const file = join(root, '.gitignore');
    if (!existsSync(file)) {
        writeFileSync(file, `${entry}\n`);
        return { file, status: 'created' };
    }
    const lines = readFileSync(file, 'utf-8').split(/\r?\n/).map((line) => line.trim());
    if (lines.includes(entry) || lines.includes(entry.replace(/\/$/, ''))) return { file, status: 'exists' };
    appendFileSync(file, `${readFileSync(file, 'utf-8').endsWith('\n') ? '' : '\n'}${entry}\n`);
    return { file, status: 'updated' };
}

// ─── Templates ──────────────────────────────────────────────────────────────

const CONFIG_BODY = `const corgents = new Corgents({
  apiKey: process.env.CORGENTS_API_KEY,
  // Let actions act as the signed-in user. Values stay on your server;
  // Corgents Cloud only sees the key names.
  // clientContext: {
  //   localStorageKeys: ['accessToken'],
  //   mapping: { accessToken: { target: 'header', name: 'Authorization', format: 'Bearer %s' } },
  // },
});`;

const USAGE = `// Creates the Corgents instance for this app. In your server:
//   app.use(corgents.contextMiddleware());
//   corgents.attach(app);   // mounts /corgents/*, then app.listen() as usual`;

const INDEX: Record<Flavor, string> = {
    cjs: `// corgents/index.js
${USAGE}
const path = require('path');
const { Corgents } = require('@corgents/core');

${CONFIG_BODY}

// Actions generated from your routes by \`npx corgents generate\`
corgents.loadActions(path.join(__dirname, 'actions.json'));

// Hand-written actions: one file per domain in corgents/actions/
require('./actions/example')(corgents);

module.exports = corgents;
`,
    esm: `// corgents/index.js
${USAGE}
import { fileURLToPath } from 'node:url';
import { Corgents } from '@corgents/core';
import registerExampleActions from './actions/example.js';

${CONFIG_BODY}

// Actions generated from your routes by \`npx corgents generate\`
corgents.loadActions(fileURLToPath(new URL('./actions.json', import.meta.url)));

// Hand-written actions: one file per domain in corgents/actions/
registerExampleActions(corgents);

export default corgents;
`,
    ts: `// corgents/index.ts
${USAGE}
import path from 'path';
import { Corgents } from '@corgents/core';
import registerExampleActions from './actions/example';

${CONFIG_BODY}

// Actions generated from your routes by \`npx corgents generate\`
// (ESM projects: fileURLToPath(new URL('./actions.json', import.meta.url)))
corgents.loadActions(path.join(__dirname, 'actions.json'));

// Hand-written actions: one file per domain in corgents/actions/
registerExampleActions(corgents);

export default corgents;
`,
};

const EXAMPLE_ACTION = `  corgents.action('get_server_time', {
    description: 'Get the current date and time on the server. Use when the user asks what time it is.',
    params: {
      timeZone: { type: 'string', description: 'IANA time zone, e.g. "Europe/Paris". Defaults to UTC.' },
    },
    // handler(args, context): return JSON, throw an Error to fail.
    // context.client holds declared client-context values (e.g. an access token).
    handler: async ({ timeZone }) => ({
      time: new Date().toLocaleString('en-US', { timeZone: timeZone || 'UTC' }),
    }),
  });`;

const EXAMPLE: Record<Flavor, string> = {
    cjs: `// corgents/actions/example.js
// Each action file exports one function that registers related actions.
module.exports = function registerExampleActions(corgents) {
${EXAMPLE_ACTION}
};
`,
    esm: `// corgents/actions/example.js
// Each action file exports one function that registers related actions.
export default function registerExampleActions(corgents) {
${EXAMPLE_ACTION}
}
`,
    ts: `// corgents/actions/example.ts
// Each action file exports one function that registers related actions.
import type { Corgents } from '@corgents/core';

export default function registerExampleActions(corgents: Corgents) {
${EXAMPLE_ACTION.replace('async ({ timeZone })', 'async ({ timeZone }: { timeZone?: string })')}
}
`,
};
