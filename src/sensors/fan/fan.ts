import { assert } from 'tsafe';
import { Subscriber } from '../../subscriber';
import { FanDirection, FanInfo } from './fan-info';

/** Implements an MQTT fan for Home Assistant discovery. */
export class Fan extends Subscriber<FanInfo, string, Fan> {
  parseJson = false;

  /** Fans have always derived their command topic from the effective state topic. */
  public get commandTopic(): string {
    return `${this.stateTopic}/command`;
  }

  /** Set the fan to its running state. */
  switchOn() {
    return this.updateState(this.entity.payloadOn);
  }

  /** Set the fan to its stopped state. */
  switchOff() {
    return this.updateState(this.entity.payloadOff);
  }

  /** Publish the current direction. */
  setDirection(direction: FanDirection) {
    return this.updateAuxiliaryState(direction, this.entity.directionStateTopic, 'direction');
  }

  /** Publish whether oscillation is enabled. */
  setOscillation(enabled: boolean) {
    return this.updateAuxiliaryState(
      enabled ? this.entity.payloadOscillationOn : this.entity.payloadOscillationOff,
      this.entity.oscillationStateTopic,
      'oscillation',
    );
  }

  /** Publish the device speed within its configured speed range. */
  setPercentage(percentage: number) {
    if (
      !Number.isFinite(percentage) ||
      percentage < this.entity.speedRangeMin - 1 ||
      percentage > this.entity.speedRangeMax
    ) {
      const range = `[${this.entity.speedRangeMin - 1}, ${this.entity.speedRangeMax}]`;
      throw new RangeError(`Fan percentage is not within configured speed range ${range}`);
    }
    return this.updateAuxiliaryState(percentage, this.entity.percentageStateTopic, 'percentage');
  }

  /** Publish the active preset mode. */
  setPresetMode(presetMode: string) {
    if (!this.entity.presetModes?.includes(presetMode)) {
      throw new RangeError(
        `Preset mode ${presetMode} is not configured for fan ${this.entity.name}`,
      );
    }
    return this.updateAuxiliaryState(presetMode, this.entity.presetModeStateTopic, 'preset mode');
  }

  /** Publish the on/off state to the fan state topic. */
  updateState(state: string) {
    return this._state_helper(state, this.stateTopic, undefined, this.entity.retain);
  }

  protected commandTopics() {
    return [
      ...super.commandTopics(),
      this.entity.directionCommandTopic,
      this.entity.oscillationCommandTopic,
      this.entity.percentageCommandTopic,
      this.entity.presetModeCommandTopic,
    ].filter((topic): topic is string => topic !== undefined);
  }

  private updateAuxiliaryState(state: string | number, topic: string | undefined, feature: string) {
    assert(topic, `The ${feature} state topic is not configured for fan ${this.entity.name}`);
    return this._state_helper(state, topic, undefined, this.entity.retain);
  }
}
