# Chat widget

## Add it to a page

```html
<script src="/corgents/widget.js"></script>
```

This loads the widget through your own server, so your API key never reaches the browser. The widget's title is your project's name. Colours and the welcome message can't be changed from the dashboard yet.

For a full-page chat, link to `/corgents/chat`. This page puts the API key in its HTML, so prefer the script tag on public pages.

## Control it from your page

```js
CorgentsWidget.open();
CorgentsWidget.close();
CorgentsWidget.toggle();
CorgentsWidget.stop();          // stop the reply in progress
CorgentsWidget.clearHistory();  // start a new conversation

// values your actions can use (see authentication.md)
CorgentsWidget.setClientContext({ accessToken: token });
CorgentsWidget.setClientHeaders({ 'X-Org-Id': 'acme' });   // must be allowlisted
CorgentsWidget.setClientQueryParams({ preview: '1' });     // must be allowlisted
CorgentsWidget.clearClientContext();                       // e.g. on sign-out
```

Example: keep the widget in sync with your sign-in state.

```js
async function signIn(email, password) {
  const { token } = await api.login(email, password);
  localStorage.accessToken = token;
  CorgentsWidget.setClientContext({ accessToken: token });
}

function signOut() {
  localStorage.removeItem('accessToken');
  CorgentsWidget.clearClientContext();
  CorgentsWidget.clearHistory();
}
```

## Stopping a reply

While a reply is streaming, the send button turns into a **Stop** button. Pressing Esc in the message box also stops it.

- The text that already arrived stays on screen, marked as stopped.
- The agent stops before its next step, so it won't call any more actions.
- An action that had already started on your server can't be undone, and the widget says so.

## Errors

If a reply can't be produced, the widget shows the reason instead of an empty message. For example:

> ⚠️ The assistant is unavailable: No LLM model configured. Go to dashboard → LLM Settings and add a model.

Your server logs the same message, prefixed with `[corgents]`.
