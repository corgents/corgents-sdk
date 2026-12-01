# Corgents

**Add an AI agent to your app that can actually do things.** It calls your backend code as tools, and your users' credentials never leave your server.

<p align="center">
  <img src="docs/images/express-notes-agent.png" alt="The express-notes example: a notes app with the Corgents chat widget open. Asked to create a sample note, the agent called the app's create_note action and the new note appears in the sidebar." width="900">
  <br>
  <sub>The <a href="examples/express-notes">express-notes</a> example: the agent creates a note by calling the app's own <code>create_note</code> action.</sub>
</p>

> **Status:** early (0.1). The packages are not on npm yet; [build them from source](#development).

## How it works

```mermaid
flowchart LR
    W["Chat widget<br/>(browser)"] -- message --> S["@corgents/core<br/>(your server)"]
    S -- "message, no secrets" --> C["Corgents Cloud<br/>(agent + LLM)"]
    C -- "call action" --> S
    S -- "runs your code" --> A["Your routes,<br/>services, database"]
```

1. You register **actions** on your Express server: functions the agent may call.
2. A user chats in the **widget**. The agent runs in Corgents Cloud and decides which action to call.
3. The cloud calls back into your server, and the SDK runs the action **as that user**. Their token stays on your server; the cloud only sees the key's name.

## Quickstart

**1. Install and scaffold**

```bash
npm install @corgents/core
npm install -D corgents
npx corgents init        # creates corgents/index.js and corgents/actions/
```

**2. Write an action**

```js
// corgents/actions/orders.js
module.exports = function (corgents) {
  corgents.action('get_order_status', {
    description: "Get the status of one of the user's orders.",
    params: {
      orderId: { type: 'string', required: true, description: 'e.g. "ord_123"' },
    },
    handler: async ({ orderId }, context) => {
      const user = await verifyToken(context.client.accessToken); // your auth check
      return Orders.statusFor(user.id, orderId);                   // any JSON
    },
  });
};
```

Register it in `corgents/index.js` with `require('./actions/orders')(corgents);`.

**3. Attach to your app**

```js
const corgents = require('./corgents');

// ...your routes...
corgents.attach(app); // mounts /corgents/*
app.listen(3000);     // connects to Corgents Cloud
```

**4. Add the widget, then start with your API key**

```html
<script src="/corgents/widget.js"></script>
```

```bash
CORGENTS_API_KEY=sk_... node server.js
```

Get the API key from the Corgents dashboard, and add an LLM in its **LLM Settings**. The cloud has to reach your server, so for local development use a tunnel (`cloudflared` or `ngrok`) and set `CORGENTS_PUBLIC_URL` to its URL.

## Examples

| Example | What it shows |
|---|---|
| [`express-notes`](examples/express-notes) | **Start here.** A complete notes app with 8 hand-written actions that act as the signed-in user, and live updates. |
| [`express-auth`](examples/express-auth) | Actions generated from existing JWT-protected routes with `corgents generate`. |
| [`express-basic`](examples/express-basic) | A plain Express API with no Corgents yet, to try adding it yourself. |

## Documentation

| Guide | Read it to |
|---|---|
| [Actions](docs/actions.md) | write actions, or generate them from your routes |
| [Authentication](docs/authentication.md) | let actions act as the signed-in user, and see what the cloud can and can't see |
| [Chat widget](docs/widget.md) | add the widget and control it from your page |
| [Reference](docs/reference.md) | look up config options, environment variables and the routes the SDK mounts |
| [CLI](packages/cli/README.md) | use `corgents init`, `generate`, `export` and more |

## Packages

| Package | |
|---|---|
| [`@corgents/core`](packages/core) | The runtime SDK you install in your server |
| [`@corgents/parser`](packages/parser) | Finds routes and params in your code and generates action schemas |
| [`corgents`](packages/cli) | The CLI, plus a skill that teaches coding agents (Claude Code, Codex, Cursor) to write actions |

## Limitations

- **Express only** at runtime. The parser also reads Fastify, NestJS and OpenAPI.
- **The execute callback is not signed yet.** Anyone who can reach `POST /corgents/execute/:actionId` can call it, so restrict it at your network edge.
- **Chat sessions are kept in memory**, so they aren't shared between instances and are lost on restart.

## Development

Requires Node.js 20+.

```bash
git clone https://github.com/corgents/corgents-sdk.git
cd corgents-sdk
npm install
npm run build   # core, then parser, then cli
npm test
```

Run an example: `cd examples/express-notes && cp .env.example .env && npm start`.

Contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
