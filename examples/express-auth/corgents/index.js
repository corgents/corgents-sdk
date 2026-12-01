// corgents/index.js
// Creates the Corgents instance for this app. In your server:
//   app.use(corgents.contextMiddleware());
//   corgents.attach(app);   // mounts /corgents/*, then app.listen() as usual
const path = require('path');
const { Corgents } = require('@corgents/core');

const corgents = new Corgents({
  apiKey: process.env.CORGENTS_API_KEY,
  // Let actions act as the signed-in user. Values stay on your server;
  // Corgents Cloud only sees the key names.
  clientContext: {
    localStorageKeys: ['accessToken'],
    mapping: { accessToken: { target: 'header', name: 'Authorization', format: 'Bearer %s' } },
  },
});

// Actions generated from your routes by `npx corgents generate`
corgents.loadActions(path.join(__dirname, 'actions.json'));

// Hand-written actions: one file per domain in corgents/actions/
require('./actions/example')(corgents);

module.exports = corgents;
