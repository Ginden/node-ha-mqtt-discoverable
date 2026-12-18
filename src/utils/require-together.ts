/**
 * Mirrors a Home Assistant `vol.Inclusive` group: both settings must be supplied or both omitted.
 * An explicitly empty list counts as supplied, as it does in Home Assistant.
 */
export function requireTogether<T extends object>(obj: T, first: keyof T, second: keyof T) {
  if ((obj[first] === undefined) !== (obj[second] === undefined)) {
    throw new TypeError(
      `${String(first)} and ${String(second)} must be configured together for ${obj.constructor.name}`,
    );
  }
}
