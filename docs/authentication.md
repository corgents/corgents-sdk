# Authentication

Most useful actions need to know **who** is asking, such as "cancel *my* order". Corgents lets actions run as the signed-in user without sending their token to the cloud.

## How it works

1. You declare which browser values the widget may read, for example `localStorage.accessToken`.
2. The widget sends them to **your server** with each message. The SDK keeps them in memory for that chat session (for up to one hour).
3. The cloud only ever learns the key **names** (`["accessToken"]`), never the values.
4. When the agent calls an action, the SDK looks up the session's values and gives them to your handler, or adds them to the proxied request.

## Handler actions

Declare the key:

```js
// corgents/index.js
const corgents = new Corgents({
  clientContext: {
    localStorageKeys: ['accessToken'],
  },
});
```

Then verify it in the handler, as you would in any route:

```js
handler: async ({ orderId }, context) => {
  const user = verifyToken(context.client.accessToken); // throw if it's missing or invalid
  return Orders.cancel(user.id, orderId);               // only this user's data
},
```

## Proxy actions

Add a `mapping` to say how each value is sent to your routes:

```js
clientContext: {
  localStorageKeys: ['accessToken'],
  sessionStorageKeys: ['tenantId'],
  mapping: {
    accessToken: { target: 'header', name: 'Authorization', format: 'Bearer %s' },
    tenantId:    { target: 'query',  name: 'tenant_id' },
  },
},
```

Your existing auth middleware then works unchanged.

## Setting values at runtime

**From the browser**, for example right after the user signs in:

```js
window.CorgentsWidget.setClientContext({ accessToken: token });
```

**From your server**, when the agent itself signs the user in through one of your routes:

```js
app.use(corgents.contextMiddleware());

app.post('/api/login', async (req, res) => {
  const token = await login(req.body);
  await req.corgents?.setClientContext({ accessToken: token }); // only set on calls from the agent
  res.json({ token });
});
```

`req.corgents` only exists on requests the SDK itself makes. They carry a signature that outside callers can't forge.

## What the cloud can and can't see

| Corgents Cloud sees | Stays on your server |
|---|---|
| Chat messages | Token and other client-context values |
| Key names, e.g. `accessToken` | Headers and query params sent to your routes |
| Action names, params and results | Your database and code |

Two more rules:

- **Allowlist only.** Headers and query params are only forwarded if they appear in `mapping`, `allowedHeaders` or `allowedQueryParams`. `Cookie`, `Host`, `Proxy-*` and `Sec-*` headers are never forwarded.
- **`context.endUser` is not verified.** It comes from the widget as-is, so use it for display only. Never use it to decide what a user may access.

## A full example

[`examples/express-notes`](../examples/express-notes) does all of this: the page stores its JWT in `localStorage.accessToken`, and every action calls `verifyToken(context.client.accessToken)` before touching the user's notes.
