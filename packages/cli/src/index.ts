#!/usr/bin/env node
// corgents CLI entry point.

import { Command } from 'commander';
import { exportCommand } from './commands/export.js';
import { generateCommand } from './commands/generate.js';
import { initCommand } from './commands/init.js';
import { knowledgeCommand } from './commands/knowledge.js';
import { listCommand } from './commands/list.js';
import { skillCommand } from './commands/skill.js';

const { version } = require('../package.json') as { version: string };

new Command()
    .name('corgents')
    .description('Corgents CLI: scaffold, generate actions from your routes, and set up coding agents')
    .version(version)
    .addCommand(initCommand)
    .addCommand(generateCommand)
    .addCommand(skillCommand)
    .addCommand(listCommand)
    .addCommand(exportCommand)
    .addCommand(knowledgeCommand)
    .parseAsync(process.argv)
    .catch((error: Error) => {
        console.error(error.message);
        process.exit(1);
    });
