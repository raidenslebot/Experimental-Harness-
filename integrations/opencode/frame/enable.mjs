// Switches the frame plugin on in the running OpenCode app: one line, no edit of opencode.jsonc:
//   node integrations/opencode/frame/enable.mjs
// It links <config>/opencode/plugins/frame -> this folder. The app's plugin watcher loads it into running
// locations; a conversation that is already warm keeps its frozen beginning (tools, system, ttl), proven in
// probes/slice1-result.json (warmLoad.identical). Nothing else is touched.
// To switch it off again: delete the junction (or add "plugins": ["*", "-harness.frame"]).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
const plugins = path.join(config, 'opencode', 'plugins');
const link = path.join(plugins, 'frame');
fs.mkdirSync(plugins, { recursive: true });
const there = fs.lstatSync(link, { throwIfNoEntry: false });
if (there) {
  const target = there.isSymbolicLink() ? path.resolve(path.dirname(link), fs.readlinkSync(link)) : '';
  if (target.toLowerCase() === path.resolve(here).toLowerCase()) console.log(`same     ${link} -> ${here}`);
  else { console.error(`exists   ${link} is not this frame (${target || 'a real folder'}); not replaced`); process.exitCode = 1; }
} else {
  fs.symlinkSync(here, link, 'junction');
  console.log(`linked   ${link} -> ${here}`);
}
