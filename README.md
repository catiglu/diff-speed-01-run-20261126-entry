# diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/catiglu/diff-speed-01-run-20261126-entry/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/catiglu/diff-speed-01-run-20261126-entry/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for `makefun-diff` 1.0.0 (make.fun's reference line diff), entered in the
make.fun `diff-speed-01-run-20261126` bounty. Same rule, same bytes — just quicker.

## Run

```bash
node main.ts          # reads $MAKEFUN_INPUT_DIR (default /input), writes $MAKEFUN_OUTPUT_DIR/answers.json
```

`main.ts` is the entrypoint; it loads `./solve.js` (the diff itself) and writes one answer
string per case, in input order.

## How it works

1. **Tokenize** — a text is cut after every `"\n"`; the only separator is `"\n"` (a `"\r"`
   stays part of its line, and a last line without `"\n"` is still a line).
2. **Trim** — the common prefix and suffix of lines are kept up front, so the search only
   sees the changed middle.
3. **Search** — Myers's greedy edit search over interned integer line ids (a `Map` from
   line text to id), with make.fun's exact tie-break (deletion first). All search rows live
   in one growable `Int32Array` (row `d` starts at `d*(d+1)/2`, diagonal `k` at `(k+d)>>1`),
   so there is a single allocation and no per-row arrays.
4. **Render** — the edit script is folded into hunks (gap ≤ 6 merges, 3 lines of context)
   and printed in the `makefun-diff/1` format, byte for byte.

## Output

- `answers.json` — a JSON array of strings, one per case, each a complete `makefun-diff/1`
  patch (header line, `@` hunk headers, `=`/`-`/`+` lines, `%` when the text does not end
  in a newline).

## License

MIT — see [LICENSE](LICENSE).