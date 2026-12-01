// `corgents export`: convert corgents/actions.json to an MCP tool manifest.

import { Command } from 'commander';
import { existsSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { readManifest } from '@corgents/core';
import { log } from '../ui.js';

export const exportCommand = new Command('export')
    .description('Export corgents/actions.json to another format')
    .option('--format <format>', 'export format (mcp)', 'mcp')
    .option('-o, --output <path>', 'output file', 'mcp.json')
    .action((options: { format: string; output: string }) => {
        if (options.format !== 'mcp') {
            log.error(`Unsupported format "${options.format}". Supported: mcp`);
            process.exitCode = 1;
            return;
        }
        const file = resolve('corgents', 'actions.json');
        if (!existsSync(file)) {
            log.warn('corgents/actions.json not found. Run "corgents generate" first.');
            process.exitCode = 1;
            return;
        }

        const tools = readManifest(file).actions.map((action) => ({
            name: action.id,
            description: action.description,
            inputSchema: { type: 'object', properties: action.params ?? {} },
        }));
        const manifest = {
            schema_version: '1.0',
            name_for_model: 'corgents_tools',
            description_for_model: 'Corgents server actions available as MCP tools.',
            tools,
        };
        writeFileSync(resolve(options.output), JSON.stringify(manifest, null, 2));
        log.success(`Exported ${tools.length} tools to ${options.output} (MCP format)`);
    });
