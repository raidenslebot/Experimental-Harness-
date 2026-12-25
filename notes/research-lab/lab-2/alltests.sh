# All tests, four files at a time; prints failures and the total.
cd "${1:-/home/user/eh/.harness}"; rm -rf /tmp/tt; mkdir /tmp/tt
ls tests/*.test.mjs | xargs -P 4 -I{} sh -c 'node --test --test-reporter=tap {} > /tmp/tt/$(basename {}).txt 2>&1'
grep -h "^not ok" /tmp/tt/*.txt; cat /tmp/tt/*.txt | awk '/^# pass/{p+=$3}/^# fail/{f+=$3}END{print p" pass, "f" fail"}'
