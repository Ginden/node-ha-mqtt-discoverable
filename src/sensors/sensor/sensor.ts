import { Discoverable } from '../../discoverable';
import { MqttClient } from 'mqtt';
import { HaDiscoverableManager } from '../../settings';
import { SensorInfo } from './sensor-info';

/**
 * Implements an MQTT sensor for Home Assistant discovery
 */
export class Sensor extends Discoverable<SensorInfo> {
  /** Readings of a sensor with a positive `expireAfter` are not retained by default. */
  constructor(
    settings: HaDiscoverableManager,
    entity: SensorInfo,
    onConnect?: (client: MqttClient) => void,
  ) {
    super(settings, entity, onConnect);
    this.retainState = !((entity.expireAfter ?? 0) > 0);
  }

  /**
   * Update MQTT sensor state
   * @param state State value to set (string or numeric)
   */
  updateState(state: string | number) {
    return this.publishReading(state);
  }
}
