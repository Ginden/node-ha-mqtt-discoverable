"""Run Home Assistant Core with just the integrations needed for MQTT discovery."""

import asyncio
import logging
import socket
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from homeassistant import bootstrap, loader
from homeassistant.core import HomeAssistant
from homeassistant.runner import create_event_loop


async def check(hass, port):
    # Skip unrelated default integrations such as the frontend and analytics.
    bootstrap.DEFAULT_INTEGRATIONS = set()
    loader.async_setup(hass)
    hass.config.skip_pip = True
    # MQTT depends on HTTP even though the test only uses in-process services.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        http_port = sock.getsockname()[1]
    config = {"http": {"server_host": "127.0.0.1", "server_port": http_port}}
    if await bootstrap.async_from_config_dict(config, hass) is None:
        raise RuntimeError("Home Assistant bootstrap failed")
    await hass.async_start()
    flow = hass.config_entries.flow
    form = await flow.async_init("mqtt", context={"source": "user"})
    result = await flow.async_configure(
        form["flow_id"],
        {
            "broker": "127.0.0.1",
            "port": port,
            "protocol": "3.1.1",
            "other_settings": {"set_client_cert": False, "set_ca_cert": "off"},
        },
    )
    if result["type"] != "create_entry":
        raise RuntimeError(f"MQTT setup failed: {result}")

    async with asyncio.timeout(15):
        while True:
            lamp = hass.states.get("light.lamp")
            relay = hass.states.get("switch.relay")
            blind = hass.states.get("cover.blind")
            if (
                lamp
                and lamp.state == "on"
                and relay
                and relay.state == "off"
                and blind
                and blind.state == "open"
                and blind.attributes.get("current_position") == 42
                and blind.attributes.get("current_tilt_position") == 27
            ):
                break
            await asyncio.sleep(0.05)

    await hass.services.async_call(
        "light", "turn_off", {"entity_id": "light.lamp"}, blocking=True
    )
    await hass.services.async_call(
        "switch", "turn_on", {"entity_id": "switch.relay"}, blocking=True
    )
    await hass.services.async_call(
        "cover",
        "set_cover_position",
        {"entity_id": "cover.blind", "position": 75},
        blocking=True,
    )
    await hass.services.async_call(
        "cover",
        "set_cover_tilt_position",
        {"entity_id": "cover.blind", "tilt_position": 60},
        blocking=True,
    )


async def main():
    with TemporaryDirectory() as directory:
        Path(directory, "configuration.yaml").write_text("{}")
        hass = HomeAssistant(directory)
        try:
            await check(hass, int(sys.argv[1]))
        except TimeoutError:
            print(hass.states.async_all(), file=sys.stderr)
            raise
        finally:
            await hass.async_stop(force=True)


logging.basicConfig(level=logging.WARNING)
asyncio.run(main(), loop_factory=create_event_loop)
