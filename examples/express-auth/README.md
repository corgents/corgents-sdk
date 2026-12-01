# express-auth

A plain Express API with JWT-protected routes (`/api/auth/login`, `/api/profile`, `/api/orders`,
`/api/orders/:orderId/cancel`) and no Corgents code yet. Sign in with any email and password `demo`;
the page stores the token in `localStorage.accessToken`.

```bash
cp .env.example .env    # add your CORGENTS_API_KEY
npx corgents init       # scaffold corgents/
npx corgents generate   # turn the routes into corgents/actions.json
npm start               # http://localhost:4001 (from the repo root: npm run build first)
```

To let actions run as the signed-in user, set `clientContext` in `corgents/index.js`:
`localStorageKeys: ['accessToken']` and a `mapping` to `Authorization: Bearer %s`.
