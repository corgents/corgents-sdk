// auth-vault.ts
// AuthInjector: optional static credentials for proxied routes, read from
// `.corgents/auth.json` (never commit this file). Useful for service-to-service
// calls where there is no end user. Per-request client context always takes
// precedence over these defaults.

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import type { AuthCredential, AuthVault } from './types.js';

export class AuthInjector {
    private vault: AuthVault | null = null;
    private readonly vaultPath: string;

    constructor(projectRoot: string) {
        this.vaultPath = join(projectRoot, '.corgents', 'auth.json');
    }

    /** Read the vault from disk. Missing or invalid files mean "no credentials". */
    load(): void {
        this.vault = null;
        if (!existsSync(this.vaultPath)) return;
        try {
            this.vault = JSON.parse(readFileSync(this.vaultPath, 'utf-8')) as AuthVault;
        } catch {
            this.vault = null;
        }
    }

    /** Per-action credential, falling back to the default one. */
    getCredential(actionId: string): AuthCredential | null {
        return this.vault?.actions?.[actionId] ?? this.vault?.default ?? null;
    }

    hasCredentials(): boolean {
        return !!this.vault && (!!this.vault.default || Object.keys(this.vault.actions ?? {}).length > 0);
    }

    /** Return a copy of `headers` with the action's credential added. */
    injectHeaders(actionId: string, headers: Record<string, string> = {}): Record<string, string> {
        const cred = this.getCredential(actionId);
        if (!cred) return headers;

        const result = { ...headers };
        switch (cred.type) {
            case 'bearer':
                result['Authorization'] = `Bearer ${cred.value}`;
                break;
            case 'basic':
                result['Authorization'] = `Basic ${cred.value}`;
                break;
            case 'api-key':
                result[cred.header_name || 'X-API-Key'] = cred.value;
                break;
            case 'header':
                if (cred.header_name) result[cred.header_name] = cred.value;
                break;
        }
        return result;
    }
}
