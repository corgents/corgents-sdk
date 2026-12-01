import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative } from 'path';
import { detectFlavor, scaffold } from '../src/scaffold';

function project(files: Record<string, string> = {}) {
    const root = mkdtempSync(join(tmpdir(), 'corgents-init-'));
    for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
    return root;
}

describe('scaffold', () => {
    it('detects the project flavor', () => {
        expect(detectFlavor(project({ 'package.json': '{}' }))).toBe('cjs');
        expect(detectFlavor(project({ 'package.json': '{"type":"module"}' }))).toBe('esm');
        expect(detectFlavor(project({ 'package.json': '{}', 'tsconfig.json': '{}' }))).toBe('ts');
    });

    it('creates corgents/ with an empty manifest and an example action', () => {
        const root = project({ 'package.json': '{"name":"shop","version":"2.0.0"}', '.gitignore': 'node_modules' });
        const results = scaffold(root);

        expect(results.map((r) => `${r.status} ${relative(root, r.file)}`)).toEqual([
            'created corgents/index.js',
            'created corgents/actions.json',
            'created corgents/actions/example.js',
            'updated .gitignore',
        ]);
        expect(JSON.parse(readFileSync(join(root, 'corgents/actions.json'), 'utf-8'))).toEqual({ name: 'shop', version: '2.0.0', actions: [] });
        expect(readFileSync(join(root, 'corgents/index.js'), 'utf-8')).toContain("require('./actions/example')(corgents)");
        expect(readFileSync(join(root, '.gitignore'), 'utf-8')).toBe('node_modules\n.corgents/\n');
    });

    it('never overwrites existing files', () => {
        const root = project({ 'package.json': '{}' });
        scaffold(root);
        writeFileSync(join(root, 'corgents/index.js'), '// mine');

        expect(scaffold(root).every((r) => r.status === 'exists')).toBe(true);
        expect(readFileSync(join(root, 'corgents/index.js'), 'utf-8')).toBe('// mine');
    });

    it('writes TypeScript files in TypeScript projects', () => {
        const root = project({ 'package.json': '{}', 'tsconfig.json': '{}' });
        const files = scaffold(root).map((r) => relative(root, r.file));
        expect(files).toContain('corgents/index.ts');
        expect(readFileSync(join(root, 'corgents/actions/example.ts'), 'utf-8')).toContain("import type { Corgents } from '@corgents/core'");
    });
});
