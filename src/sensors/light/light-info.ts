import { Validate } from '../../validate';
import { z } from 'zod';
import { EntityInfo } from '../../entity-info';
import { ColorMode } from '../../types/color-mode';
import { PropertyMap } from '../../types/property-map';

/**
 * Light specific information
 */
export class LightInfo extends EntityInfo {
  @Validate(z.literal('light'))
  readonly component = 'light';

  /**
   * Sets the schema of the state topic, ie the 'schema' field in the configuration
   */
  @Validate(z.any(/* TODO: Field(default="json", alias="schema") */))
  stateSchema: string = 'json';

  /** Renders Home Assistant's on command when using the template schema. */
  @Validate(z.string().optional())
  commandOnTemplate?: string;

  /** Renders Home Assistant's off command when using the template schema. */
  @Validate(z.string().optional())
  commandOffTemplate?: string;

  /** Extracts the on/off state in Home Assistant when using the template schema. */
  @Validate(z.string().optional())
  stateTemplate?: string;

  /**
   * Flag that defines if light works in optimistic mode.
   * Default: true if no state_topic defined, else false.
   */
  @Validate(z.boolean().optional())
  optimistic?: boolean;

  /**
   * The payload that represents off state. If specified, will be used for
   * both comparing to the value in the state_topic (see value_template and
   * state_off for details) and sending as off command to the command_topic
   */
  @Validate(z.string())
  payloadOff = 'OFF';

  /**
   * The payload that represents on state. If specified, will be used for both
   * comparing to the value in the state_topic (see value_template and state_on
   * for details) and sending as on command to the command_topic.
   */
  @Validate(z.string())
  payloadOn = 'ON';

  /**
   * Flag that defines if the light supports setting the brightness
   * BUG: This seems to be ignored by Home Assistant
   */
  @Validate(z.boolean().optional())
  brightness?: boolean;

  /**
   * Flag that defines if the light supports color mode
   * @deprecated Home Assistant's JSON schema no longer reads this flag; color support is
   * derived from `supportedColorModes` alone.
   */
  @Validate(z.boolean().optional())
  colorMode?: boolean;

  /**
   * List of supported color modes. See
   * https://www.home-assistant.io/integrations/light.mqtt/#supported_color_modes for current list of
   * supported modes. Required if color_mode is set
   */
  @Validate(z.array(z.nativeEnum(ColorMode)).optional())
  supportedColorModes?: ColorMode[];

  /**
   * Flag that defines if the light supports effects
   */
  @Validate(z.boolean().optional())
  effect?: boolean;

  /**
   * List of supported effects. Required if effect is set
   */
  @Validate(z.array(z.string()).optional())
  effectList?: string[];

  /**
   * If Home Assistant publishes commands with the retain flag. Feedback retention is
   * controlled by the entity's `retainState`.
   */
  @Validate(z.boolean().optional())
  retain?: boolean;

  /**
   * The MQTT topic subscribed to receive state updates.
   */
  @Validate(z.string().optional())
  stateTopic?: string;

  /**
   * Mapping of class properties to MQTT payload keys.
   */
  protected propertyMap() {
    const templateProperties = {
      commandOnTemplate: 'command_on_template',
      commandOffTemplate: 'command_off_template',
      stateTemplate: 'state_template',
    } as const;
    const commonProperties = {
      ...super.propertyMap(),
      component: 'component',
      stateSchema: 'schema',
      optimistic: 'optimistic',
      effectList: 'effect_list',
      retain: 'retain',
      stateTopic: 'state_topic',
    } as const;
    const standardProperties = {
      payloadOff: 'payload_off',
      payloadOn: 'payload_on',
      brightness: 'brightness',
      colorMode: 'color_mode',
      supportedColorModes: 'supported_color_modes',
      effect: 'effect',
    } as const satisfies PropertyMap<
      LightInfo,
      keyof typeof commonProperties | keyof typeof templateProperties
    >;

    return this.stateSchema === 'template'
      ? { ...commonProperties, ...templateProperties }
      : { ...commonProperties, ...standardProperties };
  }
}
