# Lock Screen Explorer

This plugin provides lock screens for Omarchy 4. Use the explorer to preview and switch between them,
or the designer to build your own. Unlock with your password, a FIDO2 security key, a fingerprint or your face.
Colors and fonts follow your Omarchy theme.

This repo is my own copy of the code, based on [SirJul1337's Lock Screen Explorer plugin](https://github.com/SirJul1337/omarchy-lock-explorer).

![The explorer browsing designs and opening a full screen preview](media/explorer.gif)

## Install

```sh
omarchy plugin add https://github.com/iframeskills/omarchy-lock-explorer.git --enable
omarchy-shell lock explore
```

`extras/doctor.sh` suggests the upstream address (SirJul1337's repository) when the plugin is missing. Use the address above to get this copy.

The designs are listed in `Designs.js` and shown in the explorer. Press `?` in the explorer for its keys;
every setting has its help line under it in Settings; the `omarchy-shell lock` commands are the functions in `ServiceIpc.qml`.

## Install details

The shell loads this service a moment before it unloads the stock one, and the `lock` IPC target
moves over once the stock one is gone, within a few seconds. If `omarchy-shell lock explore`
still answers `Function not found` after that, run `omarchy restart shell`.

This replaces the built-in `omarchy.lock` service (the manifest has `clonedFrom: omarchy.lock`
so the shell swaps them and everything that locks the screen keeps working). To go back to the
stock lock screen, see [Remove](#remove): Omarchy does not always switch its own one back on.

## Usage

Nothing is added to the app launcher or the Omarchy menu on install: a plugin cannot run anything
when it is installed, so it is a choice you make once, with "Omarchy menu" in Settings or by hand
(`--remove` takes both entries out again):

```sh
~/.config/omarchy/plugins/io.github.sirjul1337.lock-explorer/extras/install.sh
omarchy-shell lock setMenuEntry on   # or off
```

The bar icon is a choice for the same reason (*Bar icon* under System in Settings).

The selected design, the avatar, the unlock animation and the boot screen setting are saved on
the plugin entry in `~/.config/omarchy/shell.json`, with a copy in
`~/.config/omarchy/lock-explorer.json`. Omarchy drops a plugin's entry when the plugin is
removed, so the copy is what brings every setting back after removing and adding the plugin
again. Delete that file too if you want to start over from the defaults.

### Face unlock

With face unlock set up (`pam_facelock`, the `omarchy-lock-face` PAM config with a model
enrolled), the default *Face unlock starts* is **On wake**: it scans when the display comes back
on, not when you lock the screen while sitting in front of it, so locking cannot recognise you and
let you straight back in. The camera is only used behind a lock screen that is actually on: when
the display blanks the scan stops and the camera is released, and a result from a scan the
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
cost a PIN retry, so nothing retries on its own. After three PIN attempts in one lock the screen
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
screen and nothing else, so the keys that switched it on never end up in the password.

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
normally stays the stock Omarchy one no matter which design you pick. Designs with a boot twin
under `plymouth/` (the ones marked `boot: true` in `Designs.js`: Terminal, Storm, Eyes and River)
can style it too. Press `B` in the explorer and pick "Match lock screen" to keep it in sync with
your lock design, pick a specific design to pin it, or "Untouched" to restore the stock one.

The boot screen fails safe: a broken theme drops Plymouth to its plain text prompt, and the
boot itself is never touched.

Applying generates a Plymouth theme from your current Omarchy theme colors and ships it as a
systemd-stub initrd addon on the EFI partition (`omarchy_linux*.efi.extra.d/`, one per
installed kernel), which the boot stub layers over the boot image: one small file write, no
initramfs rebuild. Colors are baked into the addon at apply time, so re-apply after switching
Omarchy theme (the explorer offers this automatically). "Untouched" deletes the addon and the
stock screen is back. Snapshot boot entries never see the addon, so rollbacks always show the
stock theme. Systems that don't boot Omarchy's UKI keep the old bake-and-rebuild path
automatically.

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
there, so a design made on one screen still looks right on another.

## Your own designs

Press `C` on a design in the explorer to copy it to `~/.config/omarchy/lock-designs/` and open
the editor, or drop `.qml` files in that folder yourself. Keep the
`import "../plugins/io.github.sirjul1337.lock-explorer/designs"` line, that is where
`DesignBase`, `PasswordField`, `LockInput`, `Wallpaper` and `Avatar` come from.

A design is QML code, and it runs inside the shell and on the lock screen: it sees what you type
into the password field and can run programs as you. Treat a design file from someone else like a
script from someone else, and read it before you drop it in. What a design cannot do is end the
lock: only a correct password, fingerprint, face or security key does that.

To add a design to the plugin itself, copy one of the files in `designs/`, add it to
`Designs.js`, run `omarchy restart shell`.

A clip design's first frame holds while locked and the video plays through as the unlock, so a
clip that ends on your wallpaper looks best. "Unlock video ends as your wallpaper" in Settings
makes any clip end seamlessly by setting the clip's last frame as the session background
(`omarchy-theme-bg-set`) when the video hands the screen back.

## Remove

```sh
omarchy plugin remove --yes io.github.sirjul1337.lock-explorer
omarchy plugin enable omarchy.lock
```

The second line matters. Omarchy switches its own lock screen off while this plugin is enabled,
and after disabling or removing the plugin it can leave it off: it says "Restored omarchy.lock"
and still nothing answers `omarchy-shell lock`, so nothing locks the screen. `omarchy plugin
enable omarchy.lock` brings the built-in one back; the same goes for `omarchy plugin disable`.

`omarchy plugin remove` keeps a backup of the plugin as `.io.github.sirjul1337.lock-explorer.bak.*`
inside `~/.config/omarchy/plugins/`. Delete it or move it elsewhere before installing the plugin
again, or the shell may load the old copy instead of the new one. Your own designs in
`~/.config/omarchy/lock-designs/` are left alone, delete that folder if you want them gone.
The optional launcher entry from `extras/install.sh` can be removed with `extras/install.sh --remove`.

## Troubleshooting

Start with the check that ships with the plugin. It looks at the install, prints the fix next to
anything wrong, and works even when the explorer will not open. If you open an issue, paste its
output into it.

```sh
bash ~/.config/omarchy/plugins/io.github.sirjul1337.lock-explorer/extras/doctor.sh
```

A broken design can never lock you out: if the selected design fails to load (a custom design
with a typo, say), the lock screen falls back to Classic, and if even that fails a plain
built-in password field takes over, so the password always works. If the whole shell ever
misbehaves, switch to a console with Ctrl+Alt+F3, log in, and run `omarchy restart shell` (or
`omarchy plugin remove io.github.sirjul1337.lock-explorer`).

## Dependencies

The video features (the clip designs Storm, Eyes and River and your own, the Motion design and
the unlock clip) need `qt6-multimedia`, which stock Omarchy does not install. Without it they
are disabled and everything else works; `omarchy-shell lock status` shows `"multimedia": false`.
Install it with:

```sh
omarchy pkg add qt6-multimedia && omarchy restart shell
```

Stock Omarchy also ships Qt without a WebP decoder, so `.webp` wallpapers need `qt6-imageformats`.

Beyond that, nothing outside Omarchy 4 itself, except the Weather design, which runs `curl` to
fetch `https://wttr.in` (the same service and location file as the Omarchy weather widget). No
other design makes network requests. The plugin reads `~/.config/omarchy/shell.json` and writes
only its own entry in it, plus files you create yourself under `~/.config/omarchy/lock-designs/`.
Avatar images are read where they are, nothing is copied.

Setting a boot screen uses tools Omarchy already ships (`magick`, `fc-match`, `pkexec`, `cpio`
and binutils' `objcopy`/`objdump` for the addon) and writes one file,
`/boot/EFI/Linux/omarchy_linux.efi.extra.d/omarchy-lock-explorer.addon.efi`, plus the
applied-state marker `~/.local/state/omarchy/lock-explorer-boot`. On systems without Omarchy's
UKI boot the legacy path bakes the theme into `/usr/share/plymouth/themes/omarchy-boot/` with
`plymouth-set-default-theme` and an initramfs rebuild instead. Behind the password prompt, root
takes the theme as one archive, accepts only PNG images, the theme's script and its own name
marker, writes the `.plymouth` file itself (always the `script` plugin) and builds the addon
itself; nothing runs as root without asking. The optional `extras/boot-vm-test.sh` and
`extras/addon-vm-test.sh` need the QEMU packages listed above and never touch the host.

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
