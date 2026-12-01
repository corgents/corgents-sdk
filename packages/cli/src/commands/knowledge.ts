// `corgents knowledge push|pull`: sync corgents/knowledge/*.md with Corgents Cloud.

import { Command } from 'commander';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { CloudClient, resolveApiKey, resolveServerUrl } from '@corgents/core';
import { log } from '../ui.js';

const KNOWLEDGE_DIR = resolve('corgents', 'knowledge');

function cloudClient(): CloudClient | undefined {
    const apiKey = resolveApiKey();
    if (!apiKey) {
        log.warn('Set CORGENTS_API_KEY to sync knowledge with Corgents Cloud.');
        process.exitCode = 1;
        return undefined;
    }
    return new CloudClient(resolveServerUrl(), apiKey);
}

export const knowledgeCommand = new Command('knowledge')
    .description('Sync corgents/knowledge/*.md with Corgents Cloud');

knowledgeCommand
    .command('push')
    .description('Upload corgents/knowledge/*.md')
    .action(async () => {
        if (!existsSync(KNOWLEDGE_DIR)) {
            log.warn('No corgents/knowledge/ directory. Add markdown files there first.');
            return;
        }
        const entries = readdirSync(KNOWLEDGE_DIR)
            .filter((file) => file.endsWith('.md'))
            .map((filename) => ({ filename, content: readFileSync(join(KNOWLEDGE_DIR, filename), 'utf-8') }));

        const cloud = cloudClient();
        if (!cloud) return;
        try {
            await cloud.pushKnowledge(entries, process.env.CORGENTS_WORKSPACE_ID);
            log.success(`Pushed ${entries.length} knowledge files`);
        } catch (error) {
            log.error(`Push failed: ${(error as Error).message}`);
            process.exitCode = 1;
        }
    });

knowledgeCommand
    .command('pull')
    .description('Download knowledge files into corgents/knowledge/')
    .action(async () => {
        const cloud = cloudClient();
        if (!cloud) return;
        try {
            const entries = await cloud.pullKnowledge(process.env.CORGENTS_WORKSPACE_ID);
            mkdirSync(KNOWLEDGE_DIR, { recursive: true });
            for (const entry of entries) writeFileSync(join(KNOWLEDGE_DIR, entry.filename), entry.content);
            log.success(`Pulled ${entries.length} knowledge files into corgents/knowledge/`);
        } catch (error) {
            log.error(`Pull failed: ${(error as Error).message}`);
            process.exitCode = 1;
        }
    });
