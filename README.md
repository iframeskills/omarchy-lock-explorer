# Lock Screen Explorer

This plugin provides lock screens for Omarchy 4. Use the explorer to preview and switch between them,
or the designer to build your own. Unlock with your password, a FIDO2 security key, a fingerprint or your face.
Colors and fonts follow your Omarchy theme.

This repo is my own copy of the code, based on [SirJul1337's Lock Screen Explorer plugin](https://github.com/SirJul1337/omarchy-lock-explorer).

![The explorer browsing designs and opening a full screen preview](media/explorer.gif)

- **Designs** from minimal to animated, typing-reactive, drawn by Omarchy's own ttfx, and video clips that play as you unlock
- **Security key, fingerprint and face unlock** next to the password
- **A visual designer** for your own layouts, or write the QML yourself
- **Unlock animations** that fade, zoom or rise the lock screen away
- **A matching boot screen** for the disk decryption prompt
- **Multi-monitor aware**, with a clock-only screen on the others, and a 12-hour clock option
- **In your language**, with reduce motion, a larger size and wallpaper blur and dim for every design
- **Search and favorites** in the explorer, and a built-in check for anything missing from an install

## Install

```sh
omarchy plugin add https://github.com/iframeskills/omarchy-lock-explorer.git --enable
omarchy-shell lock explore
```

`extras/doctor.sh` suggests the upstream address (SirJul1337's repository) when the plugin is missing. Use the address above to get this copy.

Show off the one you ended up with, or one you built, in [Show your lock screen](https://github.com/SirJul1337/omarchy-lock-explorer/discussions/32).

On a new install `omarchy-shell lock explore` opens the side panel, which starts with a short tour:
finish or skip it, then press `O` for the full explorer, where `?` lists every key. Every setting
has its help line under it in Settings.

## Designs

Examples; `Designs.js` is the full list (it also has Ticket, Marquee and Meridian, which have
no picture here).

<table>
<tr><td align="center"><img src="media/designs/card.jpg" width="200" alt="Greeting Card"><br><sub>Greeting Card</sub></td><td align="center"><img src="media/designs/classic.jpg" width="200" alt="Classic"><br><sub>Classic</sub></td><td align="center"><img src="media/designs/editorial.jpg" width="200" alt="Editorial"><br><sub>Editorial</sub></td><td align="center"><img src="media/designs/zen.jpg" width="200" alt="Zen"><br><sub>Zen</sub></td></tr>
<tr><td align="center"><img src="media/designs/split.jpg" width="200" alt="Split"><br><sub>Split</sub></td><td align="center"><img src="media/designs/terminal.jpg" width="200" alt="Terminal"><br><sub>Terminal</sub></td><td align="center"><img src="media/designs/ring.jpg" width="200" alt="Ring"><br><sub>Ring</sub></td><td align="center"><img src="media/designs/poster.jpg" width="200" alt="Poster"><br><sub>Poster</sub></td></tr>
<tr><td align="center"><img src="media/designs/dock.jpg" width="200" alt="Dock"><br><sub>Dock</sub></td><td align="center"><img src="media/designs/aurora.jpg" width="200" alt="Aurora"><br><sub>Aurora</sub></td><td align="center"><img src="media/designs/analog.jpg" width="200" alt="Analog"><br><sub>Analog</sub></td><td align="center"><img src="media/designs/flip.jpg" width="200" alt="Flip"><br><sub>Flip</sub></td></tr>
<tr><td align="center"><img src="media/designs/island.jpg" width="200" alt="Island"><br><sub>Island</sub></td><td align="center"><img src="media/designs/cinema.jpg" width="200" alt="Cinema"><br><sub>Cinema</sub></td><td align="center"><img src="media/designs/sheet.jpg" width="200" alt="Sheet"><br><sub>Sheet</sub></td><td align="center"><img src="media/designs/neon.jpg" width="200" alt="Neon"><br><sub>Neon</sub></td></tr>
<tr><td align="center"><img src="media/designs/calendar.jpg" width="200" alt="Calendar"><br><sub>Calendar</sub></td><td align="center"><img src="media/designs/frame.jpg" width="200" alt="Frame"><br><sub>Frame</sub></td><td align="center"><img src="media/designs/dayline.jpg" width="200" alt="Dayline"><br><sub>Dayline</sub></td><td align="center"><img src="media/designs/profile.jpg" width="200" alt="Profile"><br><sub>Profile</sub></td></tr>
<tr><td align="center"><img src="media/designs/weather.jpg" width="200" alt="Weather"><br><sub>Weather</sub></td><td align="center"><img src="media/designs/music.jpg" width="200" alt="Music"><br><sub>Music</sub></td><td align="center"><img src="media/designs/system.jpg" width="200" alt="System"><br><sub>System</sub></td><td align="center"><img src="media/designs/rain.jpg" width="200" alt="Rain"><br><sub>Rain</sub></td></tr>
<tr><td align="center"><img src="media/designs/motion.jpg" width="200" alt="Motion"><br><sub>Motion</sub></td><td align="center"><img src="media/designs/pond.jpg" width="200" alt="Pond"><br><sub>Pond</sub></td><td align="center"><img src="media/designs/constellation.jpg" width="200" alt="Constellation"><br><sub>Constellation</sub></td><td align="center"><img src="media/designs/sparks.jpg" width="200" alt="Sparks"><br><sub>Sparks</sub></td></tr>
<tr><td align="center"><img src="media/designs/storm.jpg" width="200" alt="Storm"><br><sub>Storm</sub></td><td align="center"><img src="media/designs/eyes.jpg" width="200" alt="Eyes"><br><sub>Eyes</sub></td><td align="center"><img src="media/designs/river.jpg" width="200" alt="River"><br><sub>River</sub></td></tr>
<tr><td align="center"><img src="media/designs/cipher.jpg" width="200" alt="Cipher"><br><sub>Cipher</sub></td><td align="center"><img src="media/designs/ember.jpg" width="200" alt="Ember"><br><sub>Ember</sub></td><td align="center"><img src="media/designs/synthwave.jpg" width="200" alt="Synthwave"><br><sub>Synthwave</sub></td><td align="center"><img src="media/designs/etch.jpg" width="200" alt="Etch"><br><sub>Etch</sub></td></tr>
<tr><td align="center"><img src="media/designs/bounce.jpg" width="200" alt="Bounce"><br><sub>Bounce</sub></td><td align="center"><img src="media/designs/digital.jpg" width="200" alt="Digital"><br><sub>Digital</sub></td><td align="center"><img src="media/designs/spotlight.jpg" width="200" alt="Spotlight"><br><sub>Spotlight</sub></td><td align="center"><img src="media/designs/fireworks.jpg" width="200" alt="Fireworks"><br><sub>Fireworks</sub></td></tr>
<tr><td align="center"><img src="media/designs/vhs.jpg" width="200" alt="VHS"><br><sub>VHS</sub></td><td align="center"><img src="media/designs/horizon.jpg" width="200" alt="Event Horizon"><br><sub>Event Horizon</sub></td><td align="center"><img src="media/designs/orbit.jpg" width="200" alt="Orbit"><br><sub>Orbit</sub></td><td align="center"><img src="media/designs/screensaver.jpg" width="200" alt="Screensaver"><br><sub>Screensaver</sub></td></tr>
<tr><td align="center"><img src="media/designs/forge.jpg" width="200" alt="Forge"><br><sub>Forge</sub></td><td align="center"><img src="media/designs/mainframe.jpg" width="200" alt="Mainframe"><br><sub>Mainframe</sub></td><td align="center"><img src="media/designs/beacon.jpg" width="200" alt="Beacon"><br><sub>Beacon</sub></td><td align="center"><img src="media/designs/supernova.jpg" width="200" alt="Supernova"><br><sub>Supernova</sub></td></tr>
<tr><td align="center"><img src="media/designs/binary.jpg" width="200" alt="Binary"><br><sub>Binary</sub></td><td align="center"><img src="media/designs/tracking.jpg" width="200" alt="Tracking"><br><sub>Tracking</sub></td><td align="center"><img src="media/designs/login.jpg" width="200" alt="Login"><br><sub>Login</sub></td><td align="center"><img src="media/designs/keycode.jpg" width="200" alt="Keycode"><br><sub>Keycode</sub></td></tr>
<tr><td align="center"><img src="media/designs/core.jpg" width="200" alt="Core"><br><sub>Core</sub></td><td align="center"><img src="media/designs/panel.jpg" width="200" alt="Panel"><br><sub>Panel</sub></td><td align="center"><img src="media/designs/statusline.jpg" width="200" alt="Statusline"><br><sub>Statusline</sub></td><td align="center"><img src="media/designs/blueprint.jpg" width="200" alt="Blueprint"><br><sub>Blueprint</sub></td></tr>
<tr><td align="center"><img src="media/designs/ghosts.jpg" width="200" alt="Ghosts"><br><sub>Ghosts</sub></td><td align="center"><img src="media/designs/cobweb.jpg" width="200" alt="Cobweb"><br><sub>Cobweb</sub></td><td align="center"><img src="media/designs/receipt.jpg" width="200" alt="Receipt"><br><sub>Receipt</sub></td><td align="center"><img src="media/designs/metro.jpg" width="200" alt="Metro"><br><sub>Metro</sub></td></tr>
<tr><td align="center"><img src="media/designs/seismograph.jpg" width="200" alt="Seismograph"><br><sub>Seismograph</sub></td></tr>
</table>

Cipher through Statusline are drawn by `ttfx`, the terminal text effects Omarchy ships.
Ghosts and Cobweb are seasonal: they keep their own colors instead of the theme's.

## Install details

The shell loads this service a moment before it unloads the stock one, and the `lock` IPC target
moves over once the stock one is gone, within a few seconds. If `omarchy-shell lock explore`
still answers `Function not found` after that, run `omarchy restart shell`.

This replaces the built-in `omarchy.lock` service (the manifest has `clonedFrom: omarchy.lock`
so the shell swaps them and everything that locks the screen keeps working). To go back to the
stock lock screen, see [Remove](#remove): Omarchy does not always switch its own one back on.

## Usage

The app launcher and Omarchy menu entries are a choice you make once ("Omarchy menu" in Settings,
or `extras/install.sh`, `--remove` to undo): a plugin cannot run anything when it is installed, so
nothing is added on install. The bar icon is different: the first start adds it to the bar by
itself, and *Bar icon* under System in Settings takes it off again.

Optional keybinding for `~/.config/hypr/bindings.lua`:

```lua
o.bind("SUPER + SHIFT + L", "Lock screen explorer", "omarchy-shell lock explore")
```

The settings are saved on the plugin entry in `~/.config/omarchy/shell.json`, with a copy in
`~/.config/omarchy/lock-explorer.json`. Omarchy drops a plugin's entry when the plugin is
removed, so the copy is what brings every setting back after removing and adding the plugin
again. Delete that file too if you want to start over from the defaults.

### Commands

A reference for the main ones; the full set is the functions in `ServiceIpc.qml`.

```sh
omarchy-shell lock explorePanel          # the side panel, regardless of the Opens as setting
omarchy-shell lock exploreFull           # the full explorer
omarchy-shell lock openAs
omarchy-shell lock setOpenAs panel       # or full: what `explore` opens first
omarchy-shell lock barIcon
omarchy-shell lock setBarIcon on         # the lock in the bar, or off
omarchy-shell lock designs
omarchy-shell lock design
omarchy-shell lock setDesign zen
omarchy-shell lock setDesignForAll zen        # for every theme, forgetting the per-theme picks
omarchy-shell lock previewDesign split   # you can type in the preview
omarchy-shell lock previewFail           # show the failure state in the preview
omarchy-shell lock hidePreview
omarchy-shell lock monitors
omarchy-shell lock setInputMonitor DP-1  # or "all"
omarchy-shell lock avatar
omarchy-shell lock pickAvatar            # the file dialog, same as A in the explorer
omarchy-shell lock setAvatar ~/me.png
omarchy-shell lock clearAvatar           # back to the initial
omarchy-shell lock resetAvatar           # back to whatever is found automatically
omarchy-shell lock unlockAnimation
omarchy-shell lock setUnlockAnimation fade   # none (default), fade, zoom or rise
omarchy-shell lock setUnlockDuration 600     # milliseconds, 0-2000, 400 by default
omarchy-shell lock previewUnlock             # play it on an open preview
omarchy-shell lock clockFormat
omarchy-shell lock setClockFormat 12   # or 24
omarchy-shell lock menuEntry
omarchy-shell lock setMenuEntry on     # launcher + Omarchy menu entries, or off
omarchy-shell lock boot
omarchy-shell lock setBoot follow            # stock, follow, or a design id with a twin
omarchy-shell lock followTheme
omarchy-shell lock setFollowTheme on         # remember a design per theme and switch with it
omarchy-shell lock rotateDesigns
omarchy-shell lock setRotateDesigns lock     # off, lock or day: the favorites take turns
omarchy-shell lock ownerMessage
omarchy-shell lock setOwnerMessage "If found, call +45 ..."   # empty clears it
```

### Face unlock

With face unlock set up (`pam_facelock`, the `omarchy-lock-face` PAM config with a model
enrolled), the default *Face unlock starts* is **On wake**: it scans when the display comes back
on, not when you lock the screen while sitting in front of it, so locking cannot recognise you and
let you straight back in. Activity on a screen that stayed lit can still start a scan. The camera
is only used behind a lock screen that is actually on: when the display blanks the scan stops and the camera is released, and a result from a scan the
blanking cut short is ignored.

### Security key

A security key works once you have enrolled one with the Omarchy menu (Setup > Security > Fido2)
and run `bash extras/setup-fido2.sh`. That script writes `/etc/pam.d/omarchy-lock-fido2`, the only
part of this that needs root. `bash extras/setup-fido2.sh --remove` takes the PAM file out again.
Turning the key off in Settings leaves your PAM setup and your enrolled key alone, so the key
still works for sudo, polkit and anything else that uses it.

The key gets its own PAM service on purpose. A `pam_u2f.so` line in `omarchy-lock-password` would
send every mistyped password to the key as a PIN attempt, and a key locks itself out after eight
of those. So the password field is inert while pam_u2f is actually waiting for a touch, and
nothing you type then can reach the key. Press Enter to ask for another go: a failed attempt can
cost a PIN retry, so a submitted PIN is never retried on its own (a touch-only round can restart).
Tab goes back from the key to the password. After three PIN attempts in one lock the screen
stops offering the key and asks for the password: the key itself refuses further PINs at that
point until it is replugged, and the rest of its retries are not the lock screen's to spend.

A credential made without PIN verification unlocks the screen for whoever is holding the key,
the same as it does for sudo today. If the key travels in the same bag as the laptop, enroll it
with a PIN.

### Unlocking and the display

Hyprland paints black under the lock screen, which is why the plain wallpaper is drawn behind the
unlock animation's fade: the desktop comes back on the same background instead of through a dark
flash. With `misc:session_lock_xray = true` the compositor keeps drawing the desktop under the
lock screen instead, and the fade goes straight into it. The lock screen is held for the
duration of the animation, so keep it short.

While the display is blanked the password field is inert: a key press or the pointer wakes the
screen and nothing else, so the keys that switched it on never end up in the password. Input stays
blocked for a moment after the wake (*Ignore keys after waking for* in Settings).

For an HDMI setup that fails to wake after DPMS, you can instead keep displays powered
**only while HDMI is present**. Add `"keepDisplaysOnWithHdmi": true` to this plugin's
entry in `~/.config/omarchy/shell.json`:

```json
{"id": "io.github.sirjul1337.lock-explorer", "keepDisplaysOnWithHdmi": true}
```

This defaults off and uses more monitor power. While an `HDMI-A-*` screen is present, the blank
timer turns off only the keyboard backlight; all displays stay powered and the lock remains active.
It avoids a display-sleep trigger; it does not fix driver hotplug faults or prevent explicit
system suspend, and it follows Hyprland's visible HDMI screen names, not USB dock presence.
`omarchy-shell lock status` reports the effective policy as `displayBlankingSuppressed`.

Some monitors disconnect when they go to sleep, and with no output left the shell can
crash while the screen is locked. The lock always comes back after a crash like that. If
the shell went down with the display off, it keeps the displays on for the rest of the
login instead of blanking again, so it happens at most once. The shell log then shows
`blank-crashed: keeping displays on for this login`. Logging out or rebooting resets it.
On a monitor that does this every time, pick **Never** under *Blank the display after*.

## Boot screen (drive decryption)

The screen that asks for your disk passphrase at first boot is Plymouth, not the shell, so it
normally stays the stock Omarchy one no matter which design you pick. Designs with a boot twin under `plymouth/` (the ones marked
`boot: true` in `Designs.js`: Terminal, Storm, Eyes and River) can style it too. Press `B` in the explorer, choose "Follow my lock screen",
a specific design or "Untouched" (the stock screen), then press **Apply**: choosing alone leaves
the old theme on disk.

Applying generates a Plymouth theme from your current Omarchy theme colors. Colors are baked in at
apply time, so re-apply after switching Omarchy theme (the explorer offers this automatically).
Snapshot boot entries never see the addon, so rollbacks always show the stock theme. A broken
theme drops Plymouth to its plain text prompt.

Applying and restoring run as root through `pkexec` and change system files: per-kernel initrd
addons on the EFI partition, the system Plymouth theme and its systemd override, possibly Limine
colors. Applying on a system without Omarchy's UKI kernel image or addon stub, and restoring, can
also rebuild the initramfs. See `plymouth/install-root.sh` for exactly what.

The twins are honest ports, not screenshots. Clocks and live data can't come along (Plymouth has
no clock and boots before the network), which is why not every design has a twin.

You can try a twin without touching your boot:

```sh
extras/boot-vm-test.sh "$(plymouth/apply.sh terminal --stage-only)"
```

boots your real kernel and initramfs in QEMU against a throwaway encrypted disk (passphrase:
`omarchy`). Needs `qemu-system-x86`, `edk2-ovmf` and `qemu-ui-gtk`.

## The designer

The designer saves an ordinary design into `~/.config/omarchy/lock-designs/`, so it appears under
Custom next to everything else. The layout itself sits on a single comment line at the top of
the file, and that line is what the designer reads when you open the design again. **Edit the
code by hand and the next save from the designer overwrites it**, so pick one: "Edit code" in the
designer toolbar moves a design over to the code editor for good.

Every piece holds on to a corner, an edge or the middle of the screen and keeps its distance from
there, so a design made on one screen still looks right on another. `D` in the explorer (or
"+ New design" in the sidebar) opens it; `N` starts a code design from `extras/lock-designs/MyDesign.qml`.

## Your own designs

Press `C` on a built-in design in the explorer to copy it to `~/.config/omarchy/lock-designs/` and
open the editor (on a design of your own it edits that file in place), or drop `.qml` files in
that folder yourself. Keep the
`import "../plugins/io.github.sirjul1337.lock-explorer/designs"` line, that is where
`DesignBase`, `PasswordField`, `LockInput`, `Wallpaper` and `Avatar` come from.

A design is QML code, and it runs inside the shell and on the lock screen: it sees what you type
into the password field and can run programs as you. Treat a design file from someone else like a
script from someone else, and read it before you drop it in. What a design cannot do is end the
lock: only a correct password, fingerprint, face or security key does that.

Designs render their clock through `lock.clock("HH:mm")`, not `Qt.formatTime`, so the 12-hour
setting reaches them. `lock.tr("Press Enter to unlock")` gives translated text and
`lock.date("dddd d MMMM")` a date in the lock screen's language; the lock screen's strings are in
`designs/StringsData.js`, the explorer's in `explorer-strings/`. A design gets its state
(`passwordText`, `failureMessage`, `now`, `userName` and more) from `DesignBase`; use
`PasswordField` or `LockInput` for the input and `Avatar { lock: lock }` for the profile picture.
A design that draws its own field should honour the Password field settings by reading
`lock.showLayoutBadge`, `lock.showCapsBadge`, `lock.allowPasswordToggle` and `lock.showAuthIcons`
(declared in `designs/DesignBase.qml`). A new explorer language is a file in `explorer-strings/`
plus an entry in `ExplorerStrings.js`.
The designer's Custom QML piece sees the same `lock` object.

To add a design to the plugin itself, copy one of the files in `designs/`, add it to
`Designs.js`, run `omarchy restart shell`.

A clip design's first frame holds while locked and the video plays through as the unlock, so a
clip that ends on your wallpaper looks best.

## Remove

Remove the optional launcher entry first, while the script still exists, then the plugin:

```sh
~/.config/omarchy/plugins/io.github.sirjul1337.lock-explorer/extras/install.sh --remove
omarchy plugin remove --yes io.github.sirjul1337.lock-explorer
omarchy plugin enable omarchy.lock
```

The last line matters. Omarchy switches its own lock screen off while this plugin is enabled,
and after disabling or removing the plugin it can leave it off: it says "Restored omarchy.lock"
and still nothing answers `omarchy-shell lock`, so nothing locks the screen. `omarchy plugin
enable omarchy.lock` brings the built-in one back; the same goes for `omarchy plugin disable`.

`omarchy plugin remove` keeps a backup of the plugin as `.io.github.sirjul1337.lock-explorer.bak.*`
inside `~/.config/omarchy/plugins/`. Delete it or move it elsewhere before installing the plugin
again, or the shell may load the old copy instead of the new one. Your own designs in
`~/.config/omarchy/lock-designs/` are left alone, delete that folder if you want them gone.

## Troubleshooting

Start with the check that ships with the plugin. It looks at the install, prints the fix next to
anything wrong, and works even when the explorer will not open. `doctor.sh --fix` also moves a
second copy of the plugin out of the plugins folder (nothing is deleted) and switches Omarchy's own
lock back on when neither is. If you open an issue, paste its output into it.

```sh
bash ~/.config/omarchy/plugins/io.github.sirjul1337.lock-explorer/extras/doctor.sh
```

A broken design can never lock you out: if the selected design fails to load (a custom design
with a typo, say), the lock screen falls back to Classic, and if even that fails a plain
built-in password field takes over, so the password always works. If the whole shell ever
misbehaves, switch to a console with Ctrl+Alt+F3, log in, and run `omarchy restart shell`. To drop the plugin, follow [Remove](#remove) in full, including its last line.

## Dependencies

The video features (the clip designs Storm, Eyes and River and your own, the Motion design and
the unlock clip) need `qt6-multimedia`, which stock Omarchy does not install. Without it they
are disabled and everything else works; `omarchy-shell lock status` shows `"multimedia": false`.
Install it with:

```sh
omarchy pkg add qt6-multimedia && omarchy restart shell
```

Stock Omarchy also ships Qt without a WebP decoder, so `.webp` wallpapers need `qt6-imageformats`.

Beyond that, nothing outside Omarchy 4 itself, except the Weather design and the designer's Weather piece, which run `curl` to
fetch `https://wttr.in` with the location from Omarchy's weather settings. The plugin reads
`~/.config/omarchy/shell.json` and writes its own entry in it, its settings backup, your designs,
clips and components under `~/.config/omarchy/`, and the bar layout when it adds the bar icon.
Avatar images are read where they are, nothing is copied.

Setting a boot screen uses tools Omarchy already ships (`magick`, `fc-match`, `pkexec`, `cpio`
and binutils' `objcopy`/`objdump`); what it writes is in `plymouth/install-root.sh`. Behind the
password prompt, root takes the theme as one archive, accepts only PNG images, the theme's script
and its own name marker, writes the `.plymouth` file itself (always the `script` plugin) and builds
the addon itself. The optional `extras/boot-vm-test.sh` and `extras/addon-vm-test.sh` need the QEMU
packages listed above and never touch the host.

## Credits

The unlock clips that ship with the clip designs, Storm, Eyes and River, were made by
[@yamzeight](https://x.com/yamzeight) on X and are included with his permission. Credit is
also shown on the cards in the explorer.

## License

MIT, see [LICENSE](LICENSE). The code is based on SirJul1337's plugin, and the license keeps its authors. `Service.qml` is based on the built-in `omarchy.lock` plugin from Omarchy (MIT).

## Development

```sh
omarchy plugin validate ~/.config/omarchy/plugins/io.github.sirjul1337.lock-explorer
qmllint -I "$OMARCHY_PATH/shell" ~/.config/omarchy/plugins/io.github.sirjul1337.lock-explorer/{*.qml,designs/*.qml}
omarchy restart shell
```

On Omarchy 4.0.3 and later the explorer, editor and designer do not get the service object
from the host (it is an authentication service, kept private). `Service.qml` publishes a
facade of itself through `Bridge.js` instead, with the settings, design state and actions the
UI needs and none of the PAM state. Anything new the UI reads off `service` has to be added to
that facade in `ServiceExplorerBridge.qml`; `extras/test-service-api.py` fails when something is missing.

Every script that writes a file of the user's (design copies, imported clips, boot previews,
the launcher and menu entries) goes through `extras/safe-paths.sh`: the target must sit under
`$HOME` behind a chain of real, user-owned directories (a symlink anywhere in it stops the
script), and a file is replaced by writing a temporary next to it and renaming it into place.
Use `safe_dir` and `put_file` from there rather than `mkdir -p`, `cp` or `>` when adding one.

Every text field is a `TypedInput` (`designs/TypedInput.qml`), a `TextInput` that stays read-only
and types through its own key handler. A writable `TextInput` subscribes to the clipboard, and on
Qt up to 6.12.0 that makes the shell read the whole clipboard offer, unbounded and on its main
thread, whenever any program changes the clipboard (QTBUG-149610); a read-only one does not. The
cost is that the fields take no paste and no input-method composition: type into them, or compose
elsewhere. The two code editors, the design source editor and the designer's snippet box, are a
`TypedEdit` (`designs/TypedEdit.qml`) for the same reason: an editable `TextEdit` reads the whole
clipboard on Ctrl+V, Shift+Insert, a middle click or a drop. Paste a larger snippet by opening the
file in your own editor (Ctrl+O in the source editor). Use `TypedInput` or `TypedEdit` for any new
field rather than `TextInput`, `TextEdit` or a Controls `TextField`; `tests/editable-fields.test.cjs`
fails on any editable text field.
