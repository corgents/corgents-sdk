// packages/parser/src/core/Cache.ts
// File-hash based parse cache to skip unchanged files

import { createHash } from 'crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import type { Route } from '../types/index.js';

interface CacheEntry {
    hash: string;
    routes: Route[];
    timestamp: number;
}

interface CacheData {
    version: string;
    entries: Record<string, CacheEntry>;
}

const CACHE_VERSION = '1.0.0';

export class Cache {
    private data: CacheData;
    private cachePath: string;

    constructor(projectRoot: string) {
        this.cachePath = join(projectRoot, '.corgents', 'cache.json');
        this.data = this.load();
    }

    /**
     * Check if a file has changed since last parse
     */
    hasChanged(filePath: string): boolean {
        const currentHash = this.hashFile(filePath);
        const entry = this.data.entries[filePath];
        if (!entry) return true;
        return entry.hash !== currentHash;
    }

    /**
     * Get cached routes for a file (returns null if stale or missing)
     */
    get(filePath: string): Route[] | null {
        if (this.hasChanged(filePath)) return null;
        return this.data.entries[filePath]?.routes ?? null;
    }

    /**
     * Store parsed routes for a file
     */
    set(filePath: string, routes: Route[]): void {
        this.data.entries[filePath] = {
            hash: this.hashFile(filePath),
            routes,
            timestamp: Date.now(),
        };
    }

    /**
     * Persist cache to disk
     */
    save(): void {
        const dir = dirname(this.cachePath);
        if (!existsSync(dir)) {
            mkdirSync(dir, { recursive: true });
        }
        writeFileSync(this.cachePath, JSON.stringify(this.data, null, 2));
    }

    /**
     * Clear all cached entries
     */
    clear(): void {
        this.data.entries = {};
    }

    private load(): CacheData {
        if (!existsSync(this.cachePath)) {
            return { version: CACHE_VERSION, entries: {} };
        }

        try {
            const content = readFileSync(this.cachePath, 'utf-8');
            const data = JSON.parse(content) as CacheData;

            // Invalidate if version mismatch
            if (data.version !== CACHE_VERSION) {
                return { version: CACHE_VERSION, entries: {} };
            }

            return data;
        } catch {
            return { version: CACHE_VERSION, entries: {} };
        }
    }

    private hashFile(filePath: string): string {
        try {
            const content = readFileSync(filePath, 'utf-8');
            return createHash('sha256').update(content).digest('hex');
        } catch {
            return '';
        }
    }
}
