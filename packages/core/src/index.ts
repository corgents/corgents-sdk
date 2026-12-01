// @corgents/core — the runtime SDK.
//
// Most apps only need `Corgents`. The lower-level pieces (executor, router,
// context manager, cloud client) are exported for the Corgents Cloud server,
// tests and advanced setups.

export { Corgents } from './Corgents.js';
export type { CorgentsConfig, ChatWidgetOptions, CorgentsRequestApi } from './Corgents.js';

export { ActionExecutor, readManifest, redactUrl } from './executor.js';
export type { ExecutorConfig } from './executor.js';

export { CorgentsRouter, parseExecuteRequest, toPublicAction } from './router.js';
export type { CorgentsRouterConfig, RequestLog } from './router.js';

export { ContextManager } from './context.js';
export type { ForwardValues } from './context.js';

export { CloudClient, CloudError, DEFAULT_SERVER_URL, resolveApiKey, resolveServerUrl } from './cloud.js';
export type { ChatPayload, ConnectPayload, ConnectResponse, KnowledgeEntry, KnowledgePushResult } from './cloud.js';

export { discoverExpressRoutes, routeActionId } from './discovery.js';
export type { DiscoveredRoute } from './discovery.js';

export { AuthInjector } from './auth-vault.js';
export { RetryHandler, DEFAULT_RETRY_CONFIG } from './retry.js';
export type { RetryConfig } from './retry.js';

export type * from './types.js';
