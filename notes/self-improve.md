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

## 3. The hidden preview design loads after the service starts

| Measure | Before | After |
|---|---|---|
| Time that the creation of the service blocks the shell, median of 9 alternating offscreen runs | 66 ms | 28 ms |
| Longest later pause in the first 700 timer ticks, same runs | 4 ms | 18 ms |
| Lock designs that exist when the service is created | 1 | 0 |

`ServicePreview.qml` built a complete hidden lock design while the service started.
An asynchronous `Loader` now builds it in small steps after the start.
If a preview opens before the design is complete, the `Loader` completes it at once.
Thus the preview looks and behaves as before.
No test was removed.

`tests/preview-startup.test.cjs` is the ratchet.
It fails when a lock design exists at the start of the service.
It also fails when an opened preview has no design at once, has no keyboard focus, or does not show the typed text.
A load that is always synchronous and a load that is always asynchronous both made it fail.
`tests/quickshell-probe.cjs` holds the offscreen set-up that this file shares with `tests/module-contracts.test.cjs`.

## 4. The boot previews render four at a time

| Measure | Before | After |
|---|---|---|
| Render of all 13 boot previews after a theme change, median of 7 alternating runs | 3338 ms | 1004 ms |
| Pass with nothing to render, median of 9 alternating runs | 34 ms | 16 ms |
| Generators that run together | 1 | 4 |
| Tools that a pass with nothing to render starts for each preview | 1 to 3 | 0 |

`plymouth/previews.sh` runs each time the boot tab or the editor tab opens, and renders all thumbnails again after a theme change.
It rendered one thumbnail after the other, and started `basename`, `dirname`, `mktemp` and `rm` also for thumbnails that existed.
It now renders four at a time, and starts tools only for a missing or outdated thumbnail.
Eight at a time took a 797 ms median, which is a small gain for twice the load on the desktop.
All 13 images and the generated lock designs were identical before and after.
One thumbnail that cannot be written no longer stops the thumbnails after it, and the script still fails.
No test was removed.

`tests/boot-previews.test.cjs` is the ratchet.
It fails when fewer or more than four generators run together, or when a pass with nothing to render starts one more tool.
It also covers the file names, the removal of old themes, an edited layout, a generator that fails, and a link in place of a thumbnail.
None of these had a test.

## 5. `make test` runs the script checks, and they take less time

| Measure | Before | After |
|---|---|---|
| `extras/qml-syntax-check.sh`, median of 7 alternating runs | 2655 ms | 651 ms |
| `extras/security-check.sh`, same method | 1218 ms | 342 ms |
| `extras/test-safe-paths.sh`, same method | 620 ms | 334 ms |
| `extras/test-clip-filenames.py`, median of 5 alternating runs | 956 ms | 389 ms |
| All node tests plus all seven checks in `extras/`, median of 5 alternating runs | 6280 ms | 1830 ms |
| Checks in `extras/` that `make test` runs | 0 of 7 | 7 of 7 |

The five script tests, the QML parse check and the security check ran only through the verify skill.
`make test` now runs them together, so it takes about 1 s longer than before and covers the boot scripts, the safe file writer and the clip import.
Eight `qmllint` processes share the 135 QML files, and eight `shellcheck` processes share the scripts.
The safe-paths test waits until the writer holds its directory, where it slept for 0.3 s.
The clip test imports ten unrelated names together.
The `--bare` flag of `qmllint` is 2.7 times faster, but it misses duplicate bindings, so the check does not use it.
The QML check now also fails when `qmllint` does not report every file.
No test was removed.

`tests/extras-scripts.test.cjs` is the ratchet.
It fails when fewer than eight tools run together, when the QML check reads a file twice, or when a script test calls `sleep`.
It also covers the failures of both checks, which had no test.
Each of these failures was seen with a deliberate regression.

## 6. The boot thumbnails do only the work that a thumbnail needs

| Measure, median of 9 alternating runs | Before | After |
|---|---|---|
| Render of all 13 boot previews after a theme change | 1905 ms | 895 ms |
| One clip thumbnail | 274 ms | 117 ms |
| Thumbnail of the theme colors screen | 73 ms | 49 ms |
| Thumbnail of the terminal screen | 146 ms | 122 ms |
| Thumbnail of a plain custom layout | 242 ms | 150 ms |
| Thumbnail of a custom layout with a wallpaper | 1271 ms | 667 ms |
| Lock design and its thumbnail for a layout with a wallpaper | 373 ms | 313 ms |
| Renders for 3 built-in clips that are also in the user's folder | 6 | 3 |

Each generator made parts of the real boot theme, such as 12 spinner images, and then threw them away.
In preview mode a generator now writes its thumbnail first and stops.
Thumbnails and the images that they are made from use a light PNG compression.
All 13 thumbnails together take 3.3 MB, where they took 3.1 MB.
A built-in clip design and the same clip in the user's folder show the same picture, so one render now serves both.
All 13 thumbnails had identical pixels before and after.
A complete boot theme also had the same files, the same pixels and the same file sizes, because the fast compression is only for thumbnails.
No test was removed.

`tests/boot-thumbnails.test.cjs` is the ratchet.
It runs each real generator with recording image tools, and fails when a thumbnail starts one more tool or is written with slow compression.
It also fails when a complete boot theme misses a file or uses the fast compression.
The generators had no test.
`tests/boot-previews.test.cjs` fails when a built-in clip renders twice.
Six deliberate regressions each made one of these tests fail.

## 7. A custom boot layout is read once

| Measure, median of 15 alternating runs | Before | After |
|---|---|---|
| Thumbnail of a plain custom layout | 158 ms | 99 ms |
| Complete boot theme of the same layout | 250 ms | 191 ms |
| Lock design of the same layout | 60 ms | 41 ms |
| Lock design with its thumbnail | 138 ms | 122 ms |
| `awk`, `head` and `cut` starts for the thumbnail | 62 | 6 |
| `awk`, `head` and `cut` starts for the lock design with its thumbnail | 27 | 6 |

`layout_val` read the layout file again with `head` and `awk` for each of about 20 values.
`layout_load` in `plymouth/common.sh` now reads the file once, and `bash` does the parsing.
The colour conversions also run in `bash`, and one `awk` calculates all places in the thumbnail.
The old and new reader gave the same 7200 values for 300 random layouts with damaged text.
Five layouts gave identical boot themes, lock designs and thumbnails, compared by file content and pixels.
`darker_hex` had no caller and is deleted.
No test was removed.

