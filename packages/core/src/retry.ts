// retry.ts
// RetryHandler: retries a failing async call with exponential (or linear)
// backoff plus jitter. The executor uses it for idempotent proxied requests
// (GET/PUT/DELETE) that fail with a network error or a 5xx status.

export interface RetryConfig {
    maxAttempts: number;
    backoff: 'linear' | 'exponential';
    baseDelayMs: number;
    maxDelayMs: number;
}

export const DEFAULT_RETRY_CONFIG: RetryConfig = {
    maxAttempts: 3,
    backoff: 'exponential',
    baseDelayMs: 500,
    maxDelayMs: 10_000,
};

const RETRYABLE_CODES = ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT'];

export class RetryHandler {
    private config: RetryConfig;

    constructor(config: Partial<RetryConfig> = {}) {
        this.config = { ...DEFAULT_RETRY_CONFIG, ...config };
    }

    async execute<T>(
        fn: () => Promise<T>,
        isRetryable: (error: unknown) => boolean = RetryHandler.isRetryableError,
    ): Promise<T> {
        for (let attempt = 1; ; attempt++) {
            try {
                return await fn();
            } catch (error) {
                if (attempt >= this.config.maxAttempts || !isRetryable(error)) throw error;
                await new Promise((resolve) => setTimeout(resolve, this.delayFor(attempt)));
            }
        }
    }

    private delayFor(attempt: number): number {
        const { backoff, baseDelayMs, maxDelayMs } = this.config;
        const delay = backoff === 'exponential' ? baseDelayMs * 2 ** (attempt - 1) : baseDelayMs * attempt;
        const jitter = delay * 0.25 * (Math.random() * 2 - 1); // ±25%
        return Math.min(delay + jitter, maxDelayMs);
    }

    /** Network errors and errors carrying an HTTP status >= 500 are retryable. */
    static isRetryableError(error: unknown): boolean {
        if (typeof error !== 'object' || error === null) return false;
        const { code, status } = error as { code?: unknown; status?: unknown };
        if (typeof code === 'string') return RETRYABLE_CODES.includes(code);
        return typeof status === 'number' && status >= 500;
    }
}
