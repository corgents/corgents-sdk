// `corgents generate`: scan the codebase and write corgents/actions.json.
// Descriptions you edit in actions.json are kept on the next run.

import { Command } from 'commander';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, relative, resolve } from 'path';
import { CorgentsJSONGenerator, Parser, type CorgentsJSON } from '@corgents/parser';
import { readPackageJson } from '../scaffold.js';
import { color, log } from '../ui.js';

export const generateCommand = new Command('generate')
    .description('Scan your routes and generate corgents/actions.json')
    .option('-p, --path <path>', 'project to scan', '.')
    .option('-o, --output <path>', 'directory that contains (or will contain) corgents/', '.')
    .action(async (options: { path: string; output: string }) => {
        const projectRoot = resolve(options.path);
        const outputFile = join(resolve(options.output), 'corgents', 'actions.json');

        try {
            const parser = new Parser(projectRoot);
            const frameworks = await parser.detectFrameworks();
            log.info(`Framework: ${color.cyan(frameworks[0]?.name ?? 'none detected')}`);

            const result = await parser.parseWithStats();
            log.info(`Found ${color.green(result.actions.length)} routes ` +
                color.dim(`(${result.statistics.authenticated} authenticated, ${result.statistics.public} public)`));

            const existing = existsSync(outputFile)
                ? (JSON.parse(readFileSync(outputFile, 'utf-8')) as CorgentsJSON)
                : undefined;
            const pkg = readPackageJson(projectRoot);
            const generator = new CorgentsJSONGenerator();
            const manifest = generator.generate(result, pkg.name ?? 'my-app', pkg.version ?? '0.0.0', existing);

            mkdirSync(join(outputFile, '..'), { recursive: true });
            writeFileSync(outputFile, generator.toJSONString(manifest));
            log.success(`Wrote ${relative(process.cwd(), outputFile)} (${manifest.actions.length} actions)`);
        } catch (error) {
            log.error(`Generation failed: ${(error as Error).message}`);
            process.exitCode = 1;
        }
    });
