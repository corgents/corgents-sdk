# express-auth

An Express API with JWT-protected routes, turned into agent actions **without writing any action code**. The actions were generated from the routes with `corgents generate`, and the user's token is forwarded to them as an `Authorization` header.

| Route | Auth |
|---|---|
| `POST /api/auth/login` | none: any email, password `demo` |
| `GET /api/profile` | JWT |
| `GET /api/orders?status=` | JWT |
| `POST /api/orders/:orderId/cancel` | JWT |

## Run it

From the repository root, run `npm install && npm run build` once. Then:

```bash
cd examples/express-auth
cp .env.example .env    # add your CORGENTS_API_KEY
npm start               # http://localhost:4001
```

Sign in on the page, then ask the assistant: *"What are my orders?"* or *"Cancel order ord_2."*

## How it was set up

```bash
npx corgents init       # created corgents/, the coding-agent skill and AGENTS.md
npx corgents generate   # wrote corgents/actions.json from the routes above
```

Then two edits:

```js
// corgents/index.js: forward the signed-in user's token to the routes
clientContext: {
  localStorageKeys: ['accessToken'],
  mapping: { accessToken: { target: 'header', name: 'Authorization', format: 'Bearer %s' } },
},
```

```js
// app.js
const corgents = require('./corgents');
corgents.attach(app);
```

The page stores its token in `localStorage.accessToken`, where the widget reads it. The existing `requireAuth` middleware checks it like any other request.

The generated descriptions in `corgents/actions.json` are bare (`GET /api/orders | query: status`). Rewriting them for the model improves its choices; see [Actions](../../docs/actions.md#generate-them-from-your-routes). For full control over what the model sees, compare with the hand-written actions in [`express-notes`](../express-notes).
