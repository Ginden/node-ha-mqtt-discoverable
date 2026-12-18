import { expect, suite, test, vi } from 'vitest';
import { Switch, SwitchInfo } from './sensors';
import { mqttTestContext } from './testing/mqtt-client';

function lamp() {
  const { manager } = mqttTestContext();
  return new Switch(SwitchInfo.create({ name: 'Lamp' }), manager);
}

suite('removeAllListeners', () => {
  test('without an event name removes the listeners of every event', () => {
    const entity = lamp();
    const command = vi.fn();
    const connected = vi.fn();
    entity.on('command.string', command).on('connected', connected);

    entity.removeAllListeners();
    entity.emit('command.string', 'ON', entity, 'topic', {} as never);
    entity.emit('connected', entity);

    expect(command).not.toHaveBeenCalled();
    expect(connected).not.toHaveBeenCalled();
  });

  test('with an event name removes only the listeners of that event', () => {
    const entity = lamp();
    const command = vi.fn();
    const connected = vi.fn();
    entity.on('command.string', command).on('connected', connected);

    entity.removeAllListeners('command.string');
    entity.emit('command.string', 'ON', entity, 'topic', {} as never);
    entity.emit('connected', entity);

    expect(command).not.toHaveBeenCalled();
    expect(connected).toHaveBeenCalledTimes(1);
  });

  test('returns the discoverable so a replacement listener can be chained and runs once', () => {
    const entity = lamp();
    const old = vi.fn();
    const replacement = vi.fn();
    entity.on('command.string', old);

    const returned = entity.removeAllListeners().on('command.string', replacement);
    entity.emit('command.string', 'ON', entity, 'topic', {} as never);

    expect(returned).toBe(entity);
    expect(old).not.toHaveBeenCalled();
    expect(replacement).toHaveBeenCalledTimes(1);
  });
});
