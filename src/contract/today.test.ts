// @vitest-environment node
/// <reference types="node" />
import { afterEach, describe, expect, it } from 'vitest';
import { localDay } from './today';

const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

describe('localDay', () => {
  it('an instant is the day on the wall where the phone is', () => {
    process.env.TZ = 'America/New_York';
    expect(localDay('2026-12-10T04:40:00.000Z')).toBe('2026-12-09'); // 23:40 on the 9th
    process.env.TZ = 'Asia/Kolkata';
    expect(localDay('2026-12-09T19:00:00.000Z')).toBe('2026-12-10'); // 00:30 on the 10th
  });

  it('a date, or a time with an offset, keeps the day written in it wherever it is read', () => {
    process.env.TZ = 'America/New_York';
    expect(localDay('2026-11-13')).toBe('2026-11-13');
    expect(localDay('2026-11-14T00:30:00+05:30')).toBe('2026-11-14');
  });
});
