#!/usr/bin/env bash
# Packs the library and compiles CommonJS and ESM consumers against the tarball with strict,
# NodeNext and skipLibCheck disabled, then runs each consumer against its runtime entry point.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

npm pack --silent --pack-destination "$work" --prefix "$repo" "$repo" >/dev/null
tarball=$(ls "$work"/*.tgz)
mqtt_range=$(node -p "require('$repo/package.json').dependencies.mqtt")
typescript_version=$(node -p "require('$repo/node_modules/typescript/package.json').version")
node_major=$(node -p "process.versions.node.split('.')[0]")

for format in commonjs module; do
  consumer="$work/$format"
  mkdir -p "$consumer/src"
  cat >"$consumer/package.json" <<EOF
{ "name": "consumer-$format", "private": true, "type": "$format" }
EOF
  cat >"$consumer/tsconfig.json" <<'EOF'
{
  "compilerOptions": {
    "strict": true,
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "target": "ES2022",
    "skipLibCheck": false,
    "types": ["node"],
    "outDir": "out"
  },
  "include": ["src"]
}
EOF
  cat >"$consumer/src/index.ts" <<'EOF'
import { connect } from 'mqtt';
import { HaDiscoverableManager, Switch, SwitchInfo } from '@ginden/ha-mqtt-discoverable';

const client = connect('mqtt://127.0.0.1:1', { manualConnect: true });
const manager = HaDiscoverableManager.withSettings({ client });
const relay = new Switch(SwitchInfo.create({ name: 'Relay' }), manager);
relay.on('command.string', (payload: string, entity: Switch) => {
  void entity.updateState(payload === 'ON');
});
console.log(`${relay.commandTopic}`);
EOF
  (
    cd "$consumer"
    npm install --silent --no-audit --no-fund "$tarball" "mqtt@$mqtt_range" \
      "typescript@$typescript_version" "@types/node@$node_major" >/dev/null
    npx --no-install tsc -p .
    test "$(node out/index.js)" = 'hmd/switch/Relay/state/command'
  )
  echo "$format consumer OK"
done
