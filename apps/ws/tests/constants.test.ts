import { describe, expect, it } from 'vitest';
import { DEFAULT_TIME_CONTROL, TIME_CONTROLS, findTimeControl, timeControlFromMs } from '../src/constants';

describe('time controls', () => {
    it('finds a known control', () => {
        expect(findTimeControl('5+0')?.baseMs).toBe(5 * 60 * 1000);
    });

    it('rejects unknown ids', () => {
        expect(findTimeControl('1+0')).toBeUndefined();
        expect(findTimeControl(undefined)).toBeUndefined();
    });

    it('maps saved milliseconds back to a control', () => {
        for (const tc of TIME_CONTROLS) expect(timeControlFromMs(tc.baseMs)).toBe(tc);
    });

    it('falls back to the default for odd values', () => {
        expect(timeControlFromMs(12345)).toBe(DEFAULT_TIME_CONTROL);
    });
    
    it('faster games get a shorter first-move window', () => {
        const windows = TIME_CONTROLS.map((tc) => tc.firstMoveMs);
        expect(windows).toEqual([...windows].sort((x, y) => x - y));
    });
});