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
    subgraph B["End user's browser"]
        W["Chat widget"]
    end

    subgraph Y["Your server"]
        SDK["@corgents/core"]
        CACHE[("Session cache<br/>user's token")]
        ACT["Your actions,<br/>services and database"]
    end

    subgraph C["Corgents Cloud"]
        AG["Agent loop"]
        KB[("Knowledge base")]
    end

    LLM(["Your LLM provider"])

    W <-- "chat + token,<br/>streamed reply" --> SDK
    SDK --- CACHE
    SDK -- "runs as the user" --> ACT
    SDK <-- "chat with key names only,<br/>action calls" --> AG
    AG <--> LLM
    AG <--> KB
```

- **Your server** runs `@corgents/core`. It holds your actions and the user's token.
- **Corgents Cloud** runs the agent with your LLM, and searches your knowledge base.
- **The widget** only talks to your server, never directly to the cloud.

### One chat turn

```mermaid
sequenceDiagram
    autonumber
    participant W as Widget (browser)
    participant S as Your server<br/>(@corgents/core)
    participant C as Corgents Cloud
    participant L as Your LLM

    Note over S,C: On startup, the SDK registers your actions with the cloud
    W->>S: message + accessToken
    Note over S: caches the token for this chat
    S->>C: message + key names only ("accessToken")
    C->>L: conversation + your actions as tools
    L-->>C: call cancel_order { orderId: "ord_2" }
    C->>S: run cancel_order (chat id, no token)
    Note over S: looks up the token,<br/>runs your handler as the user
    S-->>C: result
    C->>L: result
    L-->>C: final answer
    C-->>S: reply, streamed
    S-->>W: reply, streamed
```

The token never leaves your server. The cloud only learns its name (`accessToken`), and asks your server to run actions by chat id. See [Authentication](docs/authentication.md).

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
| [Knowledge base](docs/knowledge.md) | give the agent your docs, FAQs and policies from your repo or the dashboard |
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
