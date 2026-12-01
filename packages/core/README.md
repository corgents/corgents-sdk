# @corgents/core

The Corgents runtime SDK for Node/Express. Register actions, attach the SDK to your app, and the Corgents agent can call your code as tools, while end-user credentials stay on your server.

```bash
npm install @corgents/core
```

```js
const express = require('express');
const { Corgents } = require('@corgents/core');

const app = express();
const corgents = new Corgents({
  apiKey: process.env.CORGENTS_API_KEY,
  clientContext: {
    localStorageKeys: ['accessToken'],
    mapping: { accessToken: { target: 'header', name: 'Authorization', format: 'Bearer %s' } },
  },
});

corgents.action('get_order_status', {
  description: 'Get the status of one of the user\'s orders.',
  params: { orderId: { type: 'string', required: true } },
  handler: async ({ orderId }, context) => ({ orderId, status: 'shipped' }),
});

corgents.loadActions('./corgents/actions.json'); // optional, from `npx corgents generate`
app.use(corgents.contextMiddleware());
corgents.attach(app); // mounts /corgents/*
app.listen(3000);
```

## API

| | |
|---|---|
| `new Corgents(config)` | `apiKey`, `serverUrl`, `publicUrl`, `mountPath`, `actions`, `clientContext`, `discoverRoutes`, `debug`, `serviceId` |
| `.action(id, config)` | Register a handler action, or a proxy to `method` + `path` |
| `.loadActions(path)` | Load proxy actions from `corgents/actions.json` |
| `.attach(app)` | Mount `/corgents/*` and register with Corgents Cloud on `app.listen()` |
| `.contextMiddleware()` | Adds `req.corgents.setClientContext()` etc. to requests made by Corgents actions |
| `.listActions()` | Registered actions, without handlers |

Lower-level building blocks are exported too: `ActionExecutor`, `CorgentsRouter`, `ContextManager`, `CloudClient`, `AuthInjector`, `RetryHandler`, `discoverExpressRoutes`, and all types (`ActionContext`, `ClientContextConfig`, `ExecutionRequest`, `ExecutionResult`, `ConnectPayload`, `ChatPayload`, ...).

Environment variables: `CORGENTS_API_KEY`, `CORGENTS_SERVER_URL` (default `https://app.corgents.com`), `CORGENTS_PUBLIC_URL`, `CORGENTS_DEBUG=1`.

Guides: [Actions](../../docs/actions.md) · [Authentication](../../docs/authentication.md) · [Chat widget](../../docs/widget.md) · [Reference](../../docs/reference.md)
