
import { describe, it, expect } from 'vitest';
import { AuthDetector } from '../src/detectors/AuthDetector.js';
import { ASTWalker } from '../src/core/ASTWalker.js';
import { join } from 'path';

const AUTH_APP = join(__dirname, 'fixtures/express-app/app.js');

describe('AuthDetector', () => {
    it('detects JWT auth from the auth example', () => {
        const ast = ASTWalker.parseFile(AUTH_APP);
        const detector = new AuthDetector();
        const auth = detector.detect(ast, ['authMiddleware']);

        expect(auth.type).toBe('jwt');
        expect(auth.required).toBe(true);
    });

    it('detects custom auth from middleware names', () => {
        const ast = ASTWalker.parseCode('const x = 1;'); // minimal AST
        const detector = new AuthDetector();
        const auth = detector.detect(ast, ['verifyToken']);

        expect(auth.required).toBe(true);
        expect(auth.middleware).toBe('verifyToken');
    });

    it('returns none when no auth patterns found', () => {
        const ast = ASTWalker.parseCode('const x = 1;');
        const detector = new AuthDetector();
        const auth = detector.detect(ast, []);

        expect(auth.type).toBe('none');
        expect(auth.required).toBe(false);
    });
});
