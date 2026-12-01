// skill.ts
// Installs the Corgents coding-agent skill into a project so tools like Claude
// Code, Codex and Cursor know how to write Corgents actions:
//
//   claude  -> .claude/skills/corgents/SKILL.md   (Claude Code skill; file is owned by Corgents)
//   agents  -> a marked section in AGENTS.md      (read by Codex, Cursor and others)
//
// AGENTS.md is never overwritten: only the text between the corgents markers is
// replaced, or the section is appended. Running it twice changes nothing.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

export type SkillTarget = 'claude' | 'agents';
export const SKILL_TARGETS: SkillTarget[] = ['claude', 'agents'];

export const START_MARKER = '<!-- corgents:start -->';
export const END_MARKER = '<!-- corgents:end -->';

export interface SkillResult {
    target: SkillTarget;
    file: string;
    status: 'created' | 'updated' | 'unchanged';
}

/** The skill template shipped with this package (templates/SKILL.md). */
export function readSkillTemplate(): string {
    return readFileSync(join(__dirname, '..', 'templates', 'SKILL.md'), 'utf-8');
}

/** Parse a `--agents claude,agents` value. Throws on unknown names. */
export function parseTargets(value: string | undefined): SkillTarget[] {
    if (!value) return SKILL_TARGETS;
    const names = value.split(',').map((name) => name.trim().toLowerCase()).filter(Boolean);
    for (const name of names) {
        if (!SKILL_TARGETS.includes(name as SkillTarget)) {
            throw new Error(`Unknown agent target "${name}". Use: ${SKILL_TARGETS.join(', ')}`);
        }
    }
    return [...new Set(names)] as SkillTarget[];
}

/** Write the skill for each target into `projectRoot`. */
export function installSkill(projectRoot: string, targets: SkillTarget[] = SKILL_TARGETS): SkillResult[] {
    const template = readSkillTemplate();
    return targets.map((target) =>
        target === 'claude'
            ? writeIfChanged(join(projectRoot, '.claude', 'skills', 'corgents', 'SKILL.md'), () => template, 'claude')
            : writeIfChanged(join(projectRoot, 'AGENTS.md'), (existing) => upsertSection(existing, agentsSection(template)), 'agents'),
    );
}

/**
 * AGENTS.md section: the skill body without YAML frontmatter, headings demoted
 * one level so it nests under the file's own title, wrapped in markers.
 */
export function agentsSection(template: string): string {
    const body = demoteHeadings(template.replace(/^---\n[\s\S]*?\n---\n+/, '').trim());
    return `${START_MARKER}\n<!-- Managed by \`npx corgents skill\`. Edits inside these markers are overwritten. -->\n\n${body}\n\n${END_MARKER}`;
}

function demoteHeadings(markdown: string): string {
    let inCode = false;
    return markdown
        .split('\n')
        .map((line) => {
            if (line.startsWith('```')) inCode = !inCode;
            return !inCode && /^#{1,5} /.test(line) ? `#${line}` : line;
        })
        .join('\n');
}

/** Replace the marked section in `existing`, or append it. Content outside the markers is untouched. */
export function upsertSection(existing: string, section: string): string {
    const start = existing.indexOf(START_MARKER);
    const end = existing.indexOf(END_MARKER, start);
    if (start !== -1 && end !== -1) {
        return existing.slice(0, start) + section + existing.slice(end + END_MARKER.length);
    }
    if (!existing.trim()) return `${section}\n`;
    return `${existing.replace(/\s*$/, '')}\n\n${section}\n`;
}

function writeIfChanged(file: string, render: (existing: string) => string, target: SkillTarget): SkillResult {
    const existed = existsSync(file);
    const before = existed ? readFileSync(file, 'utf-8') : '';
    const after = render(before);
    if (existed && after === before) return { target, file, status: 'unchanged' };

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, after);
    return { target, file, status: existed ? 'updated' : 'created' };
}
