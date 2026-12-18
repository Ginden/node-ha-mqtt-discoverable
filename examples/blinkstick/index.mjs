import { findFirst } from '@ginden/blinkstick-v2';
import { connect } from 'mqtt';
import { exposeBlinkstick } from './lights.mjs';

const blinkstick = findFirst();

if (!blinkstick) {
  throw new Error('No BlinkStick found');
}

const client = connect({
  username: process.env.MQTT_USERNAME,
  password: process.env.MQTT_PASSWORD,
  host: process.env.MQTT_HOST,
  port: Number(process.env.MQTT_PORT ?? 8883),
  protocol: 'mqtts',
  protocolVersion: 5,
});

exposeBlinkstick(blinkstick, client);
