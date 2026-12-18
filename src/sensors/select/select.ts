import type { JsonValue } from 'type-fest';
import { z } from 'zod';
import { Subscriber } from '../../subscriber';
import { SelectInfo, SelectOption } from './select-info';

/**
 * Implements an MQTT select for Home Assistant discovery
 */
export class Select extends Subscriber<SelectInfo, JsonValue, Select> {
  /**
   * Replace the options advertised in discovery and republish the discovery config.
   * Later reconnects and rediscovery advertise the same list.
   */
  async setOptions(options: readonly SelectOption[]) {
    this.entity.options = z.array(SelectOption).parse(options);
    await this.writeConfig();
  }

  /**
   * Report the currently selected option on the state topic.
   * @throws RangeError if the option is not one of the advertised options
   */
  setSelectedOption(option: SelectOption) {
    if (!this.entity.options.some((candidate) => String(candidate) === String(option))) {
      throw new RangeError(`${String(option)} is not an option of ${this.entity.name}`);
    }
    return this._state_helper(String(option));
  }
}
