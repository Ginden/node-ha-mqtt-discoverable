import { Validate } from '../../validate';
import { z } from 'zod';
import { EntityInfo } from '../../entity-info';
import { PropertyMap } from '../../types/property-map';

/**
 * Switch specific information
 */
export class SwitchInfo extends EntityInfo {
  @Validate(z.literal('switch'))
  readonly component = 'switch';

  /** Renders the command payload in Home Assistant using the configured on or off value. */
  @Validate(z.string().optional())
  commandTemplate?: string;

  /**
   * Flag that defines if switch works in optimistic mode.
   * Default: true if no state_topic defined, else false.
   */
  @Validate(z.boolean().optional())
  optimistic?: boolean;

  /**
   * The payload that represents off state. If specified, will be used for
   * both comparing to the value in the state_topic (see value_template and
   * state_off for details) and sending as off command to the command_topic
   */
  @Validate(z.string().optional())
  payloadOff: string = JSON.stringify('OFF');

  /**
   * The payload that represents on state. If specified, will be used for both
   * comparing to the value in the state_topic (see value_template and state_on
   * for details) and sending as on command to the command_topic.
   */
  @Validate(z.string().optional())
  payloadOn: string = JSON.stringify('ON');

  /** If the published message should have the retain flag on or not */
  @Validate(z.boolean().optional())
  retain?: boolean;

  /** The MQTT topic subscribed to receive state updates. */
  @Validate(z.string().optional())
  stateTopic?: string;

  /** Extracts the switch state from messages on the state topic in Home Assistant. */
  @Validate(z.string().optional())
  valueTemplate?: string;

  /**
   * Mapping of class properties to MQTT payload keys.
   */
  protected propertyMap() {
    return {
      ...super.propertyMap(),
      component: 'component',
      commandTemplate: 'command_template',
      optimistic: 'optimistic',
      payloadOff: 'payload_off',
      payloadOn: 'payload_on',
      retain: 'retain',
      stateTopic: 'state_topic',
      valueTemplate: 'value_template',
    } as const satisfies PropertyMap<SwitchInfo>;
  }
}
