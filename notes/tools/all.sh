#!/bin/bash
# Every test, in four heaps at once. all.sh [checkout]
cd "${1:-/home/user/work/harness}"; ls .harness/tests/*.test.mjs | awk -v n=4 '{h[NR%n]=h[NR%n]" "$0} END{for(i=0;i<n;i++)print h[i]}' | xargs -P4 -d'\n' -I{} sh -c 'timeout 170 node --test --test-reporter=tap {} 2>&1' > /tmp/all.txt; grep -c "^ok" /tmp/all.txt; grep -A14 "^not ok" /tmp/all.txt | head -${2:-60}
