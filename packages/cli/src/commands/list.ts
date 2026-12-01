// `corgents list`: show the actions in corgents/actions.json.

import { Command } from 'commander';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { readManifest } from '@corgents/core';
import { color, log } from '../ui.js';

export const listCommand = new Command('list')
    .description('List the actions in corgents/actions.json')
    .option('-f, --file <path>', 'manifest file', 'corgents/actions.json')
    .action((options: { file: string }) => {
        const file = resolve(options.file);
        if (!existsSync(file)) {
            log.warn(`${options.file} not found. Run "corgents generate" first.`);
            process.exitCode = 1;
            return;
        }

        const { actions } = readManifest(file);
        for (const action of actions) {
            log.info(`${color.bold(action.id.padEnd(32))} ${color.cyan(action.method.padEnd(6))} ${action.path}`);
            if (action.description) log.step(action.description);
        }
        log.info(color.dim(`\n${actions.length} actions. Hand-written actions are registered in code; ` +
            'see them at GET /corgents/actions on your running server.'));
    });
