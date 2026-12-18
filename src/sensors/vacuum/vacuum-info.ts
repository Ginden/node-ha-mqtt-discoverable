import { z } from 'zod';
import { EntityInfo } from '../../entity-info';
import { PropertyMap } from '../../types/property-map';
import { Validate } from '../../validate';

/** Vacuum capabilities Home Assistant can offer. */
export const VACUUM_FEATURES = [
  'start',
  'pause',
  'stop',
  'return_home',
  'fan_speed',
  'status',
  'send_command',
  'locate',
  'clean_spot',
] as const;
export type VacuumFeature = (typeof VACUUM_FEATURES)[number];

/** MQTT discovery options. @see https://www.home-assistant.io/integrations/vacuum.mqtt/ */
export class VacuumInfo extends EntityInfo {
  static wholeValidation(obj: VacuumInfo) {
    super.wholeValidation(obj);
    if (obj.cleanSegmentsCommandTopic !== undefined && obj.uniqueId === undefined)
      throw new Error('cleanSegmentsCommandTopic requires uniqueId');
    if (obj.supportedFeatures?.includes('fan_speed') && obj.setFanSpeedTopic === undefined)
      throw new Error('The fan_speed feature requires setFanSpeedTopic');
    if (obj.supportedFeatures?.includes('send_command') && obj.sendCommandTopic === undefined)
      throw new Error('The send_command feature requires sendCommandTopic');
  }

  @Validate(z.literal('vacuum'))
  readonly component = 'vacuum';

  @Validate(z.string().optional())
  cleanSegmentsCommandTemplate?: string;

  /** Segment cleaning command topic. Requires `uniqueId`. */
  @Validate(z.string().optional())
  cleanSegmentsCommandTopic?: string;

  @Validate(z.string().optional())
  commandTopic?: string;

  @Validate(z.array(z.string()).optional())
  fanSpeedList?: string[];

  @Validate(z.string().optional())
  payloadCleanSpot?: string;

  @Validate(z.string().optional())
  payloadLocate?: string;

  @Validate(z.string().optional())
  payloadPause?: string;

  @Validate(z.string().optional())
  payloadReturnToBase?: string;

  @Validate(z.string().optional())
  payloadStart?: string;

  @Validate(z.string().optional())
  payloadStop?: string;

  @Validate(z.boolean().optional())
  retain?: boolean;

  @Validate(z.string().optional())
  sendCommandTopic?: string;

  @Validate(z.string().optional())
  setFanSpeedTopic?: string;

  @Validate(z.string().optional())
  stateTopic?: string;

  /**
   * Capabilities Home Assistant offers. When omitted, Home Assistant's defaults (`start`, `stop`,
   * `return_home`, `clean_spot`) are advertised, plus `fan_speed` when `setFanSpeedTopic` is set
   * and `send_command` when `sendCommandTopic` is set.
   */
  @Validate(z.array(z.enum(VACUUM_FEATURES)).optional())
  supportedFeatures?: VacuumFeature[];

  @Validate(z.literal('state'))
  readonly schema = 'state';

  @Validate(z.string().optional())
  jsonAttributesTemplate?: string;

  @Validate(z.string().optional())
  jsonAttributesTopic?: string;

  protected propertyMap() {
    return {
      ...super.propertyMap(),
      cleanSegmentsCommandTemplate: 'clean_segments_command_template',
      cleanSegmentsCommandTopic: 'clean_segments_command_topic',
      commandTopic: 'command_topic',
      fanSpeedList: 'fan_speed_list',
      payloadCleanSpot: 'payload_clean_spot',
      payloadLocate: 'payload_locate',
      payloadPause: 'payload_pause',
      payloadReturnToBase: 'payload_return_to_base',
      payloadStart: 'payload_start',
      payloadStop: 'payload_stop',
      retain: 'retain',
      sendCommandTopic: 'send_command_topic',
      setFanSpeedTopic: 'set_fan_speed_topic',
      stateTopic: 'state_topic',
      supportedFeatures: 'supported_features',
      schema: 'schema',
      jsonAttributesTemplate: 'json_attributes_template',
      jsonAttributesTopic: 'json_attributes_topic',
    } as const satisfies PropertyMap<VacuumInfo>;
  }
}
