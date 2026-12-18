import { TopicSubscriber } from '../topic-entity';
import { SirenInfo } from './siren-info';

/** Home Assistant's JSON command for an untemplated siren. */
export interface SirenCommand {
  /** `payloadOn` (default `ON`) or `payloadOff` (default `OFF`). */
  state: string;
  tone?: string | number;
  duration?: number;
  volume_level?: number;
}

/**
 * Home Assistant MQTT siren entity.
 * `withCommand` delivers a `SirenCommand` when no command template is configured,
 * and the plain text payload when `commandTemplate` or `commandOffTemplate` is set.
 */
export class Siren extends TopicSubscriber<SirenInfo, SirenCommand | string, Siren> {
  updateState(on: boolean) {
    return this.publishState(
      'state_topic',
      on
        ? (this.entity.stateOn ?? this.entity.payloadOn ?? 'ON')
        : (this.entity.stateOff ?? this.entity.payloadOff ?? 'OFF'),
    );
  }
  switchOn() {
    return this.updateState(true);
  }
  switchOff() {
    return this.updateState(false);
  }

  protected decodeCommand(payload: string): { value: SirenCommand | string } {
    if (this.entity.commandTemplate !== undefined || this.entity.commandOffTemplate !== undefined) {
      return { value: payload };
    }
    try {
      const command: unknown = JSON.parse(payload);
      if (
        typeof command === 'object' &&
        command !== null &&
        typeof (command as Partial<SirenCommand>).state === 'string'
      ) {
        return { value: command as SirenCommand };
      }
    } catch {
      // Not Home Assistant's JSON command; deliver the text as is.
    }
    return { value: payload };
  }
}
