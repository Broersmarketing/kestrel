import { runMigrations } from './migrate';

describe('runMigrations', () => {
  const steps = {
    0: (state: unknown) => ({ ...(state as object), b: 1 }),
    1: (state: unknown) => ({ ...(state as object), c: 2 }),
    3: (state: unknown) => ({ ...(state as object), d: 3 }),
  };

  it('applies every step from the stored version up to the current one, in order', () => {
    expect(runMigrations({ a: 0 }, 0, 4, steps)).toEqual({ a: 0, b: 1, c: 2, d: 3 });
    expect(runMigrations({ a: 0 }, 1, 4, steps)).toEqual({ a: 0, c: 2, d: 3 });
    expect(runMigrations({ a: 0 }, 2, 3, steps)).toEqual({ a: 0 });
    expect(runMigrations({ a: 0 }, 0, 1, steps)).toEqual({ a: 0, b: 1 });
  });

  it('passes the output of one step to the next', () => {
    const order: number[] = [];
    runMigrations(0, 0, 3, {
      0: (state) => (order.push(state as number), 10),
      1: (state) => (order.push(state as number), 20),
      2: (state) => (order.push(state as number), 30),
    });
    expect(order).toEqual([0, 10, 20]);
  });

  it('returns the payload untouched when it is current or newer', () => {
    const payload = { a: 0 };
    expect(runMigrations(payload, 4, 4, steps)).toBe(payload);
    expect(runMigrations(payload, 9, 4, steps)).toBe(payload);
  });

  it('treats a nonsensical stored version as 0', () => {
    expect(runMigrations({ a: 0 }, -3, 2, steps)).toEqual({ a: 0, b: 1, c: 2 });
    expect(runMigrations({ a: 0 }, 1.5, 2, steps)).toEqual({ a: 0, b: 1, c: 2 });
    expect(runMigrations({ a: 0 }, Number.NaN, 1, steps)).toEqual({ a: 0, b: 1 });
  });

  it('yields undefined when a step throws, so the store falls back to defaults', () => {
    const broken = {
      0: () => {
        throw new Error('bad data');
      },
    };
    expect(runMigrations({ a: 0 }, 0, 1, broken)).toBeUndefined();
  });
});
