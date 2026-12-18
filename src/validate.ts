import { z, ZodSchema } from 'zod';
import _ from 'lodash';
import { Class } from 'type-fest';

const once = _.once;

type Factory = () => ZodSchema;

type ClassValidators = {
  /** Decorator applications already registered for the class; bounds the work per instance. */
  readonly registered: Set<Factory>;
  readonly fields: Map<PropertyKey, Factory>;
  schema?: ZodSchema;
};

const validatorsByClass = new WeakMap<WeakKey, ClassValidators>();

export function Validate(schema: ZodSchema | (() => ZodSchema)) {
  const factory: Factory = typeof schema === 'function' ? once(schema) : () => schema;
  return function actualDecorator(_: unknown, context: ClassFieldDecoratorContext) {
    const { name, addInitializer } = context;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    addInitializer(function init(this: any) {
      const ctor = this.constructor;
      let validators = validatorsByClass.get(ctor);
      if (!validators) {
        validators = { registered: new Set(), fields: new Map() };
        validatorsByClass.set(ctor, validators);
      }
      if (validators.registered.has(factory)) {
        return;
      }
      validators.registered.add(factory);
      // Initializers run base class first, so a subclass redeclaring a field overrides it.
      validators.fields.set(name, factory);
      validators.schema = undefined;
    });
  };
}

/**
 * Number of validator registrations kept for a class.
 * @internal Exposed for tests that check the metadata stays bounded.
 */
export function registeredValidatorCount(ctor: WeakKey): number {
  return validatorsByClass.get(ctor)?.registered.size ?? 0;
}

export function runValidation(obj: unknown): void {
  for (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let ctor: Class<unknown> = (obj as any).constructor;
    ctor && ctor !== Function;
    ctor = Object.getPrototypeOf(ctor)
  ) {
    const validators = validatorsByClass.get(ctor);
    if (!validators) {
      continue;
    }

    validators.schema ??= z.object(
      Object.fromEntries([...validators.fields].map(([key, f]) => [key, f()])),
    );

    validators.schema.parse(obj);
  }
}
