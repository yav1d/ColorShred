#!/bin/bash
# Generates the new Season 2 sets (swivels + big pieces): 20 easy, 18 medium, 12 normal per difficulty. Resumable.
cd "$(dirname "$0")/../.."
jobs=""
for t in expert maze frozen arrows blitz keys gatelock workshop; do
  for b in h:12 m:18 e:20; do jobs="$jobs ${t}2:${b%%:*}:${b##*:}"; done
done
echo $jobs | tr ' ' '\n' | xargs -P 4 -I{} bash -c 'IFS=: read t b n <<< "{}"; node tools/generate.js $t $n $(echo -n $t$b | cksum | cut -d" " -f1) levels-wip/s2/$t-$b.json $b 2>> levels-wip/s2/$t-$b.log; echo "done $t $b"'
