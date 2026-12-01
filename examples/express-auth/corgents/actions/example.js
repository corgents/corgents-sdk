// corgents/actions/example.js
// Each action file exports one function that registers related actions.
module.exports = function registerExampleActions(corgents) {
  corgents.action('get_server_time', {
    description: 'Get the current date and time on the server. Use when the user asks what time it is.',
    params: {
      timeZone: { type: 'string', description: 'IANA time zone, e.g. "Europe/Paris". Defaults to UTC.' },
    },
    // handler(args, context): return JSON, throw an Error to fail.
    // context.client holds declared client-context values (e.g. an access token).
    handler: async ({ timeZone }) => ({
      time: new Date().toLocaleString('en-US', { timeZone: timeZone || 'UTC' }),
    }),
  });
};
