import { assert } from 'tsafe';
import { TopicEntity } from '../topic-entity';
import { CameraInfo } from './camera-info';

/**
 * Implements an MQTT camera for Home Assistant discovery.
 * Frames are published as raw image bytes to the advertised `topic`.
 */
export class Camera extends TopicEntity<CameraInfo> {
  protected get topicDefaults(): Record<string, string> {
    return { topic: '' };
  }

  /**
   * Publish a camera frame (for example JPEG or PNG bytes) to the advertised `topic`.
   */
  publishFrame(frame: Buffer) {
    const topic = this.generateConfig().topic;
    assert(typeof topic === 'string', `topic is not configured for ${this.entity.name}`);
    return this._state_helper(frame, topic, null, this.entity.retain !== false);
  }

  /**
   * Update the camera availability status.
   */
  setAvailability(available: boolean) {
    assert(this.entity.availabilityTopic, 'Availability topic is not set');
    return this.mqtt.publishAsync(
      this.entity.availabilityTopic,
      available ? this.entity.payloadAvailable : this.entity.payloadNotAvailable,
    );
  }
}