`tests/boot-thumbnails.test.cjs` is the ratchet.
It fails when a custom layout starts one more text tool for its thumbnail or its lock design.
It also covers the content of the lock design and the places in the thumbnail, which had no test.
`extras/test-layout-values.sh` has eight new checks, such as an empty first value, a hostile key name and the 64 KiB limit.
Three deliberate regressions each made one of these tests fail.

## 8. The design grid shows a jump before it builds the previews

| Measure, median of 15 alternating runs | Before | After |
|---|---|---|
| `Home` in the Animation tab, from the key to the second frame after it | 83 ms | 39 ms |
| `End`, same method | 43 ms | 37 ms |
| `Page Down` and `Page Up`, same method | 22 and 38 ms | 23 and 40 ms |
| `Home`, until all previews in view are complete | 68 ms | 98 ms |
| `Page Up`, same method | 35 ms | 51 ms |
| `End` and `Page Down`, same method | 538 and 628 ms | 605 and 672 ms |
| Lock designs that a `Home` key press builds before it returns | up to 14 | 0 |
| `node --test tests/*.test.cjs` with the new tests | about 2.0 s | about 3.7 s |

A jump in the grid built a complete lock screen for each new card inside the key press.
With other work on the computer, `Home` took 114 to 151 ms, which is more than the 100 ms limit for a tap.
A card now starts its preview 32 ms after the key press, so the grid draws the new position first.
The cost is that the last preview is complete 16 to 67 ms later.
The order of the previews did not change.
No test was removed.

`tests/explorer-response.test.cjs` is the ratchet.
It runs the real explorer offscreen with real key presses and mouse clicks, and waits for the second frame after each one.
It fails when one of 20 actions takes 100 ms or more in every round, or when the explorer takes 1 s or more to open.
It runs three rounds side by side, and up to three more when a step is over the limit, because other work only adds time.
It also fails when a jump builds a lock design inside the key press.
The old grid and a 100 ms delay in the search each made it fail.
The same file covers the main user flow, which had no test: find a design by search, use it with Enter, and see an error when the shell refuses it.

## 9. Imports and members that nothing uses are gone

| Measure | Before | After |
|---|---|---|
| Imports that their file does not use, in all 135 QML files | 256 | 0 |
| Lines in all QML files | 27356 | 27063 |
| Load of `Service.qml`, median of 21 alternating runs, two series | 67 and 41 ms | 66 and 40 ms |
| Load of `Explorer.qml`, same method | 182 and 159 ms | 179 and 140 ms |
| `extras/qml-syntax-check.sh`, median of 5 alternating runs | 1107 ms | 1131 ms |

The split of the large QML files copied the full import list into each new file.
This change makes the code smaller, and it is not a speed gain, because the load times differ by less than the noise.
Seven members that nothing read are also deleted: `bootTwins`, `bootEditorText`, `bootLabel`, `unlockLabel`, `stageRect`, `optionName` and `isDesignerFile`.
`qmllint` gave no new warning for any file after the change.
No test was removed.

`clearPassword`, `focusInput` and `lockMedia` in `designs/` have no caller in this repo, but they stay.
The user's own design files can call them, so they are a public interface.
The functions in `ServiceIpc.qml` stay for the same reason, because they are shell commands.
The pictures in `media/release/` also stay, because pages outside this repo can link to them.

`extras/qml-syntax-check.sh` is the ratchet, and `make test` runs it.
It fails on one unused import, and it also finds unused `qs.Commons` and `qs.Ui` imports when Omarchy is installed.
One added import of each kind made it fail.

## 10. The designer and the settings pages load after the explorer opens

| Measure, median of 11 alternating offscreen runs | Before | After |
|---|---|---|
| Time from the start of the explorer load until it is ready | 282 ms | 167 ms |
| Processor time of that load | 280 ms | 170 ms |
| Memory that the closed explorer holds | 33.8 MB | 22.7 MB |
| Longest block of the shell during the load | 42 ms | 31 ms |
| First opening of the explorer, until the second frame, median of 7 runs, two series | 22 and 20 ms | 17 and 17 ms |
| First opening of the designer, same method | 20 and 13 ms | 18 and 18 ms |
| First opening of the settings, same method | 12 and 12 ms | 12 and 12 ms |

The shell loads the explorer at each start, also when the user never opens it.
That load built the complete designer, the settings page and the boot page, and all three were hidden.
`LazyPage.qml` now builds them in the background 80 ms after the explorer opens for the first time.
A page that is asked for earlier is built at once.
If its background build has just started, the page appears as soon as its file is compiled.
The settings page, its scrolled state, the boot page, the boot editor and the designer had identical pixels before and after.
No test was removed.

`tests/explorer-pages.test.cjs` is the ratchet.
It fails when the designer or the settings pages exist before the explorer opens, or when the open explorer does not build them in the background.
It also covers the main flow of these pages, which had no test.
Settings that are asked for at once are there, scroll with the keys and take a custom delay.
A design opens in the designer before, during and after the background build, takes the keyboard and closes with `Escape`.
An eager build, a build that is always asynchronous and a missing background build each made it fail.

## 11. The cobweb design paints only what moves

| Measure, median of 7 alternating offscreen runs at 1920 x 1080 | Before | After |
|---|---|---|
| Processor use while the screen is locked, as a share of one core | 37% | 12% |
| Part of that on the thread that also handles the keys | 22% | 4% |
| Slowest of 12 keys, processor time on that thread until the second frame | 8 ms | 3 ms |
| Part of the screen that one tick paints | 100% | 42% |

A lock design runs for as long as the screen is locked, so this cost came back 30 times each second.
The cobweb painted the moonlight, the web, the dew and the spider again each time, over the full screen.
The four parts are now separate layers.
The moonlight and the web keep their picture, and the web is painted again only while a wrong password shakes it.
At monitor scales 1, 1.25, 1.5 and 1.67 the picture differs from the old one by at most 6 of 255 colour levels, and by 2 levels at scales 1 to 1.5.
In a portrait window one part of one pixel differs by 3 levels.
The layers start and end at multiples of 120, because a layer that ends between two pixels of the monitor looked blurred.
The cost is more picture memory for the three extra layers, about 7 MB at this size.
No test was removed.

`tests/lock-designs.test.cjs` is the ratchet.
It fails when a tick paints more than 5% above the new baseline, when a shake does not move the web, or when the web does not come to rest.
The same file covers the main flow of the lock screen, which had no test.
It types a password with real key presses in 60 built-in designs, submits it with `Enter`, and types again after an error.
It also fails when a key takes 100 ms or more in three rounds.
The three designs with a built-in clip are left out, because the first one starts the video library.
Six deliberate regressions each made one of these tests fail.

