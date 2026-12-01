// packages/parser/src/generators/CorgentsJSONGenerator.ts
// Generate corgents/actions.json (the manifest @corgents/core loads) from a ParseResult

import type {
    Action,
    CorgentsAction,
    CorgentsJSON,
    CorgentsParamDef,
    ParseResult,
} from '../types/index.js';

export class CorgentsJSONGenerator {
    /**
     * Generate a CorgentsJSON from a ParseResult.
     * If an existing CorgentsJSON is provided, merges: preserves user edits to name/description.
     */
    generate(
        result: ParseResult,
        projectName: string,
        projectVersion: string,
        existing?: CorgentsJSON
    ): CorgentsJSON {
        const newActions = result.actions.map((action) =>
            this.actionToSimple(action)
        );

        let finalActions: CorgentsAction[];
        if (existing) {
            finalActions = this.mergeActions(existing.actions, newActions);
        } else {
            finalActions = newActions;
        }

        return {
            name: projectName,
            version: projectVersion,
            actions: finalActions,
        };
    }

    /**
     * Convert a parser Action into a flat CorgentsAction.
     */
    actionToSimple(action: Action): CorgentsAction {
        return {
            id: action.id,
            description: action.description,
            method: action.method,
            path: action.path,
            params: this.flattenParams(action),
            tags: action.tags,
        };
    }

    /**
     * Flatten all param groups (path, query, body) into a single flat map.
     */
    private flattenParams(action: Action): Record<string, CorgentsParamDef> {
        const flat: Record<string, CorgentsParamDef> = {};
        const props = action.parameters.properties;

        const extractGroup = (group: unknown) => {
            const g = group as { properties?: Record<string, unknown> };
            if (!g?.properties) return;
            for (const [name, schema] of Object.entries(g.properties)) {
                const s = schema as Record<string, unknown>;
                const def: CorgentsParamDef = {
                    type: (s.type as string) || 'string',
                };
                if (s.required !== undefined) def.required = s.required as boolean;
                if (s.description) def.description = s.description as string;
                flat[name] = def;
            }
        };

        extractGroup(props.path);
        extractGroup(props.query);
        extractGroup(props.body);

        return flat;
    }

    /**
     * Merge existing (user-edited) actions with newly parsed actions.
     */
    private mergeActions(
        existing: CorgentsAction[],
        incoming: CorgentsAction[]
    ): CorgentsAction[] {
        const incomingMap = new Map(incoming.map((a) => [a.id, a]));
        const existingMap = new Map(existing.map((a) => [a.id, a]));
        const merged: CorgentsAction[] = [];

        // Update existing actions, preserve user edits to description
        for (const ex of existing) {
            const inc = incomingMap.get(ex.id);
            if (inc) {
                merged.push({
                    ...inc,
                    description: ex.description,
                });
            }
            // If not in incoming, the route was removed — drop it
        }

        // Add new actions not in existing
        for (const [id, action] of incomingMap) {
            if (!existingMap.has(id)) {
                merged.push(action);
            }
        }

        return merged;
    }

    /**
     * Serialize CorgentsJSON to a formatted JSON string.
     */
    toJSONString(data: CorgentsJSON): string {
        return JSON.stringify(data, null, 2) + '\n';
    }
}
