import { TopicSubscriber } from '../topic-entity';
import { LawnMowerControl, LawnMowerInfo } from './lawn-mower-info';

export type LawnMowerActivity = 'mowing' | 'docked' | 'paused' | 'returning' | 'error' | 'idle';

const GENERATED_CONTROL_TOPICS = {
  start_mowing: ['start_mowing_command_topic', 'start/command'],
  pause: ['pause_command_topic', 'pause/command'],
  dock: ['dock_command_topic', 'dock/command'],
  stop: ['stop_command_topic', 'stop/command'],
} as const satisfies Record<LawnMowerControl, readonly [string, string]>;

/**
 * Home Assistant MQTT lawn mower entity.
 * Command topics are advertised and subscribed only for controls selected with `controls`
 * or configured with an explicit `*CommandTopic`.
 */
export class LawnMower extends TopicSubscriber<LawnMowerInfo, string, LawnMower> {
  protected get topicDefaults() {
    return {
      activity_state_topic: '',
      ...Object.fromEntries(
        (this.entity.controls ?? []).map((control) => GENERATED_CONTROL_TOPICS[control]),
      ),
    };
  }
  protected get commandTopicKeys() {
    return Object.values(GENERATED_CONTROL_TOPICS).map(([key]) => key);
  }
  setActivity(value: LawnMowerActivity) {
    return this.publishState('activity_state_topic', value);
  }
}