## 12. The text effects paint only the cells that change

| Measure, median of 5 alternating offscreen runs at 1920 x 1080, from the lock to the end of the effect | Before | After |
|---|---|---|
| Processor time of `statusline` | 28.9 s | 8.9 s |
| Part of that on the thread that also handles the keys | 21.9 s | 7.3 s |
| Time until the `statusline` effect ends | 25.9 s | 14.1 s |
| Processor time of `digital` | 8.3 s | 4.0 s |
| Part of that on the thread that also handles the keys | 5.7 s | 3.0 s |
| Decoding of 30000 rows of a recorded effect, one run in `node` | 809 ms | 327 ms |

`designs/TtfxText.qml` draws the `ttfx` effects of the built-in designs and of the designer.
It painted every character again for each frame, and `fillText` took about 85% of the processor time.
In the `statusline` effect about 120 of 2060 characters change between two paints.
Now a paint clears and draws only the cells that a changed character can reach.
When more than half of a frame changes, it paints the full frame as before.
A row that did not change is not decoded again, and each distinct cell is decoded once.
The `statusline` effect is meant to take about 13 s, and it now does, because the paint no longer holds it back.

The pictures of 342 frames from 7 effects at scales 1, 1.25 and 1.5 were identical to those of the old code.
At a scale of 5/3 a changed frame differs from a full paint by at most 1 of 255 colour levels.
No test was removed.

`tests/ttfx-text.test.cjs` is the ratchet.
It fails when a frame paints more than 5% above the new baseline, or when a repeated cell is decoded twice.
It also fails when a changed frame is not pixel for pixel the same as a full paint at three monitor scales.
The same file covers behaviour that had no test: the decoding of colors, the last frame of an effect, a new text, and the plain text when `ttfx` fails.
Six deliberate regressions each made one of these tests fail.

## 13. The ghosts paint only the patches that they drift over

| Measure, median of 7 alternating offscreen runs at 1920 x 1080 | Before | After |
|---|---|---|
| Processor use of `ghosts` while the screen is locked, as a share of one core | 17.1% | 9.7% |
| Part of that on the thread that also handles the keys | 10.6% | 5.5% |
| Part of the screen that one tick paints | 100% | 26% |

A lock design with a canvas pays for the size of the canvas, and almost nothing for what it draws.
A full-screen canvas that drew no ghost at all cost as much as one with six ghosts.
Each ghost now has a small canvas over the area that it drifts in, and its glow is painted once and moves as a picture.
A wrong password moves the canvas with the ghost, so the ghost can still fly across the screen.

The picture was compared with the old one at monitor scales 1, 1.25, 1.5 and 1.67, at four moments of the drift and two of the flight.
In the drift, the picture differs by at most 7 of 255 colour levels, and one pixel in three of the pictures differs by 11.
While a ghost flies after a wrong password, its edge can lie between two pixels, and edge pixels then differ by up to 112 levels.
No test was removed.

`tests/lock-designs.test.cjs` is the ratchet.
It fails when a tick paints more than 5% above the new baseline, at rest or after a wrong password.
It also fails when a ghost touches the edge of its patch at one of the four ends of its drift.
The same test covers behaviour that had no test: a key makes one ghost bob, and a wrong password scatters the ghosts, which then come home.
Five deliberate regressions each made one of these tests fail.

## 14. The tests lint each QML file once and repeat a timed round only when it is slow

| Measure, median of 11 alternating runs | Before | After |
|---|---|---|
| Processor time of `make test` | 36.7 s | 31.6 s |
| Wall time of `make test` | 3.95 s | 3.77 s |
| Processor time of `tests/module-contracts.test.cjs`, 9 alternating runs | 3.22 s | 1.64 s |
| Processor time of `tests/explorer-response.test.cjs`, 9 alternating runs | 5.68 s | 2.54 s |
| Module files that `qmllint` reads twice in one test run | 37 | 0 |

The contract test and the QML check both read the 37 module files.
`extras/qml-syntax-report.py` now holds the contract rule, so one pass of `qmllint` serves both.
The rule now covers all 137 QML files, where it covered only the 37 module files.
An alias or a member that another QML file of the repo does not have now also fails in a lock design.
The rule found no such error in the repo.

The response test always played three rounds side by side, and up to three more when a step was slow.
It now plays one round, and up to five more only when a step is slow in every round so far.
It still fails only when a step is slow in all six rounds.

The test "qmllint resolves every alias and forwarded member of the split modules" was removed.
The test "every QML file of the repo parses, and resolves its aliases and the members of other files" in `tests/extras-scripts.test.cjs` covers it, because that check now holds the rule.

`tests/module-contracts.test.cjs` is the ratchet for the lint.
It fails when its tests lint a file other than the three that they edit.
`tests/explorer-response.test.cjs` fails when a round repeats although an earlier round was fast.
Both failures were seen with a deliberate regression, and so was a check without the contract rule.

## 15. The seismograph draws its trace in short strokes

| Measure, median of 7 alternating offscreen runs at 1920 x 1080, with a full chart | Before | After |
|---|---|---|
| Processor use of `seismograph` while the screen is locked, as a share of one core | 26.1% | 11.8% |
| Part of that on the thread that also handles the keys | 23.6% | 9.3% |
| Processor use in the 5 s after a wrong password | 67.5% | 26.2% |
| Part of that on the thread that also handles the keys | 64.7% | 23.4% |
| Points in the longest stroke of one paint | 720 | 19 |

The older number of 5% was too low, because the chart needs 24 s to fill and the measurement ended before that.
Qt needs far more than twice the time to draw a line that is twice as long, when the line goes up and down.
One stroke of 720 points with high peaks took about 160 ms, and the same line in strips of 24 pixels took about 27 ms.
The design now draws the line strip by strip, and a clip keeps each stroke inside its strip.

The strips gave the same picture as one long stroke, pixel for pixel, at 10 monitor scales from 1 to 2.
Three bands above each other, of which a quiet trace paints only the middle one, were also tried together with the strips.
They saved another 2% of one core at rest, but cost 6% more after a wrong password, so they are not used.
No test was removed.

