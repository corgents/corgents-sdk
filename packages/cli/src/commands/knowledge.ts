// `corgents knowledge push|pull`: sync corgents/knowledge/*.md with Corgents Cloud.
// Push mirrors the folder (files deleted locally are removed from the cloud);
// knowledge added in the dashboard is not affected.

import { Command } from 'commander';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { CloudClient, resolveApiKey, resolveServerUrl } from '@corgents/core';
import { log } from '../ui.js';

const KNOWLEDGE_DIR = resolve('corgents', 'knowledge');

/** A plain file name such as `faq.md`. Anything else is refused, so a pull can't write outside the folder. */
export const KNOWLEDGE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.md$/;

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
        const files = readdirSync(KNOWLEDGE_DIR).filter((file) => file.endsWith('.md'));
        const skipped = files.filter((file) => !KNOWLEDGE_FILENAME.test(file));
        for (const file of skipped) log.warn(`Skipping ${file}: use letters, digits, ".", "-" or "_" in file names`);
        const entries = files
            .filter((file) => KNOWLEDGE_FILENAME.test(file))
            .map((filename) => ({ filename, content: readFileSync(join(KNOWLEDGE_DIR, filename), 'utf-8') }));

        const cloud = cloudClient();
        if (!cloud) return;
        try {
            const result = await cloud.pushKnowledge(entries, process.env.CORGENTS_WORKSPACE_ID);
            const parts = [
                [result.created.length, 'added'],
                [result.updated.length, 'updated'],
                [result.deleted.length, 'removed'],
                [result.unchanged.length, 'unchanged'],
            ].filter(([n]) => n).map(([n, what]) => `${n} ${what}`);
            log.success(`Pushed ${entries.length} knowledge files${parts.length ? ` (${parts.join(', ')})` : ''}`);
            for (const { filename, error } of result.failed) log.warn(`${filename} was saved but can't be searched: ${error}`);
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
            let written = 0;
            for (const entry of entries) {
                if (!KNOWLEDGE_FILENAME.test(entry.filename)) {
                    log.warn(`Skipping unsafe file name from the cloud: ${JSON.stringify(entry.filename)}`);
                    continue;
                }
                writeFileSync(join(KNOWLEDGE_DIR, entry.filename), entry.content);
                written++;
            }
            log.success(`Pulled ${written} knowledge files into corgents/knowledge/`);
        } catch (error) {
            log.error(`Pull failed: ${(error as Error).message}`);
            process.exitCode = 1;
        }
    });
