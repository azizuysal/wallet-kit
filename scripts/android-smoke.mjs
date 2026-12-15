import { execFileSync } from 'node:child_process';

const remoteUiPath = '/sdcard/wallet-kit.xml';

const runAdb = (arguments_) =>
  execFileSync('adb', arguments_, {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

const delay = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

const dumpUi = () => {
  runAdb(['shell', 'uiautomator', 'dump', remoteUiPath]);
  return runAdb(['exec-out', 'cat', remoteUiPath]);
};

const tapCenter = ([, left, top, right, bottom]) => {
  const x = Math.round((Number(left) + Number(right)) / 2);
  const y = Math.round((Number(top) + Number(bottom)) / 2);
  runAdb(['shell', 'input', 'tap', String(x), String(y)]);
};

const waitForUi = async (description, predicate, timeout = 60_000) => {
  const deadline = Date.now() + timeout;
  let lastError;
  let lastXml;

  while (Date.now() < deadline) {
    try {
      const xml = dumpUi();
      const launcherWait =
        xml.includes(`text="Quickstep isn't responding"`) &&
        xml.match(
          /resource-id="android:id\/aerr_wait"[^>]*package="android"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/
        );
      if (launcherWait) {
        tapCenter(launcherWait);
      } else if (predicate(xml)) {
        return xml;
      }
      lastXml = xml;
      lastError = new Error(`UI does not yet contain ${description}`);
    } catch (error) {
      lastError = error;
    }
    await delay(2_000);
  }

  console.error(`Last UI dump:\n${lastXml ?? 'none captured'}`);
  console.error(`Crash log:\n${runAdb(['logcat', '-d', '-b', 'crash'])}`);
  console.error(
    `Recent warnings and errors:\n${runAdb(['logcat', '-d', '-t', '500', '*:W'])}`
  );

  throw new Error(
    `Timed out waiting for ${description}: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`
  );
};

const before = await waitForUi(
  'the rendered Wallet Kit example',
  (xml) =>
    xml.includes('text="Wallet Kit Example"') &&
    /text="Can Add Passes: (YES|NO)"/.test(xml) &&
    xml.includes('text="Invalid Input Rejected: YES"') &&
    xml.includes('content-desc="Add To Google Wallet"')
);

const buttonBounds = before.match(
  /content-desc="Add To Google Wallet"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/
);
if (!buttonBounds) {
  throw new Error('Could not determine the native wallet button bounds');
}

tapCenter(buttonBounds);

await waitForUi(
  'the button press result',
  (xml) => xml.includes('text="Error"'),
  30_000
);

console.log('Android packed-consumer smoke test passed');
