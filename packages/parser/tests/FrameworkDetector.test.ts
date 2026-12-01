
import { describe, it, expect } from 'vitest';
import { FrameworkDetector } from '../src/detectors/FrameworkDetector.js';
import { join } from 'path';

describe('FrameworkDetector', () => {
    it('detects Express from package.json', async () => {
        const detector = new FrameworkDetector(join(__dirname, 'fixtures/express-app'));
        const frameworks = await detector.detect();

        expect(frameworks.length).toBe(1);
        expect(frameworks[0].name).toBe('express');
        expect(frameworks[0].version).toMatch(/^\^4/);
    });

    it('returns empty array for directory without frameworks', async () => {
        const detector = new FrameworkDetector('/tmp');
        const frameworks = await detector.detect();
        expect(frameworks).toEqual([]);
    });
});