`tests/lock-designs.test.cjs` is the ratchet.
It fails when one stroke, or one complete paint, has more than 5% more points than now.
It also fails when the strips do not give the same picture as one long stroke at scales 1, 1.25 and 1.67.
The same file covers behaviour that had no test: each key is an event on the chart, and a wrong password swings the pen, which then comes to rest.
Six deliberate regressions each made one of these tests fail.

## 16. A test of the designer no longer fails on a busy machine

| Measure, 3 runs with 90 ms between the steps of the test | Before | After |
|---|---|---|
| Failures of "a design that is opened at once shows its layout" | 3 of 3 | 0 of 3 |

This test in `tests/explorer-pages.test.cjs` failed once at a load of 49.
It opened the explorer in one step and the design in the next step.
When more than 80 ms passed between them, the background build had started, and the design was not there at once.
The test now does both in one step, so no time passes between them.
No test was removed, and the product code did not change.

## 17. The previews rest while the designer covers them

| Measure, median of 5 alternating offscreen runs at 1920 x 1080 | Before | After |
|---|---|---|
| Processor use while the designer is open, opened from the Animation tab, as a share of one core | 11.0% | 0.5% |
| Part of that on the thread that also handles the keys | 10.3% | 0.4% |
| Processor use while the designer is open, opened from the Styling tab | 0.3% | 0.4% |
| Opening of the designer, until the second frame, median of 7 runs | 17 ms | 14 ms |
| Closing of the designer, same method | 14 ms | 14 ms |

The card of the designer lies exactly over the card of the explorer.
The live previews behind it still ran for as long as the designer was open, although nobody could see them.
They now rest until the designer closes, and they stay built, so they are back at once.
A theme can make the menu background see-through, and then the previews show behind the designer and keep running.
The Styling numbers differ by less than the noise, because few designs there move.
No test was removed.

A preview takes a picture of itself 1.2 s after it is built, and it skips that picture while it is out of view.
It now takes the picture when it comes back into view, so a designer that opens quickly does not lose it.

`tests/explorer-pages.test.cjs` is the ratchet.
It fails when one preview runs behind the designer, when the designer does not cover the explorer exactly, or when the previews do not run again after `Escape`.
It also fails when the previews rest behind a see-through background, or when a skipped picture is not taken later.
Four deliberate regressions each made one of these tests fail.

## 18. A preview row outside the grid rests until it scrolls into view

| Measure, median of 5 alternating offscreen runs in the Animation tab | Before | After |
|---|---|---|
| Processor use at 1920 x 1080, scrolled to the middle, as a share of one core | 27.2% | 15.4% |
| Part of that on the thread that also handles the keys | 23.6% | 13.3% |
| Processor use at 1536 x 864, at the top of the grid | 9.6% | 8.0% |
| Part of that on the thread that also handles the keys | 8.4% | 7.4% |
| Processor use at 1920 x 1080, at the bottom of the grid, where no row is hidden | 63.5% | 66.1% |

The grid builds the row above and the row below the visible rows early, so that a scroll shows them at once.
Those previews kept moving, although nobody could see them.
Up to six of 18 previews ran unseen at the middle position.
Such a preview now runs for 6 s, in which it draws itself and takes its two pictures.
Then it rests, keeps its last frame, and runs again in the same step in which its first pixel scrolls into view.
The bottom position shows the noise, because the change does nothing there.
No test was removed.

`tests/explorer-pages.test.cjs` is the ratchet.
It fails when one preview outside the grid still runs after it has its picture, or when a preview in view does not run.
It also fails when a preview does not wake at its first visible pixel, or takes no new picture after the old one is dropped.
Five deliberate regressions each made one of these tests fail.

## 19. A text effect draws fewer glyphs again

| Measure, median of 5 alternating offscreen runs at 1920 x 1080 | Before | After |
|---|---|---|
| Processor time of `statusline`, from the lock to the end of the effect | 7.0 s | 4.5 s |
| Part of that on the thread that also handles the keys | 5.6 s | 3.6 s |
| Processor use of the Animation tab at the bottom of the grid, for 10 s from 2.5 s after it opens, as a share of one core | 82.2% | 73.0% |
| Part of that on the thread that also handles the keys | 67.7% | 61.6% |
| Glyphs and blocks that one paint of the recorded `matrix` effect draws | 395 | 254 |
| Processor time of one such paint, median of 3 runs | 8.3 ms | 6.4 ms |

A paint draws a changed character and each neighbour that its ink can reach.
The ink was rounded to whole pixels, and one or two pixels were added on each side, so most characters seemed to reach the next cells.
Now the ink is measured at 16 times the font size, and the baseline is exact.
A piece of text that did not change is now also taken over without a search for block characters.

The picture is the same as before in 2160 frames of 9 effects, in two fonts and at scales 1, 1.25 and 1.5.
At 22 pixels the old code left faint traces of tall characters such as `@` and `|`, and the new code does not.
No test was removed.

`tests/ttfx-text.test.cjs` is the ratchet.
It fails when a frame draws more than 5% above the new share, which is 3.2% to 5.3% of a full paint where it was 6.7% to 9.0%.
It also fails when a run that did not change is placed again, or when a tall character leaves a trace.
Five deliberate regressions each made one of these tests fail.

## 20. The scripts that edit the user's own files have tests, and no longer damage them

| Measure | Before | After |
|---|---|---|
| Tests in `make test` for `install.sh`, `bar-icon.sh` and `doctor.sh` | 0 | 30 |
| Valid Omarchy menu files, of the 8 shapes in the test, that stay valid after `install.sh` | 2 | 8 |
| Unreadable user files that a script overwrites, of 2 | 2 | 0 |

This entry is about correctness, and no speed changed.
The new test file takes about 0.4 s alone.

`extras/install.sh` adds one line to the menu file of the user, and it took the last line with a `}` for the end of the menu.
A file such as `{}`, an empty file, or a comment with a `}` at the end thus became invalid, and Omarchy then shows none of the user's own entries.
The script now finds the closing brace itself, and starts a menu when the file holds none.
When the file is cut off before its first closing brace, the script stops and changes nothing.

Both `install.sh` and `extras/bar-icon.sh` replaced a file that they could not read, and reported success.
They now stop before they write.
`bar-icon.sh` also reported success for a file with only blank lines, where it added nothing, and now reports an error.
No test was removed.

`tests/user-files.test.cjs` is the lock.
With the old scripts, 12 of its 30 tests fail.
It also covers `doctor.sh --fix`, which moves a second copy of the plugin: it never replaces an earlier backup, and it leaves other plugins alone.
Five deliberate regressions in `doctor.sh` and `bar-icon.sh` each made one of these tests fail.

