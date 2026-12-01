# Actions

An action is something the agent can do in your app, like "cancel an order" or "create a note". The model reads its description and parameters, decides when to call it, and the SDK runs it on your server.

There are two kinds:

| | Runs | Best for |
|---|---|---|
| **Handler action** | a function in your server process | most actions; full control over what the model sees |
| **Proxy action** | an HTTP call to one of your existing routes | exposing existing routes quickly |

## Handler actions

```js
corgents.action('create_note', {
  description: 'Create a note for the signed-in user. Returns the new note.',
  params: {
    title: { type: 'string', description: 'Short title' },
    body:  { type: 'string', required: true },
    tags:  { type: 'array', items: { type: 'string' } },
  },
  handler: async (args, context) => {
    const user = verifyToken(context.client.accessToken);
    return Notes.create(user.id, args);
  },
});
```

- `args` holds the parameters the model chose, as one object.
- `context` tells you who is asking. See [Authentication](authentication.md).
- Return any JSON value, and the agent sees it. Throw an `Error` to fail, and the agent sees the message.

Put each group of related actions in its own file, such as `corgents/actions/notes.js`, and register the files in `corgents/index.js`:

```js
require('./actions/notes')(corgents);
```

## Parameters

Parameters use a small JSON-schema-like format:

```js
params: {
  orderId:  { type: 'string', required: true, description: 'e.g. "ord_123"' },
  quantity: { type: 'number' },
  status:   { type: 'string', enum: ['open', 'closed'] },
  tags:     { type: 'array', items: { type: 'string' } },
  address:  { type: 'object', properties: { city: { type: 'string' } } },
}
```

Types are `string`, `number`, `boolean`, `object` and `array`.

## Proxy actions

A proxy action calls one of your existing routes over HTTP on localhost. The SDK puts path params (`:id`) in the URL, and sends the remaining args as the query string (GET, DELETE) or a JSON body (POST, PUT, PATCH).

```js
corgents.action('cancel_order', {
  description: 'Cancel one of the user\'s orders.',
  method: 'POST',
  path: '/api/orders/:orderId/cancel',
  params: { orderId: { type: 'string', required: true } },
});
```

To send the user's token with each call, see [Authentication](authentication.md#proxy-actions).

### Generate them from your routes

```bash
npx corgents generate
```

This scans your code (Express, Fastify, NestJS or an OpenAPI spec) and writes every route to `corgents/actions.json`. Load the file in `corgents/index.js`:

```js
corgents.loadActions(path.join(__dirname, 'actions.json'));
```

The generated descriptions are bare, like `GET /api/orders | query: status`. Rewrite them in `actions.json` for the model; your edits are kept when you run `generate` again.

### Runtime discovery

By default the SDK also registers every Express route it finds when the app starts. If you write all your actions by hand, turn this off so the model doesn't also see your raw routes as tools:

```js
new Corgents({ discoverRoutes: false });
```

## Writing good actions

- **Describe the action for the model, not for developers.** Say what it does, what it returns, and when to use it: "List the user's notes. Use get_note to read a full note."
- **Model whole tasks, not thin wrappers around routes.** `append_to_note` is safer for a model than rewriting a whole note to add one line.
- **Return only what the model needs.** Short previews in lists keep the conversation small; return the full text from a separate `get_` action.
- **Guard destructive actions.** Say "Confirm with the user first" in the description of anything that deletes data or spends money.
- **Reuse your service layer.** Call the same functions as your routes, so the agent gets the same validation and permission checks as your UI.

[`examples/express-notes/corgents/actions/notes.js`](../examples/express-notes/corgents/actions/notes.js) follows all of these.

## Testing without a Corgents account

```bash
# what the agent sees
curl localhost:3000/corgents/actions

# run one action the way the cloud would
curl -X POST localhost:3000/corgents/execute/get_order_status \
  -H 'Content-Type: application/json' \
  -d '{"params": {"orderId": "ord_123"}, "clientContext": {"accessToken": "..."}}'
```

The response is `{ "success": true, "data": ... }`, or `{ "success": false, "error": "..." }` if the action failed.
