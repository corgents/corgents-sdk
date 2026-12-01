# Corgents

**Embed an AI agent in your app that can actually do things: it calls your backend code as typed tools, and your users' credentials never leave your server.**

You install an SDK in your Node/Express backend, register *actions* (or let Corgents discover them from your routes), and drop a chat widget into your frontend. The agent loop runs in Corgents Cloud; whenever the model wants to use a tool, the cloud calls back into your server and the SDK runs the action there.

> **Status:** early (0.1). This repository contains the open-source SDK, parser and CLI. The packages are not on npm yet; see [Development](#development) to build them from source.

---

## Why

Adding an assistant that only *answers questions* is easy. Adding one that can *act* (cancel an order, update a profile, file a ticket) is hard, because:

- **Tools have to be described** for the model: names, descriptions, JSON schemas. Corgents generates them from your existing routes, or you declare them in a few lines.
- **Tools have to run with the end user's permissions.** The usual shortcut is to ship the user's token to a third-party AI service. Corgents keeps tokens on your server: the cloud only sees the *names* of the values (`accessToken`), never the values.
- **The agent loop, model configuration and chat UI** are the same for every app. Corgents Cloud hosts them so you don't have to.

## How it works

```mermaid
flowchart LR
    subgraph Browser
        W["Chat widget"]
    end
    subgraph YS["Your server"]
        SDK["@corgents/core<br/>mounted at /corgents"]
        APP["Your routes, services, database"]
    end
    subgraph CC["Corgents Cloud (hosted)"]
        AG["Agent loop"]
        DB["Dashboard, knowledge base,<br/>analytics"]
    end
    LLM[("LLM provider")]

    W -- "message + client context" --> SDK
    SDK -- "message + key names only" --> AG
    AG <--> LLM
    AG -- "tool call: POST /corgents/execute/:id" --> SDK
    SDK -- "handler(args, context)<br/>or proxied HTTP call" --> APP
    SDK -. "streamed reply" .-> W
```

One chat turn that uses a tool:

```mermaid
sequenceDiagram
    participant W as Widget (browser)
    participant S as Your server (@corgents/core)
    participant C as Corgents Cloud
    participant L as LLM
    W->>S: POST /corgents/chat {messages, sessionId, clientContext: {accessToken}}
    Note over S: filter to declared keys, cache under sessionId
    S->>C: POST /api/sdk/chat {messages, sessionId, clientContextKeys: ["accessToken"]}
    C->>L: conversation + tool schemas
    L-->>C: call cancel_order {orderId: "ord_2"}
    C->>S: POST /corgents/execute/cancel_order {params, sessionId}
    Note over S: look up the token, run the action as the user
    S-->>C: {success: true, data: {...}}
    C->>L: tool result
    L-->>C: final answer
    C-->>S: SSE stream
    S-->>W: SSE stream
```

## Quickstart

**1. Install and scaffold**

```bash
npm install @corgents/core
npm install -D corgents
npx corgents init
```

`init` creates `corgents/index.js` (your configured instance), `corgents/actions/` (hand-written actions), an empty `corgents/actions.json`, and installs the [coding-agent skill](#using-with-coding-agents).

**2. Write an action**

```js
// corgents/actions/orders.js
const Orders = require('../../services/orders');

module.exports = function registerOrderActions(corgents) {
  corgents.action('get_order_status', {
    description: 'Get the status and ETA of one of the user\'s orders.',
    params: {
      orderId: { type: 'string', required: true, description: 'Order id, e.g. "ord_123"' },
    },
    handler: async ({ orderId }, context) => {
      const user = await verifyToken(context.client.accessToken); // your own auth check
      return Orders.statusFor(user.id, orderId);                   // plain JSON back to the agent
    },
  });
};
```

Register it in `corgents/index.js` with `require('./actions/orders')(corgents);`.

**3. Attach to your Express app**

```js
const express = require('express');
const corgents = require('./corgents');

const app = express();
app.use(express.json());
app.use(corgents.contextMiddleware()); // optional: lets your routes update the chat session

// ... your routes ...

corgents.attach(app); // mounts /corgents/*
app.listen(3000);     // on listen, the SDK registers its actions with Corgents Cloud
```

**4. Add the widget and your API key**

```html
<script src="/corgents/widget.js"></script>
```

```bash
CORGENTS_API_KEY=... node server.js
```

The widget script is proxied through your server, so the API key never reaches the browser. Corgents Cloud must be able to reach your server; for local development use a tunnel (for example `cloudflared` or `ngrok`) and set `CORGENTS_PUBLIC_URL` to its URL.

You can test actions without a Corgents account:

```bash
curl localhost:3000/corgents/actions
curl -X POST localhost:3000/corgents/execute/get_order_status \
  -H 'Content-Type: application/json' \
  -d '{"params": {"orderId": "ord_123"}, "clientContext": {"accessToken": "..."}}'
```

## Core concepts

### Actions

An action is a tool the agent can call: an `id`, a `description` written for the model, a `params` schema, and one of two ways to run.

| Kind | How it runs | Typical source |
|---|---|---|
| **Handler action** | `handler(args, context)` runs in your process. Return JSON, throw to fail. | `corgents.action(id, { handler })` |
| **Proxy action** | The SDK calls your existing route (`method` + `path`) over HTTP on localhost, adding the user's credentials. | `corgents generate`, runtime discovery, or `corgents.action(id, { method, path })` |

`args` is one flat object; for proxy actions the SDK splits it into path params (`:id`), query string (GET/DELETE) or JSON body (POST/PUT/PATCH). Param schemas are JSON-schema-like: `{ type, required, description, properties, items, enum }`.

### Auto-discovery

There are two ways to turn existing routes into actions without writing code:

- **Static analysis** (`npx corgents generate`): `@corgents/parser` walks your source with Babel, finds Express routes (also Fastify, NestJS, or an OpenAPI spec), follows routers across files, infers path/query/body params and detects auth middleware. It writes `corgents/actions.json`; descriptions you edit there survive the next run. Load it with `corgents.loadActions(path)`.
- **Runtime discovery** (on by default): when the app starts listening, the SDK walks Express's router stack and registers any route that isn't already an action. Turn it off with `discoverRoutes: false`.

### Client context and the security model

`clientContext` declares which end-user values the widget may collect and how they may be used:

```js
new Corgents({
  clientContext: {
    localStorageKeys: ['accessToken'],   // the widget reads these in the browser
    sessionStorageKeys: ['tenantId'],
    mapping: {                           // how proxy actions forward them
      accessToken: { target: 'header', name: 'Authorization', format: 'Bearer %s' },
      tenantId: { target: 'query', name: 'tenant_id' },
    },
    allowedHeaders: ['X-Org-Id'],        // may be set at runtime via setClientHeaders
    allowedQueryParams: ['preview'],     // may be set at runtime via setClientQueryParams
  },
});
```

The guarantees, enforced in [`context.ts`](packages/core/src/context.ts):

- Values are filtered to the declared keys and cached **on your server**, per chat session (in memory, one-hour TTL).
- Corgents Cloud receives only key names (`clientContextKeys`). Tool calls from the cloud carry just the session id.
- Headers and query params are forwarded only if they are mapped or explicitly allowlisted. `Cookie`, `Host`, `Proxy-*` and `Sec-*` headers are never forwarded.
- Handler actions read values from `context.client`. `context.endUser` comes from the widget and is not verified; don't use it for authorization.
- Precedence when forwarding: per-request values, then cached session values, then SDK defaults.
- Secret-looking query values are redacted in debug logs.

Values can also be set at runtime. From the browser: `window.CorgentsWidget.setClientContext({ accessToken })`. From one of your routes that the agent called (say, a login route):

```js
app.post('/api/login', async (req, res) => {
  const token = await login(req.body);
  await req.corgents?.setClientContext({ accessToken: token }); // only set on agent calls
  res.json({ token });
});
```

`req.corgents` is only attached to requests made by the SDK itself: the session header it adds is HMAC-signed with a per-process secret, so outside callers cannot forge it.

### Widget

The SDK serves the widget at `GET /corgents/widget.js` (proxied from the cloud with caching disabled, so the API key stays server-side) and a full-page chat at `GET /corgents/chat`. Its look and behaviour are configured in the Corgents dashboard. Runtime API: `CorgentsWidget.open()`, `close()`, `toggle()`, `clearHistory()`, `setClientContext()`, `setClientHeaders()`, `setClientQueryParams()`, `clearClientContext()`.

### Corgents Cloud

The hosted half (not in this repository) runs the agent loop and provides the dashboard: LLM configuration (OpenAI, Anthropic, Gemini, Ollama, OpenRouter, or any OpenAI-compatible API), knowledge base, widget customisation and analytics. The SDK talks to it through a handful of HTTP endpoints, all in [`cloud.ts`](packages/core/src/cloud.ts).

### Routes mounted by the SDK

| Route | Called by | Purpose |
|---|---|---|
| `GET /corgents/health` | anyone | Status and action count |
| `GET /corgents/actions` | cloud, you | Registered actions (no handlers) |
| `POST /corgents/execute/:actionId` | cloud | Run one action: `{ params, sessionId }` |
| `POST /corgents/chat` | widget | One chat turn, streamed back as SSE |
| `GET /corgents/widget.js` | browser | The widget script |
| `GET /corgents/chat` | browser | Full-page chat UI |

Also mounted: `GET /corgents/actions/:actionId`, `POST /corgents/execute` (batch) and `GET /corgents/logs` (recent execution ids and timings).

## Configuration

```js
new Corgents({
  apiKey,          // default: CORGENTS_API_KEY
  serverUrl,       // default: CORGENTS_SERVER_URL, then https://app.corgents.com
  publicUrl,       // how the cloud reaches you; default: CORGENTS_PUBLIC_URL, then http://localhost:<port>
  mountPath,       // default: '/corgents'
  actions,         // [{ id, description, params, handler }] - same as calling .action()
  clientContext,   // see above
  discoverRoutes,  // default: true
  debug,           // log proxied requests; default: CORGENTS_DEBUG=1
  serviceId,       // reserved for multi-service workspaces
});
```

Methods: `.action(id, config)`, `.loadActions(path)`, `.attach(app)`, `.contextMiddleware()`, `.listActions()`, `.close()`.

## CLI

| Command | What it does |
|---|---|
| `corgents init` | Scaffold `corgents/` (JS, ESM or TypeScript, matching your project) and install the coding-agent skill. Flags: `--no-skill`, `--skill-only`, `--agents claude,agents` |
| `corgents generate` | Scan your routes and write `corgents/actions.json` (keeps your edited descriptions). Flags: `-p <project>`, `-o <dir>` |
| `corgents skill` | Install or update the coding-agent skill only. Flag: `--agents claude,agents` |
| `corgents list` | Print the actions in `corgents/actions.json` |
| `corgents export --format mcp` | Convert `actions.json` to an MCP tool manifest |
| `corgents knowledge push` / `pull` | Sync `corgents/knowledge/*.md` with Corgents Cloud |

## Using with coding agents

`corgents init` (or `corgents skill`) teaches your coding agent how to integrate Corgents:

- **Claude Code:** `.claude/skills/corgents/SKILL.md`, a skill it loads when you ask for Corgents work.
- **Codex, Cursor and others:** a section in `AGENTS.md` between `<!-- corgents:start -->` and `<!-- corgents:end -->`. The rest of your `AGENTS.md` is never touched, and re-running only updates that section.

The skill covers discovering user-facing flows in your code, writing action files, the param schema, the `(args, context)` handler contract, authentication through client context, and how to verify with `curl`. Then ask your agent something like *"use the corgents skill to add actions for the order flows"*. The template lives in [`packages/cli/templates/SKILL.md`](packages/cli/templates/SKILL.md).

## Packages

| Package | Description |
|---|---|
| [`@corgents/core`](packages/core) | Runtime SDK: actions, executor, Express router, client-context security, cloud client |
| [`@corgents/parser`](packages/parser) | Static analysis: finds routes, params and auth in source code and generates action schemas (Corgents JSON, OpenAPI, MCP) |
| [`corgents`](packages/cli) | CLI: `init`, `generate`, `skill`, `list`, `export`, `knowledge` |

## Project structure

```
corgents/
├── packages/
│   ├── core/          @corgents/core
│   │   └── src/
│   │       ├── Corgents.ts    the class developers use: actions, attach(), cloud registration
│   │       ├── executor.ts    runs a handler or proxies to your route
│   │       ├── router.ts      /health, /actions, /execute (the cloud's callback)
│   │       ├── widget.ts      /widget.js, /chat (proxies chat to the cloud)
│   │       ├── context.ts     client-context filtering, allowlists, session cache
│   │       ├── cloud.ts       every HTTP call to Corgents Cloud
│   │       ├── discovery.ts   runtime Express route discovery
│   │       ├── auth-vault.ts  optional static credentials (.corgents/auth.json)
│   │       ├── retry.ts       backoff for idempotent proxied requests
│   │       └── types.ts       public types
│   ├── parser/        @corgents/parser (detectors -> analyzers -> extractors -> generators)
│   └── cli/           corgents CLI and the coding-agent skill template
└── examples/
    ├── express-basic/ plain Express users API, ready to add Corgents to
    ├── express-auth/  plain Express API with JWT-protected routes, ready to add Corgents to
    └── express-notes/ complete multi-user notes app with Corgents fully wired in
```

## Limitations

Being upfront about what this version does not do yet:

- **Express only** at runtime. The parser also reads Fastify, NestJS and OpenAPI, but there is no runtime adapter for them yet.
- **The execute callback is not signed.** `POST /corgents/execute/:actionId` trusts any caller that can reach it; restrict it at your network edge until request signing lands.
- **`GET /corgents/chat` puts the API key in the page**, because it loads the widget straight from the cloud (as does `Corgents.getChatScriptTag()`). Prefer `/corgents/widget.js` on your own pages.
- **Session context lives in process memory**, so it is not shared between instances behind a load balancer and is lost on restart.
- Runtime discovery on Express 5 only sees top-level routes; use `corgents generate` for nested routers.

## Development

Requires Node.js 20+.

```bash
git clone https://github.com/chaman56/corgents.git
cd corgents
npm install
npm run build   # TypeScript project references: core -> parser -> cli
npm test        # vitest: core, parser and cli suites
```

Run an example: `cd examples/express-notes && cp .env.example .env && npm start` (a finished integration), or start from `express-basic` / `express-auth` and add Corgents yourself.
To try the CLI in another project before it is published: `npm link` inside `packages/cli` (and `packages/core`), then `npm link corgents @corgents/core` in your project.

Contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Chaman Yadav
