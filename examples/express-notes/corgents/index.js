// corgents/index.js
// Creates the Corgents instance for this app. app.js calls corgents.attach(app).
const { Corgents } = require('@corgents/core');

const corgents = new Corgents({
    apiKey: process.env.CORGENTS_API_KEY,
    // The widget reads the signed-in user's token from localStorage.accessToken.
    // It stays on this server, cached per chat session; Corgents Cloud only
    // ever sees the key name. Handlers read it from context.client.accessToken.
    clientContext: {
        localStorageKeys: ['accessToken'],
    },
    // Every capability is a hand-written action below, so don't also expose
    // the raw REST routes as auto-discovered tools.
    discoverRoutes: false,
});

require('./actions/notes')(corgents);

module.exports = corgents;