## 21. The last-resort password field takes the keys without a click

| Measure | Before | After |
|---|---|---|
| Cases without a usable design, of 4, in which the keyboard works without a mouse click | 0 | 4 |
| Keys that are kept when they come before the file of the user's own design is read | 0 of 1 | 1 of 1 |
| Tests in `make test` for a lock design that does not load | 0 | 9 |

This entry is about correctness, and no speed changed.
The new test file takes about 0.3 s alone.

When no design loads, the lock screen shows a bare password field, so that the user can always unlock.
That field did not have the keyboard focus, so each key was lost until the user clicked on it.
This happened when the design file of the user was gone, was larger than 1 MiB or was a pipe, and when `Classic` did not load either.
The bare field now takes the focus as soon as it shows, and takes it back when it loses it.

Reading a design file of the user takes about 35 ms after the lock.
A key that came in that time was lost, and the design now gets it.
No test was removed.

`tests/lock-fallback.test.cjs` is the lock.
With the old code, 5 of its 9 tests fail.
It also covers behaviour that worked but had no test.
A broken design gives way to `Classic`, and a design that breaks while the screen is locked keeps the typed text and comes back after a repair.
Five deliberate regressions each made at least one of these tests fail.

## 22. A resize of a drawing builds only the new cells

| Processor time on the thread that also handles the keys, median of 7 alternating offscreen runs | Before | After |
|---|---|---|
| Open the drawing editor with a drawing of 92 x 46 cells, until the second frame | 262 ms | 109 ms |
| `Wider`, from 92 x 46 to 96 x 46 cells | 159 ms | 34 ms |
| `Taller`, from 96 x 46 to 96 x 48 cells | 217 ms | 69 ms |
| `Narrower`, from 96 x 48 to 92 x 48 cells | 155 ms | 32 ms |
| One cell of a stroke with the mouse in 96 x 48 cells | 20 ms | 4 ms |
| `Wider` in a drawing of the default size | 68 ms | 15 ms |

The machine had a load above 100 during these runs, so the numbers are processor time, and they are about twice as high as on a quiet machine.

The grid of the drawing editor had one list of cells, and a new size built all of them again.
It now has a list of rows and a list of columns, and a new size adds or removes only the cells that differ.
One drawn cell made all 4608 cells look at the drawing again, and now only the cells of its row do.
The picture is the same as before in 33 pictures of 11 steps at scales 1, 1.25 and 1.5.
No test was removed.

`tests/designer-view.test.cjs` is the ratchet.
It fails when `Wider` or `Taller` builds more than 5% above the number of new cells, when one drawn cell makes more than one row look again, or when a step takes 100 ms in each of five tries.
Three deliberate regressions each made this test fail.

## 23. A file is read once, and a lock design of the user is built once

| Measure | Before | After |
|---|---|---|
| Times that a lock reads and builds a design of the user | 2 | 1 |
| Processor time of the main thread in the first second of such a lock, median of 7 alternating runs | 51 ms | 42 ms |
| Letters of `abcd`, typed as soon as the design shows, that reach the password | 3 | 4 |
| Times that the designer reads and builds a layout when it opens | 2 | 1 |

`CappedFile` started a read when it got its path and a second one when it was complete.
The second read then built the design of the user again, and a key that came in that moment was lost.
This also doubled the first read of the logo and of the weather settings in designs that use them.

The explorer asked the designer to read its layout, although the designer already reads a new path itself.
The second read replaced the layout, so it also dropped an edit that came in between.
Now the explorer asks only when the same layout is opened again.
No test was removed.

`tests/lock-fallback.test.cjs` and `tests/designer-view.test.cjs` are the ratchets.
They count the reads and the builds, and they fail on the old code.

The designer had no test for its main flow, and these now cover it.
A piece is added, moved, changed, undone, redone and saved, a mouse drag is undone in one step, and unsaved changes need a second `Escape`.
A drawing is kept with `Enter` and dropped with `Escape`.
A saved layout takes the password on the lock screen, also without a password piece.
A name or an id in a layout file cannot add code to the design.
The new file adds 11 tests and takes about 0.8 s alone.

## 24. A key or a mouse move on the lock screen no longer starts the wake command each time

| Measure, 3 s of input on a lit lock screen | Before | After |
|---|---|---|
| Processor time with mouse movement, median of 5 alternating runs | 1170 ms | 660 ms |
| Processor time with keys, same method | 1000 ms | 650 ms |
| Processor time without input, same method | 470 to 480 ms | 470 to 480 ms |
| Starts of the wake command with mouse movement | 9 to 19 | 4 |
| Starts of the wake command with keys | 6 to 13 | 4 |

Every key and every mouse move started the Omarchy command that lights the display, as soon as the previous one ended.
Now the command starts at once, and then at most once a second while the input goes on.
A request within that second is kept and runs when the second is over.
A dark screen still wakes at once.
The measurement ran the real Omarchy wake scripts with stand-ins for `hyprctl`, `brightnessctl` and `omarchy-shell`, on a machine with a load above 100.

`tests/lock-service.test.cjs` is the ratchet.
It counts the starts of the wake command during 1.5 s of input, and it fails on the old code.
It also fails when the kept request is lost, and when a kept request lights a screen that went dark.

## 25. The login check of the lock screen has tests, and no longer counts twice or hangs

| Measure | Before | After |
|---|---|---|
| Tests that run `Service.qml` with a real login check | 0 | 17 |
| Failures counted for one try when the login check itself breaks | 2 | 1 |
| Rounds before a broken camera stops, where 5 is the limit | 6 | 5 |
| Password checks that hang and leave the field off for good | 55 of 6000 | started again |

Quickshell reports a broken login check first as an error and then as a result.
The service handled both, so one failure counted twice.
It now handles only the result.

Quickshell starts a process for each login check, and on a busy machine some of these never answer.
In a stress run with a load of about 140, 55 of 6000 checks hung, and the rate on a quiet machine was not measured.
The password field then stayed off, and nothing could open the lock.
The service now starts the check again when it has not asked for the password after 3 s, and at most 3 times with a longer wait each time.

The tests use the real PAM library with their own configuration folder, so they need no extra rights and never lock the screen.
Only the Wayland session lock and the desktop commands are stand-ins.
They cover wrong and right passwords, the fingerprint, the camera, the security key, a dark screen, a lock that another shell left behind, and the unlock animation.
Each of these deliberate regressions failed a test: no second start of a hung check, unlimited camera rounds, and a takeover of a lock that another copy holds.
After the last repair of the tests, 48 runs of the file, 12 at a time, had no failure.
No test was removed.

