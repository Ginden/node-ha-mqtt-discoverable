import type { JsonValue } from 'type-fest';
import { assert } from 'tsafe';
import { TopicSubscriber } from '../topic-entity';
import { CoverInfo, CoverStateEnum } from './cover-info';

/**
 * Implements an MQTT cover for Home Assistant discovery
 */
export class Cover extends TopicSubscriber<CoverInfo, JsonValue, Cover> {
  parseJson = true;

  protected get commandTopicKeys() {
    return ['command_topic', 'set_position_topic', 'tilt_command_topic'];
  }

  /** Publish the device's current lift position, including reversed scales. */
  setPosition(position: number) {
    const { positionClosed, positionOpen } = this.entity;
    if (
      !Number.isFinite(position) ||
      position < Math.min(positionClosed, positionOpen) ||
      position > Math.max(positionClosed, positionOpen)
    )
      throw new RangeError('Cover position is outside the configured range');
    return this.publishState('position_topic', position);
  }

  /** Publish the device's current slat position in its native units. */
  setTiltPosition(position: number) {
    const { tiltMin = 0, tiltMax = 100 } = this.entity;
    if (!Number.isFinite(position) || position < tiltMin || position > tiltMax)
      throw new RangeError('Cover tilt is outside the configured range');
    return this.publishState('tilt_status_topic', position);
  }

  async setStatus(key: keyof CoverStateEnum) {
    assert(this.entity.stateEnum[key], `State ${key} is not defined`);
    return this.publishState('state_topic', this.entity.stateEnum[key]);
  }

  /** Set the cover state to open */
  open() {
    return this.setStatus('open');
  }

  /** Set cover state to closed */
  closed() {
    return this.setStatus('closed');
  }

  /** Set cover state to closing */
  closing() {
    return this.setStatus('closing');
  }

  /** Set cover state to opening */
  opening() {
    return this.setStatus('opening');
  }

  /** Set cover state to stopped */
  stopped() {
    return this.setStatus('stopped');
  }
}
