import { expect, suite, test, vi } from 'vitest';
import { z, ZodError } from 'zod';
import { registeredValidatorCount, runValidation, Validate } from './validate';

abstract class Base {
  @Validate(z.string())
  name: string;

  @Validate(z.number().optional())
  priority?: number;
}

class Child extends Base {
  @Validate(z.boolean().optional())
  flag?: boolean;
}

class SiblingA extends Base {
  @Validate(z.string())
  shared: string;
}

class SiblingB extends Base {
  @Validate(z.number())
  shared: number;
}

function make<T extends object>(ctor: new () => T, props: Partial<T>): T {
  return Object.assign(new ctor(), props);
}

suite('Validate metadata', () => {
  test('keeps one registration per decorated field however many instances are created', () => {
    make(Child, { name: 'first' });
    const afterOne = registeredValidatorCount(Child);

    for (let i = 0; i < 500; i++) {
      runValidation(make(Child, { name: `child-${i}` }));
    }

    expect(afterOne).toBe(3);
    expect(registeredValidatorCount(Child)).toBe(afterOne);
  });

  test('resolves a lazy schema factory only once, on first validation', () => {
    const factory = vi.fn(() => z.string());
    class Lazy {
      @Validate(factory)
      value: string;
    }

    const first = make(Lazy, { value: 'a' });
    expect(factory).not.toHaveBeenCalled();

    runValidation(first);
    runValidation(make(Lazy, { value: 'b' }));
    expect(() => runValidation(make(Lazy, { value: 1 as unknown as string }))).toThrow(ZodError);
    expect(factory).toHaveBeenCalledTimes(1);
  });
});

suite('Validate behavior after many instances', () => {
  // Warm up the per-class cache before each behavior check.
  for (let i = 0; i < 50; i++) {
    runValidation(make(Child, { name: `warm-${i}`, priority: i, flag: true }));
  }

  test('accepts a valid instance', () => {
    expect(() =>
      runValidation(make(Child, { name: 'ok', priority: 1, flag: false })),
    ).not.toThrow();
  });

  test('rejects a missing required base field', () => {
    expect(() => runValidation(make(Child, {}))).toThrow(ZodError);
  });

  test('rejects an invalid optional base field', () => {
    expect(() =>
      runValidation(make(Child, { name: 'x', priority: 'high' as unknown as number })),
    ).toThrow(ZodError);
  });

  test('rejects an invalid subclass field', () => {
    expect(() =>
      runValidation(make(Child, { name: 'x', flag: 'yes' as unknown as boolean })),
    ).toThrow(ZodError);
  });

  test('validates sibling classes against their own field schemas', () => {
    runValidation(make(SiblingA, { name: 'a', shared: 'text' }));
    runValidation(make(SiblingB, { name: 'b', shared: 1 }));

    expect(() =>
      runValidation(make(SiblingA, { name: 'a', shared: 1 as unknown as string })),
    ).toThrow(ZodError);
    expect(() =>
      runValidation(make(SiblingB, { name: 'b', shared: 'text' as unknown as number })),
    ).toThrow(ZodError);
  });
});
