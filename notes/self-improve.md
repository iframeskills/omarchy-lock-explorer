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

## 2. The design and component scans start one process, not one set per file

| Measure | Before | After |
|---|---|---|
| Scan of 12 user designs, median of 21 alternating runs | 92.9 ms | 5.4 ms |
| Scan of 12 saved components, same method | 79.1 ms | 3.1 ms |
| Scan of 86 design files, same method | 636.8 ms | 14.2 ms |
| Tools that one scan of 12 plain designs starts | 60 | 1 |
| Tools that one scan of 12 components starts | 48 | 0 |

The service scans both folders when it starts, and scans the designs again each time the explorer opens.
The old scans ran `grep`, `head`, `cut`, `stat`, `basename` and `tr` again for each file.
`extras/list-designs.sh` reads all designs with one `awk`, and `extras/list-components.sh` reads the components in `bash`.
The old and new scans gave identical output for the three folders in the table.
The machine ran other work, so the times are higher than on an idle machine.
No test was removed.

`tests/folder-scans.test.cjs` is the ratchet.
It scans 40 files and fails when a scan starts one tool more than the numbers in the table.
Both failures were seen with a deliberate regression.
The same file covers the output of the scans, which had no test.

## Open measurements

- The scripts `extras/test-*.sh` and `extras/test-*.py` pass, but `make test` does not run them.
  They take between 0.04 s and 1.5 s each.
  `extras/test-safe-paths.sh` contains a `sleep 0.3`.
- `extras/qml-syntax-check.sh` takes 4.2 s in one process, and `make test` does not run it.
- `ServicePreview.qml` builds a complete hidden lock design while the service starts.
  Without it, the creation of the service blocks the shell for a median of 57 ms instead of 107 ms (6 alternating offscreen runs).
  A `Loader` that builds it asynchronously can remove that block, and must build it at once when a preview opens first.
- `Explorer.qml` does the same for `snapshotWindow`, with a smaller cost that the noise hides.
- The explorer answers in at most 20 ms to a selection, a search letter and a tab change, measured offscreen.
  No test holds that limit yet.
- Dead code is not searched yet.