The probe helper now stops the whole process group of a test when Quickshell ends.
Before this, each run of `tests/lock-fallback.test.cjs` left one blocked process behind.

## 26. The saved settings have tests, and a clip with capitals in its name can be the boot screen

| Measure | Before | After |
|---|---|---|
| Settings with a test that they last over a restart | 0 | 35 |
| Saved boot choice after a pick of the clip `My Clip.MP4` | `video:my clip.mp4`, a file that does not exist | `video:My Clip.MP4` |
| Wall time of `make test` | 7.0 s, one run | 6.5, 7.0 and 9.4 s, three runs |

`setBoot` in `ServiceBoot.qml` changed the whole choice to small letters, also the name of the file.
For a clip or a boot layout with a capital in its name, the saved choice then named a file that does not exist.
The choice also no longer matched the clip, so the two checks that protect a clip in use, or free the boot screen when it is deleted, did not see it.
Now only the part before the colon changes to small letters.
Names of designs still work in any case.
A choice that an earlier version saved in small letters stays wrong until the user picks the card again.

`tests/settings.test.cjs` runs the real `Service.qml` with a stand-in for the part of Omarchy that writes `shell.json`.
It changes 35 settings one after the other, restarts the service, reads them back, refuses wrong values, and puts every setting back.
It fails when a change writes the file more than once, when a setting takes 100 ms or more, or when another entry in the file changes.
The slowest setting took 1 ms in the run that was looked at.
The other tests cover these cases:

- The settings come back from the copy after the plugin was removed and added again.
- A copy that is a link, too large, cut off or not an object is not used.
- A `shell.json` that is cut off for a moment keeps the settings.
- The design follows the theme, and the favorites take turns.
- A clip stays while it is the boot screen, and its deletion frees the boot screen.

Eight deliberate regressions were tried.
Six made a test fail at once, and the two tests that missed one were repaired and then failed too.
After that, 48 runs of the file, 12 at a time, had no failure.
No test was removed.

## 27. The hidden code editor builds no lock design, and one build replaces two

| Measure | Before | After |
|---|---|---|
| Hidden lock designs built when the explorer loads | 5 | 4 |
| Memory of the process after that load, 64 MB before it | 104 MB | 95 MB |
| Builds of the edited design when the editor opens | 2 | 1 |
| Builds of the edited design for one save | 2 | 1 |
| Processor time to open the editor | 56 ms | 49 ms |
| Processor time of a save | 39 ms | 34 ms |
| Tests of the code editor | 0 | 6 |
| Runs in which the open editor did not get the keyboard | 3 of 1,900 | 0 of 2,100 |

The memory and the times are the median of 5 offscreen runs of each version in turn, on a busy machine with a 4K wallpaper.
The time ranges overlap, so the counts of builds are the proof and the times are not.

The code editor was part of the explorer window, and its preview built the default design with a decoded wallpaper at each start of the shell.
`ExplorerEditor.qml` is now a page that is built in the background after the explorer opens, like the designer.
Its preview exists only while a design is open.

The editor told all previews to read the design again when it opened, although nothing had changed.
After a save it did so once for the save and once more when the file watcher saw that same save.
Now it does so only when the text of the file differs from the text in the editor.

The new tests exposed two defects, which are repaired:

- A design that could not be read left the text of the previous design in the editor, and Ctrl+S then wrote that text into the wrong file.
  The editor is now empty for such a design, says `Cannot read`, and a save leaves the file alone.
- The editor sometimes opened without the keyboard, so typed text was lost until a mouse click.
  A trace showed that a preview in the hidden grid finished its build at that moment and took the keyboard.
  `designs/DesignBase.qml` started with the keyboard allowed, and the preview could only forbid it after the build.
  It now starts with the keyboard not allowed, and the lock screen allows it as before.

`tests/code-editor.test.cjs` counts the builds at the opening, for a save and for a change from outside.
It also covers unsaved text, an error in a design, a file that cannot be read, and a key in a design of 1000 lines within 100 ms.
`tests/explorer-pages.test.cjs` fails when the hidden editor holds a lock design.
`tests/lock-designs.test.cjs` fails when a design takes the keyboard before its host allows it.
Pictures of the editor, just opened and with unsaved text, have 0 different pixels between the two versions.
No test was removed.

## 28. The time limit of the settings test no longer fails on a busy machine

| Measure | Before | After |
|---|---|---|
| Result on a busy machine | one failure seen, a setting took 115 ms | 0 failures in 168 runs |

The test measured each setting once, so one pause of the machine failed it.
It now repeats the round while a setting takes 100 ms or more, at most 6 times.
A setting that was made slow on purpose still failed the test.

## 29. A fast walk through the designs builds each design once, not three times

| Measure | Before | After |
|---|---|---|
| Lock designs built during 10 arrow keys, 30 ms apart | 30 | 10 |
| The same, with the builds after the last key and new grid cards | 33 | 15 |
| Processor time of those 10 keys and 0.9 s after them | 100 ms | 70 ms |
| Time in which the 10 keys block the window, in total | 50 ms | 19 ms |
| Tests of the previews of the selected design | 0 | 5 |

The times are the median of 5 offscreen runs of each version in turn.
The load of the machine rose during the runs, and in the last two pairs the blocked time was equal (140 and 138 ms, 104 and 113 ms).
The counts of builds were the same in every run, so they are the proof.

Three places draw the selected design: the preview panel of the full explorer, the side panel and the full preview.
Only one of them shows at a time, but each key built the design in all three.
`SelectedLockHost.qml` now follows the selection at once while it shows.
While it is hidden, it follows when the selection has not changed for 250 ms.
When it comes into view before that, it follows at once, so it never shows the design before.

With more than 250 ms between two keys, each key still builds three designs, but the key itself waits for one only.
The entrance animation of a hidden preview starts 250 ms later than before.

The new tests exposed a defect, which is repaired.
The side panel drew the default design `card` for each design of the user, in the large preview and in the rows of the list, because it did not pass the list of those designs on.

`tests/selected-previews.test.cjs` fails when 10 keys build more than 10 designs, or when a hidden preview follows more than once.
It also covers Space, Escape and the change between the two views straight after an arrow key, and a design of the user.
The first version of these tests failed in 1 of 40 runs, because timers also run between two simulated keys, and a slow machine passed the 250 ms there.
The tests now use a rest of 1 s, and 120 runs had no failure.
No test was removed.

