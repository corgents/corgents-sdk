# express-basic

A plain Express users API (`/api/users`, list / get / create / delete) with no Corgents code yet.
Add Corgents yourself to try the SDK:

```bash
cp .env.example .env    # add your CORGENTS_API_KEY
npx corgents init       # scaffold corgents/
npx corgents generate   # turn the routes into corgents/actions.json
npm start               # http://localhost:4000 (from the repo root: npm run build first)
```

Then attach it in `app.js` (`const corgents = require('./corgents')`, `corgents.attach(app)` before
`app.listen`) and add `<script src="/corgents/widget.js"></script>` to `public/index.html`.
