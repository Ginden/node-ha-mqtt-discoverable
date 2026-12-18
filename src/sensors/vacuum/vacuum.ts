import { TopicSubscriber } from '../topic-entity';
import { VacuumFeature, VacuumInfo } from './vacuum-info';

export interface VacuumState {
  [attribute: string]: unknown;
  state: 'cleaning' | 'docked' | 'paused' | 'idle' | 'returning' | 'error';
  battery_level?: number;
  fan_speed?: string;
  error?: string;
  /** Segment IDs mapped to their names. Requires `cleanSegmentsCommandTopic`. */
  segments?: Record<string, string>;
}

const DEFAULT_FEATURES: VacuumFeature[] = ['start', 'stop', 'return_home', 'clean_spot'];
const COMMAND_TOPIC_FEATURES: VacuumFeature[] = [
  'start',
  'pause',
  'stop',
  'return_home',
  'locate',
  'clean_spot',
];

/** Home Assistant MQTT vacuum entity. */
export class Vacuum extends TopicSubscriber<VacuumInfo, string, Vacuum> {
  /** The capabilities advertised to Home Assistant. */
  get supportedFeatures(): VacuumFeature[] {
    const { supportedFeatures, setFanSpeedTopic, sendCommandTopic } = this.entity;
    if (supportedFeatures) return supportedFeatures;
    return [
      ...DEFAULT_FEATURES,
      ...(setFanSpeedTopic === undefined ? [] : (['fan_speed'] as const)),
      ...(sendCommandTopic === undefined ? [] : (['send_command'] as const)),
    ];
  }

  protected get commandTopicKeys() {
    const features = this.supportedFeatures;
    return [
      ...(COMMAND_TOPIC_FEATURES.some((feature) => features.includes(feature))
        ? ['command_topic']
        : []),
      ...(features.includes('send_command') ? ['send_command_topic'] : []),
      ...(features.includes('fan_speed') ? ['set_fan_speed_topic'] : []),
      'clean_segments_command_topic',
    ];
  }

  generateConfig(): Record<string, unknown> {
    return { ...super.generateConfig(), supported_features: this.supportedFeatures };
  }

  updateState(value: VacuumState) {
    return this.publishState('state_topic', JSON.stringify(value));
  }
}
