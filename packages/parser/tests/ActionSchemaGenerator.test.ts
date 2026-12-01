
import { describe, it, expect } from 'vitest';
import { ActionSchemaGenerator } from '../src/generators/ActionSchemaGenerator.js';
import type { Route, ProjectInfo, AuthenticationConfig } from '../src/types/index.js';

describe('ActionSchemaGenerator', () => {
    const projectInfo: ProjectInfo = {
        name: 'test-project',
        version: '1.0.0',
        framework: 'express',
        rootPath: '/tmp/test',
    };

    const noAuth: AuthenticationConfig = { type: 'none', required: false };

    it('generates action with correct ID', () => {
        const route: Route = {
            method: 'GET',
            path: '/api/users/:id',
            handler: { file: 'app.js', name: 'getUser' },
            middlewares: [],
            parameters: {
                path: { id: { type: 'string', required: true } },
            },
            source: { file: 'app.js', line: 10 },
        };

        const generator = new ActionSchemaGenerator();
        const actions = generator.generate([route], noAuth, projectInfo);

        expect(actions.length).toBe(1);
        expect(actions[0].id).toBe('users_get_by_id');
        expect(actions[0].method).toBe('GET');
        expect(actions[0].path).toBe('/api/users/:id');
    });


    it('merges route-level auth over global auth', () => {
        const routeAuth: AuthenticationConfig = { type: 'jwt', required: true, headerName: 'Authorization' };
        const route: Route = {
            method: 'GET',
            path: '/api/profile',
            handler: { file: 'app.js' },
            middlewares: ['authMiddleware'],
            parameters: {},
            authentication: routeAuth,
            source: { file: 'app.js' },
        };

        const generator = new ActionSchemaGenerator();
        const actions = generator.generate([route], noAuth, projectInfo);

        expect(actions[0].authentication.type).toBe('jwt');
        expect(actions[0].authentication.required).toBe(true);
    });

    it('tags actions correctly', () => {
        const route: Route = {
            method: 'GET',
            path: '/api/users',
            handler: { file: 'app.js' },
            middlewares: [],
            parameters: {},
            source: { file: 'app.js' },
        };

        const generator = new ActionSchemaGenerator();
        const actions = generator.generate([route], noAuth, projectInfo);

        expect(actions[0].tags).toContain('users');
        expect(actions[0].tags).toContain('get');
        expect(actions[0].tags).toContain('public');
    });

    it('marks GET as retryable and idempotent', () => {
        const route: Route = {
            method: 'GET',
            path: '/api/health',
            handler: { file: 'app.js' },
            middlewares: [],
            parameters: {},
            source: { file: 'app.js' },
        };

        const generator = new ActionSchemaGenerator();
        const actions = generator.generate([route], noAuth, projectInfo);

        expect(actions[0].execution.retryable).toBe(true);
        expect(actions[0].execution.idempotent).toBe(true);
    });

    it('marks POST as non-retryable', () => {
        const route: Route = {
            method: 'POST',
            path: '/api/users',
            handler: { file: 'app.js' },
            middlewares: [],
            parameters: {},
            source: { file: 'app.js' },
        };

        const generator = new ActionSchemaGenerator();
        const actions = generator.generate([route], noAuth, projectInfo);

        expect(actions[0].execution.retryable).toBe(false);
        expect(actions[0].execution.idempotent).toBe(false);
    });
});