## 30. The previews build no design before the explorer opens for the first time

| Measure | Before | After |
|---|---|---|
| Lock designs built when the closed explorer loads | 4 | 1 |
| Memory that this load adds to the process | 18.8 MB | 16.7 MB |
| Processor time of this load | 110 ms | 100 ms |
| Designs built at once by the first opening, with `ring` in use | 1 | 1 |
| Designs built at once by the first opening, with `card` in use | 0 | 1 |
| Time that the first opening blocks the window, with `ring` in use | 9 ms | 18 ms |
| The same, with `card` in use | 12 ms | 11 ms |

The numbers for `ring` are the median of 5 offscreen runs of each version in turn, and the two opening times for `card` are the median of 3.
The memory was lower in every pair.
The time ranges overlap, with openings from 9 to 90 ms before and from 8 to 38 ms after, so the times are not proof of a gain or a loss.

The preview panel, the side panel and the full preview each built the first design of the list when the shell started.
The opening then selects the design in use, so these three designs were thrown away unless the first design was in use.
`SelectedLockHost.qml` now stays empty until the first opening.
The preview that shows then builds the design in use at once, and the two hidden ones follow after the rest of 250 ms from change 29.

With `card` in use, which is the first design and the default, the first opening now does work that the start of the shell did before.

The fourth design belongs to `snapshotWindow`, and it stays.
A new boot picture is taken about 1 s after the request, and a text effect that started only then is not finished in that picture.

`tests/selected-previews.test.cjs` has two new tests, one for each view.
They fail when a preview builds a design while the explorer was never opened, also after a change of the design in use.
They also fail when the opening builds more than one design at once, or when a hidden preview does not follow once.
Three deliberate regressions each failed both tests: previews that start full, an opening that is announced before the selection, and hidden previews that do not follow.
No test was removed.

## 31. The keyboard test of the lock designs waits for the keyboard

| Measure | Before | After |
|---|---|---|
| Failures in 160 runs, 60 at a time | 1 | 0 |

The test gave each design 60 ms to take the keyboard, and it failed once in `make test` on a machine with a load of 65.
It now waits until the design has the keyboard, at most 6 s.
The part that makes sure that a design does not take the keyboard still looks after 60 ms.

## 32. A search keeps the previews that stay on screen

| Measure, for the word `clock` typed at 4 letters per second | Before | After |
|---|---|---|
| Lock designs built in the list of the side panel | 33 | 9 |
| Lock designs built in the grid of the full explorer | 44 | 13 |
| Processor time while typing, side panel | 265 ms | 140 ms |
| Processor time while typing, full explorer | 393 ms | 313 ms |
| Time in which the 5 letters block the window in total, side panel | 357 ms | 206 ms |
| The same, full explorer | 212 ms | 113 ms |
| Processor time until 2.5 s after the last letter, full explorer | 1102 ms | 1053 ms |
| Tests of the previews in the two lists | 0 | 6 |

The numbers are the median of 5 offscreen runs of each version in turn, on a machine with a load from 50 to 80.
The times are about 2 to 3 times higher there than on a quieter machine, and their ranges overlap.
The last time in the table is within the noise, because the animations of the previews cause most of it.
The counts of builds are the proof.
On a quieter machine the old version built 33 and 45 designs in every run, and the new version 9 and 13.

Each letter gave the two lists a new array, and Qt then threw all rows away and built them again.
Most designs that were on screen also match the longer word, so the same lock designs were built again for each letter.
The lists now get a `ScriptModel` of Quickshell, which compares the designs by their `id`.
A row whose design still matches stays, with its preview.
The same holds for a star that is added or removed and for a change of the user's own designs.

Two things look different to a sharp eye.
A preview that stays no longer goes blank for a moment after each letter, and its animation goes on and does not start again.

A list with such a model keeps its scroll position, and the lists went to the top after each change.
They still do, because they now ask for it.
The position, the selected design and all rows on screen were compared between the two versions after 33 steps in both views, and nothing differed.
In the side panel the list can now start at a position other than 0.
The wheel, the scroll bar and the order of the previews now count from that start.

`tests/list-previews.test.cjs` fails when a letter builds a design that was already on screen.
It also covers the start at the top, all previews on screen and the wheel after 8 kinds of change, and the new name of a design that keeps its place.
The two search tests fail on the old version, and the other four pass on both.
Five deliberate regressions each failed a test: no return to the top (in both lists), no gap above the grid, and a wheel and a preview order that count from 0.
A separate check gave such a model 1500 random lists, also with the same `id` twice, and every list came out right.
No test was removed.

## 33. Two tests of the preview pictures no longer fail on a busy machine

| Measure | Before | After |
|---|---|---|
| Failures in 144 test runs, 48 at a time, at a load of about 180 | 11 | 0 |

One of them failed in `make test` during the work on change 32.
The version before change 32 failed 8 of 144 runs, so that change did not cause it.

The tests make the timers of a preview short.
The picture was due after 60 ms, and the preview came to rest after 600 ms.
When the machine stood still for that long, the preview rested before its picture was taken, and then no picture came.
The tests now let a preview rest after 2 s.
In the product these times are 1.2 s and 6 s, and they did not change.

## 34. The designer keeps the pieces that a step does not change

| Measure, for a layout with 43 pieces | Before | After |
|---|---|---|
| Pieces built when a label is added | 44 | 1 |
| Pieces built when a piece is copied | 45 | 1 |
| Pieces built when a piece goes to the front | 45 | 0 |
| Pieces built when a piece is removed | 44 | 0 |
| Pieces built when that removal is undone | 45 | 1 |
| Time that the window is blocked by adding a label | 29 ms | 8 ms |
| The same, for a copy | 32 ms | 10 ms |
| The same, for a piece to the front | 25 ms | 7 ms |
| The same, for a removal | 23 ms | 7 ms |
| The same, for an undo | 25 ms | 6 ms |

The times are the median of 5 offscreen runs of each version, at a load of about 110, and their ranges do not overlap.

The canvas got a new array for each step, and Qt then built all pieces again.
It now gets a `ScriptModel` of Quickshell, which keeps a piece that is still in the list.
Undo and redo made a new object for each piece, and they now update the pieces that the two layouts share.

A text effect played again after each such step, and it still does, because the canvas asks for it.
Three things look different to a sharp eye.
A text effect keeps its last frame until the new one starts, a video background plays on, and a piece with custom QML keeps its state.

