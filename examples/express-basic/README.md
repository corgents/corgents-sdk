# express-basic

A plain Express users API with **no Corgents code yet**. Use it to try adding Corgents yourself.

| Route | |
|---|---|
| `GET /api/users?search=` | List users |
| `GET /api/users/:id` | Get one user |
| `POST /api/users` | Create a user: `{ name, email }` |
| `DELETE /api/users/:id` | Delete a user |

## Add Corgents

From the repository root, run `npm install && npm run build` once. Then:

```bash
cd examples/express-basic
cp .env.example .env    # add your CORGENTS_API_KEY
npx corgents init       # scaffold corgents/
npx corgents generate   # turn the routes into corgents/actions.json
```

Attach it in `app.js`, just before `app.listen`:

```js
const corgents = require('./corgents');
corgents.attach(app);
```

Add the widget to `public/index.html`:

```html
<script src="/corgents/widget.js"></script>
```

Then `npm start` (http://localhost:4000) and ask: *"Who are our users?"* or *"Add a user named Dana, dana@example.com."*
