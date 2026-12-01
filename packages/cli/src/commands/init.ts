// `corgents init`: scaffold corgents/ and install the coding-agent skill.

import { Command } from 'commander';
import { relative } from 'path';
import { detectFlavor, scaffold } from '../scaffold.js';
import { installSkill, parseTargets } from '../skill.js';
import { color, log } from '../ui.js';
import { printSkillResults } from './skill.js';

export const initCommand = new Command('init')
    .description('Scaffold corgents/ in this project and install the coding-agent skill')
    .option('--no-skill', 'do not install the coding-agent skill')
    .option('--skill-only', 'only install the coding-agent skill')
    .option('--agents <list>', 'skill targets, comma separated: claude,agents', 'claude,agents')
    .action((options: { skill: boolean; skillOnly?: boolean; agents: string }) => {
        const root = process.cwd();
        const targets = parseTargets(options.agents);

        if (!options.skillOnly) {
            const flavor = detectFlavor(root);
            log.info(`Scaffolding Corgents (${flavor === 'ts' ? 'TypeScript' : flavor === 'esm' ? 'ES modules' : 'CommonJS'})`);
            for (const result of scaffold(root, flavor)) {
                log.step(`${result.status.padEnd(8)} ${relative(root, result.file)}`);
            }
        }

        if (options.skill) {
            log.info('Installing coding-agent skill');
            printSkillResults(root, installSkill(root, targets));
        }

        log.success('Done. Next steps:');
        log.info(`  1. ${color.cyan('npm install @corgents/core')}`);
        log.info(`  2. In your server: ${color.cyan("const corgents = require('./corgents'); corgents.attach(app);")}`);
        log.info(`  3. Set ${color.cyan('CORGENTS_API_KEY')} and add ${color.cyan('<script src="/corgents/widget.js"></script>')} to a page`);
        log.info(`  4. ${color.cyan('npx corgents generate')} to turn your routes into actions`);
        if (options.skill) log.info(`  Or ask your coding agent: ${color.dim('"Use the corgents skill to add actions for this app"')}`);
    });
