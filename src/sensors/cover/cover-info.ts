import { z } from 'zod';
import { EntityInfo } from '../../entity-info';
import { Validate } from '../../validate';
import { PropertyMap } from '../../types/property-map';

export type CoverStateEnum = {
  open: string;
  opening: string;
  closed: string;
  closing: string;
  stopped: string;
};

/**
 * Cover specific information
 */
export class CoverInfo extends EntityInfo {
  static wholeValidation(obj: CoverInfo) {
    super.wholeValidation(obj);
    if ((obj.positionTemplate !== undefined || obj.setPositionTopic) && !obj.positionTopic)
      throw new Error('positionTemplate and setPositionTopic require positionTopic');
    if (obj.setPositionTemplate !== undefined && !obj.setPositionTopic)
      throw new Error('setPositionTemplate requires setPositionTopic');
    if (obj.tiltCommandTemplate !== undefined && !obj.tiltCommandTopic)
      throw new Error('tiltCommandTemplate requires tiltCommandTopic');
    if (obj.tiltStatusTemplate !== undefined && !obj.tiltStatusTopic)
      throw new Error('tiltStatusTemplate requires tiltStatusTopic');
    if ((obj.tiltMin ?? 0) >= (obj.tiltMax ?? 100))
      throw new RangeError('tiltMin must be less than tiltMax');

    const { tiltStartAngle: start, tiltEndAngle: end, closedTiltPositions: closed } = obj;
    if ((start === undefined) !== (end === undefined) || (start !== undefined && start === end))
      throw new RangeError('Tilt angles must be supplied together and differ');
    if (closed && new Set(closed).size !== closed.length)
      throw new RangeError('Closed tilt positions must be unique');
    // Home Assistant derives open from horizontal and closed from the steepest end(s).
    const hasAngles = start !== undefined && end !== undefined;
    const open =
      obj.openTiltPosition ??
      (hasAngles ? Math.min(100, Math.max(0, Math.round((-start * 100) / (end - start)))) : 100);
    const overlaps = closed
      ? closed.some((position) => position === open)
      : hasAngles &&
        ((open === 0 && Math.abs(start) >= Math.abs(end)) ||
          (open === 100 && Math.abs(end) >= Math.abs(start)));
    if (overlaps) throw new RangeError('Open tilt position cannot also be closed');
  }

  @Validate(z.literal('cover'))
  readonly component = 'cover';

  /**
   * Flag that defines if the cover works in optimistic mode.
   * Default: true if no state_topic defined, else false.
   */
  @Validate(z.boolean().optional())
  optimistic?: boolean;

  /** Command payload to close the cover */
  @Validate(z.string().optional())
  readonly payloadClose = 'CLOSE';

  /** Command payload to open the cover */
  @Validate(z.string().optional())
  payloadOpen = 'OPEN';

  /** Command payload to stop the cover */
  @Validate(z.string().optional())
  payloadStop = 'STOP';

  /** Number which represents the fully closed position */
  @Validate(z.number().int().optional())
  positionClosed = 0;

  /** Number which represents the fully open position */
  @Validate(z.number().int().optional())
  positionOpen = 100;

  /** Payload that represents open state */
  @Validate(z.string().optional())
  stateOpen = 'open';

  /** Payload that represents opening state */
  @Validate(z.string().optional())
  stateOpening = 'opening';

  /** Payload that represents a closed state */
  @Validate(z.string().optional())
  stateClosed = 'closed';

  /** Payload that represents closing state */
  @Validate(z.string().optional())
  stateClosing: string = 'closing';

  /** Payload that represents stopped state */
  @Validate(z.string().optional())
  stateStopped: string = 'stopped';

  /** The MQTT topic subscribed to receive state updates. */
  @Validate(z.string().optional())
  stateTopic?: string;

  /**
   * If Home Assistant publishes commands with the retain flag. Feedback retention is
   * controlled by the entity's `retainState`.
   */
  @Validate(z.boolean().optional())
  retain?: boolean;

  @Validate(z.string().optional())
  valueTemplate?: string;

  @Validate(z.string().min(1).optional())
  positionTopic?: string;

  @Validate(z.string().optional())
  positionTemplate?: string;

  @Validate(z.string().min(1).optional())
  setPositionTopic?: string;

  @Validate(z.string().optional())
  setPositionTemplate?: string;

  @Validate(z.string().min(1).optional())
  tiltCommandTopic?: string;

  @Validate(z.string().optional())
  tiltCommandTemplate?: string;

  @Validate(z.string().min(1).optional())
  tiltStatusTopic?: string;

  @Validate(z.string().optional())
  tiltStatusTemplate?: string;

  @Validate(z.string().optional())
  payloadStopTilt?: string;

  @Validate(z.number().int().optional())
  tiltMin?: number;

  @Validate(z.number().int().optional())
  tiltMax?: number;

  @Validate(z.boolean().optional())
  tiltOptimistic?: boolean;

  @Validate(z.number().int().min(-90).max(90).optional())
  tiltStartAngle?: number;

  @Validate(z.number().int().min(-90).max(90).optional())
  tiltEndAngle?: number;

  @Validate(z.number().int().min(0).max(100).optional())
  openTiltPosition?: number;

  @Validate(
    z
      .array(z.union([z.literal(0), z.literal(100)]))
      .min(1)
      .optional(),
  )
  closedTiltPositions?: (0 | 100)[];

  get stateEnum(): CoverStateEnum {
    return {
      open: this.stateOpen,
      opening: this.stateOpening,
      closed: this.stateClosed,
      closing: this.stateClosing,
      stopped: this.stateStopped,
    };
  }

  /**
   * Mapping of class properties to MQTT payload keys.
   */
  protected propertyMap() {
    return {
      ...super.propertyMap(),
      component: 'component',
      optimistic: 'optimistic',
      payloadClose: 'payload_close',
      payloadOpen: 'payload_open',
      payloadStop: 'payload_stop',
      positionClosed: 'position_closed',
      positionOpen: 'position_open',
      stateOpen: 'state_open',
      stateOpening: 'state_opening',
      stateClosed: 'state_closed',
      stateClosing: 'state_closing',
      stateStopped: 'state_stopped',
      stateTopic: 'state_topic',
      valueTemplate: 'value_template',
      positionTopic: 'position_topic',
      positionTemplate: 'position_template',
      setPositionTopic: 'set_position_topic',
      setPositionTemplate: 'set_position_template',
      tiltCommandTopic: 'tilt_command_topic',
      tiltCommandTemplate: 'tilt_command_template',
      tiltStatusTopic: 'tilt_status_topic',
      tiltStatusTemplate: 'tilt_status_template',
      payloadStopTilt: 'payload_stop_tilt',
      tiltMin: 'tilt_min',
      tiltMax: 'tilt_max',
      tiltOptimistic: 'tilt_optimistic',
      tiltStartAngle: 'tilt_start_angle',
      tiltEndAngle: 'tilt_end_angle',
      openTiltPosition: 'open_tilt_position',
      closedTiltPositions: 'closed_tilt_positions',
      retain: 'retain',
    } as const satisfies PropertyMap<CoverInfo, 'stateEnum'>;
  }
}