`tests/designer-view.test.cjs` fails when a step builds a piece that is not new.
It walks through 15 steps and compares the order, the settings and the places of all pieces with a canvas that is built from the saved layout.
It also fails when a text effect does not play exactly once after a step.
Six deliberate regressions each failed a test.
No test was removed.

## 35. A lock design starts its text effect once, not twice

| Measure | Before | After |
|---|---|---|
| Starts of `ttfx` when a design with one text effect shows, for 22 designs | 2 | 1 |
| The same, for `cipher`, which has two text effects | 4 | 2 |
| Starts of `ttfx` for each text effect when the screen wakes | 1 | 1 |

The test of change 34 exposed this.
A text effect started when its window became visible, and again when it was complete, which stopped the first process at once.
Both now ask for the same start, and it happens once.
The processor time of the extra start was not measured.

`tests/ttfx-text.test.cjs` counts the starts for `cipher`, `vhs` and `forge`, and it fails on the old version.
In the last 192 runs of the two test files, 12 at a time, the new tests had no failure.
An older test failed once there, at a load of about 170, because a tap in a large drawing took 117 ms and the limit is 100 ms.
At 40 runs at a time and a load above 250, probes reached their limit of 30 s, which is an overload of the machine.
No test was removed.

## 36. The preview build counts no longer depend on the speed of the machine

| Measure | Before | After |
|---|---|---|
| Failures of the full preview test with the shell busy for 1.1 s after each arrow key, in 5 runs | 5 | 0 |
| Time of each of the 7 older tests of the file, run alone at a load of about 50 | 1.5 to 2.8 s | 0.5 to 1.2 s |

The full preview test of change 29 counted a build of the hidden side preview in 2 of 50 runs at a load of 57 to 195.
Its probe made the rest of a hidden preview 1 s, and assumed that the keys of one step come faster than that.
QtTest handles the waiting events after every key, and on that machine the designs between two keys took over a second to build, so the rest ended inside the step.

The probe now decides when the user rests.
In the tests the rest of a hidden preview lasts an hour, and a step that waits for the hidden previews ends their rest first, as 250 ms without a new selection does in the product.
No test waits for a rest of 1 s any more, so each test takes less time.
The full preview test also runs with the shell busy for 1.1 s after each arrow key, which costs 2.2 s of processor time.
With the rest of 1 s, that run fails every time.
The product did not change.
No test was removed.

## Open measurements

- The full explorer opens on the wrong design when some designs are in use, and this is a defect, not a speed cost.
  With `analog` in use, it selected `cinema`.
  `open` in `Explorer.qml` looks up the place of the design in the list of all designs, but the Styling tab shows a shorter list without the animated and seasonal ones.
  A repair changes what the user sees, so this run leaves it to the owner.
- A fingerprint, camera or security key check can hang inside Quickshell like the password check in change 25, and nothing starts it again.
  The password still opens the lock then.
  The cause is in the process that Quickshell starts for the check, which stops in a lock wait, and it was not found, because a debugger may not attach on this machine.
- A lock design shows fast, and this leaves nothing to win.
  In one process, the first design took 40 ms from the lock to its second frame, and each of the other built-in designs without a clip took about 12 ms, the median of 5 offscreen runs.
- The service starts `readlink` every 5 s to see a new wallpaper, and this is not worth a change.
  One look costs about 0.6 ms of processor time with the started process included, which is about 0.01% of one core.
- `install.sh` puts its entry at the top level of the menu file.
  Omarchy also accepts a file with all entries inside `"items"`, and then ignores the top level, so the entry does not show there.
- The first page of the grid leaves previews empty on a tall screen, and this is a defect, not a speed cost.
  At 2560 x 1440 and 3840 x 2160 without scaling, rows 5 and lower had no live preview 14 s after the explorer opened.
  `gridTopRow` in `Explorer.qml` is -1 at the top, because the grid starts 4 pixels above its first row, and `thumbSlots` stops at five rows.
  A repair changes what the user sees, so this run leaves it to the owner.
- The bottom of the Animation tab still uses about 73% of one core while the `statusline` preview plays its effect, and 16% after that.
  Two thirds of what remains in a paint is the drawing of 254 pieces and the decoding of the changed rows.
  A trial drew each glyph from a stored outline (`PathText`) and halved the drawing time.
  It is not used, because `PathText` moves a glyph by the top of its ink, and Qt gives no exact value for that, so the picture was not identical.
- In the font `Noto Serif` at 22 pixels, the `beams` effect leaves faint traces in 18 of 40 frames, before and after change 19.
  The cause is not known, and fonts with letters of one width did not show it.
- The closed explorer holds 88 MB after a visit to the Styling tab and 149 MB after the Animation tab, where it holds 36 MB before the first visit.
  Seven visits in a row did not make it grow further, so this is not a leak.
  A trial that unloaded the previews and dropped their pictures 1 s after the explorer closed gave the same numbers, also when the allocator returned free memory at once.
  The trial did not count the objects that stayed, so what holds this memory is not known.
- A hidden lock design uses at most 0.7% of one core, measured for all built-in designs in a window that was shown and then hidden.
- Processor use of the other animated lock designs, measured 9 to 13 s after the lock, as a share of one core.
  `rain` 10% and `panel` 4%, measured again after change 13 on a quieter machine.
  In `rain` the cost is the full-screen canvas: without any text it still takes 9.7%, where it takes 10.3% with text.
  Its trails fade over the full screen, so a smaller canvas would change the picture.
  `seismograph` takes 12% with a full chart after change 15.
  All other designs use less than 4%.
- `make test` uses about 32 s of processor time.
  The offscreen windows of the QML tests, `qmllint` and `shellcheck` take most of it.
- `Explorer.qml` builds a complete hidden lock design for `snapshotWindow` at load, with a cost that the noise hides, see change 30.
- The first clip design that is shown blocks the explorer once for 130 to 250 ms.
  Blocker: this time is the start of the FFmpeg backend inside Qt.
  In an empty QML file the first `VideoOutput` took 132, 172 and 222 ms, and each later player took 0 ms.
  Qt starts the backend on the main thread, and an earlier start wakes the second graphics card of a hybrid laptop, which the comment in `designs/VideoWallpaper.qml` forbids.
- `ExplorerStrings.js` builds the lookup tables of all 11 languages when the explorer loads, and one is enough.
  A trial that builds only the language in use saved about 4 ms, which is less than 5% of the load.
