import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
    END_MARKER, START_MARKER, agentsSection, installSkill, parseTargets, readSkillTemplate, upsertSection,
} from '../src/skill';

const tempProject = () => mkdtempSync(join(tmpdir(), 'corgents-skill-'));

describe('skill template', () => {
    it('is a valid Claude Code skill (frontmatter with name and description)', () => {
        const template = readSkillTemplate();
        const frontmatter = template.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
        expect(frontmatter).toMatch(/^name: corgents$/m);
        expect(frontmatter).toMatch(/^description: .{40,}$/m);
    });

    it('documents the real API', () => {
        const template = readSkillTemplate();
        for (const snippet of ['corgents.action(', 'handler: async (args, context)', 'clientContext', 'npx corgents generate', '/corgents/execute/']) {
            expect(template).toContain(snippet);
        }
    });
});

describe('upsertSection', () => {
    const section = `${START_MARKER}\nnew\n${END_MARKER}`;

    it('appends to existing content without touching it', () => {
        expect(upsertSection('# Mine\n\nKeep me.\n', section)).toBe(`# Mine\n\nKeep me.\n\n${section}\n`);
    });

    it('replaces only the text between the markers', () => {
        const existing = `before\n${START_MARKER}\nold\n${END_MARKER}\nafter\n`;
        expect(upsertSection(existing, section)).toBe(`before\n${section}\nafter\n`);
    });

    it('creates the section in an empty file', () => {
        expect(upsertSection('', section)).toBe(`${section}\n`);
    });
});

describe('installSkill', () => {
    it('writes the Claude skill and an AGENTS.md section, idempotently', () => {
        const root = tempProject();
        writeFileSync(join(root, 'AGENTS.md'), '# Project rules\n\nUse tabs.\n');

        const first = installSkill(root);
        expect(first.map((r) => `${r.target}:${r.status}`)).toEqual(['claude:created', 'agents:updated']);

        const agents = readFileSync(join(root, 'AGENTS.md'), 'utf-8');
        expect(agents.startsWith('# Project rules\n\nUse tabs.\n')).toBe(true);
        expect(agents).toContain(agentsSection(readSkillTemplate()));
        expect(agents).not.toContain('name: corgents'); // no YAML frontmatter in AGENTS.md
        expect(agents).toContain('## Corgents integration'); // nested under the file's own title
        expect(readFileSync(join(root, '.claude/skills/corgents/SKILL.md'), 'utf-8')).toBe(readSkillTemplate());

        const second = installSkill(root);
        expect(second.map((r) => r.status)).toEqual(['unchanged', 'unchanged']);
        expect(readFileSync(join(root, 'AGENTS.md'), 'utf-8')).toBe(agents);
    });

    it('installs only the requested targets', () => {
        const root = tempProject();
        installSkill(root, parseTargets('agents'));
        expect(existsSync(join(root, 'AGENTS.md'))).toBe(true);
        expect(existsSync(join(root, '.claude'))).toBe(false);
    });

    it('rejects unknown targets', () => {
        expect(parseTargets(undefined)).toEqual(['claude', 'agents']);
        expect(parseTargets(' Claude , claude ')).toEqual(['claude']);
        expect(() => parseTargets('claude,cursor')).toThrow(/Unknown agent target "cursor"/);
    });
});
