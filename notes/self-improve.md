# Self-improvement log

Each entry gives the numbers before and after one change, and the test that locks the gain in.
Times are wall-clock medians on a 16-thread desktop that also ran other work.
Compare the before and after numbers of one entry only, because they come from alternating runs.

## 1. Contract tests run together and lint less

| Measure | Before | After |
|---|---|---|
| `node --test tests/*.test.cjs`, median of 7 alternating runs | 5894 ms | 855 ms |
| Same command, fastest of 7 runs | 4152 ms | 680 ms |
| Files that `qmllint` reads in one test run | 111 | 39 |

`tests/module-contracts.test.cjs` took almost all of the suite time.
Its six tests ran one after the other, and three of them linted all 37 module files.
The tests now run together, and the full lint is split over 4 `qmllint` processes.
Each of the two broken-copy tests lints only the file that it edits.
No test was removed.

The `after` hook of that file is the ratchet.
It fails when the lint reads one file more than 39, or when fewer than 4 `qmllint` processes run together.
Both failures were seen with a deliberate regression.

## Open measurements

- The scripts `extras/test-*.sh` and `extras/test-*.py` pass, but `make test` does not run them.
  They take between 0.04 s and 1.5 s each.
  `extras/test-safe-paths.sh` contains a `sleep 0.3`.
- `extras/qml-syntax-check.sh` takes 4.2 s in one process, and `make test` does not run it.
- The startup time and the hot paths of the plugin are not profiled yet.
- Dead code is not searched yet.
