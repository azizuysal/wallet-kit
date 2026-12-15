const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

it('waits for Quickstep and then taps the native wallet button', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-kit-smoke-'));
  try {
    fs.writeFileSync(
      path.join(directory, 'adb'),
      `#!/bin/sh
case "$*" in
  "exec-out cat "*)
    if test -f pressed; then
      echo '<node text="Error" />'
    elif test -f dismissed; then
      echo '<node text="Wallet Kit Example" /><node text="Can Add Passes: NO" /><node text="Invalid Input Rejected: YES" /><node content-desc="Add To Google Wallet" bounds="[20,40][200,120]" />'
    else
      cat <<'XML'
<node text="Quickstep isn't responding" resource-id="android:id/alertTitle" package="android" />
<node text="Close app" resource-id="android:id/aerr_close" package="android" bounds="[70,1143][1010,1269]" />
<node text="Wait" resource-id="android:id/aerr_wait" package="android" bounds="[70,1269][1010,1395]" />
XML
    fi ;;
  "shell input tap 540 1332") touch dismissed ;;
  "shell input tap 110 80") test -f dismissed && touch pressed ;;
  "shell input tap "*) exit 1 ;;
esac
`,
      { mode: 0o700 }
    );
    const result = spawnSync(
      process.execPath,
      [path.join(__dirname, '..', 'android-smoke.mjs')],
      {
        cwd: directory,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}` },
        encoding: 'utf8',
        timeout: 8000,
      }
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(directory, 'pressed'))).toBe(true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
