import type { JsonValue } from 'type-fest';
import { Subscriber } from '../../subscriber';
import { TextInfo } from './text-info';

/**
 * Implements an MQTT text for Home Assistant discovery
 */
export class Text extends Subscriber<TextInfo, JsonValue, Text> {
  /** Update the text displayed by this sensor */
  setText(text: string) {
    return this._state_helper(text);
  }
}
