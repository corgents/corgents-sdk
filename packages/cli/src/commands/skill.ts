// `corgents skill`: (re)install the coding-agent skill only.

import { Command } from 'commander';
import { relative } from 'path';
import { installSkill, parseTargets, type SkillResult } from '../skill.js';
import { log } from '../ui.js';

export function printSkillResults(root: string, results: SkillResult[]): void {
    for (const result of results) {
        log.step(`${result.status.padEnd(9)} ${relative(root, result.file)}`);
    }
}

export const skillCommand = new Command('skill')
    .description('Install or update the Corgents skill for coding agents (Claude Code, Codex, Cursor, ...)')
    .option('--agents <list>', 'targets, comma separated: claude (.claude/skills), agents (AGENTS.md)', 'claude,agents')
    .action((options: { agents: string }) => {
        const root = process.cwd();
        printSkillResults(root, installSkill(root, parseTargets(options.agents)));
        log.success('Coding-agent skill installed');
    });
