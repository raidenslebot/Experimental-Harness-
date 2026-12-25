#!/bin/bash
# busy.sh <checkout> <name pattern> <nice> <seconds> <runs>: runs matching serve tests starved of the processor: two burners on every core, the test politely behind them
cd "$1"; tag=$(basename "$1"); node ../lab/burn.mjs 8 $4 >/dev/null & sleep 0.5
pids=(); for i in $(seq 1 $5); do (nice -n $3 timeout -k 2 $4 node --test-name-pattern "$2" .harness/tests/serve.test.mjs > /tmp/busy-$tag-$i.txt 2>&1; echo "run $i exit $? $(grep -E '^(not )?ok' /tmp/busy-$tag-$i.txt | cut -c1-50 | paste -sd' ') $(grep -m1 -E '^  duration_ms' /tmp/busy-$tag-$i.txt)") & pids+=($!); done; wait "${pids[@]}"; pkill -f 'const u=Date.now' ; true
