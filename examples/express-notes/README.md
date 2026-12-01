# express-notes

A complete notes app with Corgents **fully wired in**. Read it to see what a finished integration looks like.

![Notes app with the Corgents chat widget open, after the agent created a note](../../docs/images/express-notes-agent.png)

- **The app:** each user has their own notes, with tags, pinning, archive and search. Notes save as you type, to `data/notes.json`.
- **The agent:** it can list, search, read, create, edit, append to, archive and delete notes, **as the signed-in user**. Its changes appear in the open page straight away.

## Run it

From the repository root, run `npm install && npm run build` once. Then:

```bash
cd examples/express-notes
cp .env.example .env    # add your CORGENTS_API_KEY
npm start               # http://localhost:4002
```

Sign in with any email and the password `demo`. Without an API key the app still works, just without the chat widget. For the cloud to reach your machine, start a tunnel (`cloudflared tunnel --url http://localhost:4002`) and set `CORGENTS_PUBLIC_URL` to its URL.

Then ask the assistant:

- *"What's on my shopping list? Add oat milk."*
- *"Summarise my notes tagged work."*
- *"Make a packing list for a weekend in Lisbon, tag it travel and pin it."*

## How it's built

```
app.js                      Express app: REST API, live updates, corgents.attach(app)
services/notes.js           all notes logic, shared by the API and the agent
lib/auth.js                 demo sign-in and JWT checks
lib/store.js                JSON-file storage (swap for your database)
corgents/index.js           the Corgents instance
corgents/actions/notes.js   the 8 actions the agent can call
public/                     the UI: plain HTML, CSS and JS, no build step
```

**One service layer, two callers.** The REST routes and the actions both call `services/notes.js`, so the agent follows exactly the same validation and ownership rules as the UI.

**Acting as the user.** The page stores its JWT in `localStorage.accessToken`. `corgents/index.js` declares that key, and every action checks it:

```js
// corgents/index.js
clientContext: { localStorageKeys: ['accessToken'] },
discoverRoutes: false, // only the hand-written actions are tools

// corgents/actions/notes.js
handler: async ({ id, text }, context) => {
  const user = verifyToken(context.client.accessToken);
  return Notes.appendToNote(user.id, id, text);
},
```

**Actions shaped for the model.** Lists return short previews, and `get_note` returns the full text. `append_to_note` adds a line without rewriting the whole note, and `delete_note` tells the model to confirm first.

**Live updates.** Every change emits an event, and `GET /api/events` streams it to the page, so an edit by the agent shows up in the open editor. Unsaved typing always wins.

## Try the actions without a Corgents account

```bash
TOKEN=$(curl -s localhost:4002/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"demo"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

curl -X POST localhost:4002/corgents/execute/search_notes -H 'Content-Type: application/json' \
  -d "{\"params\": {\"query\": \"coffee\"}, \"clientContext\": {\"accessToken\": \"$TOKEN\"}}"
```

## Before using this in production

- Replace the demo sign-in and `lib/store.js` with your real auth and database.
- Set a long random `JWT_SECRET`.
- `/api/events` takes the token in the URL, because `EventSource` can't send headers. Prefer a cookie.
