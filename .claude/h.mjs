// The harness on the command line: node .claude/h.mjs help
import { main } from './harness/cli.mjs';

process.exitCode = await main(process.argv.slice(2));
