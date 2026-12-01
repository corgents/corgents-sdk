// widget.ts
// Browser-facing routes, added to the Corgents router by attach():
//
//   GET  /widget.js   the chat widget script, fetched from the cloud (API key stays server-side)
//   GET  /chat        a full-page chat UI with the widget auto-opened
//   POST /chat        one chat turn: cache client context locally, forward the
//                     conversation to the cloud, stream the SSE reply back
//
// POST /chat is where the security model is enforced: the widget sends
// client-context values (e.g. an access token) here, they are cached in the
// ContextManager under the chat session id, and only the key names go to the cloud.

import type { Router } from 'express';
import { CloudError, type CloudClient } from './cloud.js';
import type { ContextManager } from './context.js';

/**
 * What the widget shows when a chat turn fails. The cloud's own message is
 * passed on (they are setup problems such as "No LLM model configured" and
 * contain no secrets); anything else gets a generic line.
 */
function chatErrorText(err: unknown): string {
    if (err instanceof CloudError && err.detail) return `⚠️ The assistant is unavailable: ${err.detail}`;
    if (err instanceof CloudError) return `⚠️ The assistant is unavailable (Corgents Cloud returned ${err.status}).`;
    return '⚠️ The assistant could not be reached. Please try again.';
}

export function mountWidgetRoutes(router: Router, cloud: CloudClient, contextManager: ContextManager): void {
    router.get('/widget.js', async (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript');
        if (!cloud.apiKey) {
            res.status(401).send('console.error("Corgents: API Key is missing.");');
            return;
        }
        try {
            const script = await cloud.fetchWidget();
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.send(script);
        } catch (err) {
            console.error(`[corgents] Could not load widget: ${(err as Error).message}`);
            res.status(500).send('console.error("Corgents: Widget failed to load.");');
        }
    });

    router.get('/chat', (_req, res) => {
        if (!cloud.apiKey) {
            res.status(401).send('<html><body><p>Corgents: API Key missing.</p></body></html>');
            return;
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>AI Assistant</title>
  <style>html,body{margin:0;height:100%;background:#0f0f12;}</style>
</head>
<body>
  <script src="${cloud.widgetUrl({ autoOpen: '1' })}"></script>
</body>
</html>`);
    });

    router.post('/chat', async (req, res) => {
        if (!cloud.apiKey) {
            res.status(401).json({ error: 'Corgents API Key is required for Chat API.' });
            return;
        }

        const { messages, userId, sessionId, userAuthToken, clientContext, clientHeaders, clientQueryParams, endUser } = req.body ?? {};

        try {
            // Values stay here. `userAuthToken` is an older widget field for the same thing.
            const context = contextManager.remember(sessionId, {
                client: clientContext || (userAuthToken ? { accessToken: userAuthToken } : undefined),
                endUser,
                headers: clientHeaders,
                query: clientQueryParams,
            });

            // The user pressed Stop or left the page: cancel the turn upstream too,
            // so the cloud stops the agent instead of running more actions.
            const upstream = new AbortController();
            res.on('close', () => {
                if (!res.writableFinished) upstream.abort();
            });

            const reply = await cloud.chat(
                {
                    messages,
                    userId,
                    sessionId,
                    endUser: context.endUser,
                    clientContextKeys: contextManager.getKeys(), // names only, never values
                },
                upstream.signal,
            );

            res.setHeader('Content-Type', 'text/event-stream');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');

            if (reply.body) {
                const reader = reply.body.getReader();
                for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
                    res.write(chunk.value);
                }
            }
            res.end();
        } catch (err) {
            if (res.destroyed || res.writableEnded) return; // the client is gone; nothing to tell it
            console.error(`[corgents] Chat failed: ${(err as Error).message}`);
            if (!res.headersSent) res.setHeader('Content-Type', 'text/event-stream');
            // `type: 'error'` is what the widget renders; an event without a type is ignored.
            res.write(`data: ${JSON.stringify({ type: 'error', content: chatErrorText(err) })}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
        }
    });
}
