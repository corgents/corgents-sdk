# express-notes

A small but complete notes app with Corgents **already wired in**. Use it to see what a finished integration looks like. The other examples are starting points you add Corgents to yourself.

- Multi-user: sign in with any email and the password `demo`. Each user only sees their own notes.
- Notes have a title, text, tags, pin and archive. They autosave as you type and are stored in a JSON file (`data/notes.json`).
- Search, tag filters, an archive view, keyboard shortcuts (<kbd>Alt</kbd>+<kbd>N</kbd> new, <kbd>/</kbd> search, <kbd>Ctrl</kbd>+<kbd>S</kbd> save), dark mode and a mobile layout.
- The agent can list, search, read, create, edit, append to, pin, archive and delete notes **as the signed-in user**. Its changes appear in the open page straight away.

## Run it

From the repository root, build the packages once:

```bash
npm install && npm run build
```

Then:

```bash
cd examples/express-notes
cp .env.example .env    # add CORGENTS_API_KEY to enable the chat widget
npm start               # http://localhost:4002
```

The app works without an API key; you just won't get the chat widget. For the agent to call back into your machine, expose it with a tunnel (for example `cloudflared tunnel --url http://localhost:4002`) and set `CORGENTS_PUBLIC_URL` to the tunnel URL.

Then try asking the assistant:

- "What's on my shopping list? Add oat milk."
- "Summarise my notes tagged work."
- "Make a note with a packing list for a weekend in Lisbon, tag it travel and pin it."
- "Archive the Q3 planning note."

## How it fits together

```
app.js                   Express: REST API, live-update stream, corgents.attach(app)
services/notes.js        all notes logic: validation, ownership, change events
lib/auth.js              demo login, JWT sign/verify, requireAuth middleware
lib/store.js             JSON-file persistence (swap for your database)
corgents/index.js        the Corgents instance: clientContext + action registration
corgents/actions/notes.js  the 8 actions the agent can call
public/                  the UI (plain HTML/CSS/JS, no build step)
```

**One service layer, two callers.** The REST routes and the Corgents actions both call `services/notes.js`. The agent gets exactly the same validation and ownership rules as the UI, and there is no second copy of the logic to keep in sync.

**Acting as the user, without sharing the token.** After sign-in the page stores its JWT in `localStorage.accessToken`. `corgents/index.js` declares that key:

```js
clientContext: { localStorageKeys: ['accessToken'] }
```

The widget sends the token to *this* server, which caches it for the chat session. Corgents Cloud only ever sees the key name. When the agent calls an action, the handler reads the token from `context.client` and verifies it like any API request:

```js
handler: async ({ id, text }, context) => {
    const user = verifyToken(context.client.accessToken); // throws if missing or expired
    return Notes.appendToNote(user.id, id, text);          // scoped to this user's notes
}
```

**Hand-written actions instead of generated ones.** The routes would work as proxy actions (`npx corgents generate`), but hand-written actions let you shape them for the model. They return short previews from `list_notes` and the full text only from `get_note`. They add `append_to_note`, which has no route of its own, because replacing a whole note just to add a line is error-prone for an LLM. They also tell the model to confirm before `delete_note`. `discoverRoutes: false` keeps the raw REST routes from also showing up as tools.

**Live updates.** Every write in the service emits a change event. `GET /api/events` streams those to the page over server-sent events. When the agent edits the note you have open, the editor refreshes, unless you have unsaved typing, which always wins.

## Try the actions without a Corgents account

```bash
TOKEN=$(curl -s localhost:4002/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"demo"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

curl localhost:4002/corgents/actions

curl -X POST localhost:4002/corgents/execute/search_notes -H 'Content-Type: application/json' \
  -d "{\"params\": {\"query\": \"coffee\"}, \"clientContext\": {\"accessToken\": \"$TOKEN\"}}"
```

## Production notes

This is an example. Before you copy it:

- Replace the demo login and `lib/store.js` with your real auth and database.
- Set a long random `JWT_SECRET`.
- `/api/events` takes the token in the query string because `EventSource` can't send headers. Prefer a cookie or a short-lived ticket.
- See the SDK README's [Limitations](../../README.md#limitations), in particular that `POST /corgents/execute/:actionId` is not yet signed.
