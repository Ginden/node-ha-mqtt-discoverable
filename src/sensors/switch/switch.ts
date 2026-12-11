import { Subscriber } from '../../subscriber';
import { BinarySensor } from '../binary-sensor/binary-sensor';
import { HaDiscoverableManager } from '../../settings';
import { SwitchInfo } from './switch-info';

/**
 * Implements an MQTT switch for Home Assistant discovery
 */
export class Switch
  extends Subscriber<SwitchInfo, 'ON' | 'OFF', Switch>
  implements Pick<BinarySensor, Exclude<keyof BinarySensor, 'entity' | keyof Subscriber<never>>>
{
  // Initialized by initTopics during the base constructor.
  declare private defaultCommandTopic: string;

  constructor(entity: SwitchInfo, settings: HaDiscoverableManager) {
    super(entity, settings);
  }

  public get commandTopic(): string {
    return this.defaultCommandTopic;
  }

  switchOff() {
    return BinarySensor.prototype.switchOff.call(this);
  }

  switchOn() {
    return BinarySensor.prototype.switchOn.call(this);
  }

  updateState(state: boolean) {
    return BinarySensor.prototype.updateState.call(this, state);
  }

  protected initTopics() {
    super.initTopics();
    this.defaultCommandTopic = super.commandTopic;
    this.stateTopic = this.entity.stateTopic ?? this.stateTopic;
  }
}
