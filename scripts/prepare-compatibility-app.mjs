import fs from 'node:fs';
import path from 'node:path';

const readOptionalFile = (filePath) => {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
};

const options = new Map();
for (let index = 2; index < process.argv.length; index += 2) {
  const name = process.argv[index];
  const value = process.argv[index + 1];
  if (!name?.startsWith('--') || value === undefined) {
    throw new Error('Compatibility app arguments must be --name value pairs');
  }
  options.set(name.slice(2), value);
}

const required = ['app', 'tarball', 'react-native', 'react', 'architecture'];
for (const name of required) {
  if (!options.get(name)) {
    throw new Error(`Missing --${name}`);
  }
}

const appDirectory = path.resolve(options.get('app'));
const tarball = path.resolve(options.get('tarball'));
const reactNativeVersion = options.get('react-native');
const reactNativeMinor = Number(reactNativeVersion.split('.')[1]);
const reactVersion = options.get('react');
const architecture = options.get('architecture');
const includeNativeTests = options.get('native-tests') === 'true';
const useAgp9Fixture = options.get('agp9') === 'true';
const gradleDistributions = new Map([
  ['0.76.9', '8.11.1-all'],
  ['0.77.3', '8.11.1-all'],
  ['0.78.3', '8.12-all'],
  ['0.79.7', '8.13-bin'],
  ['0.80.3', '8.14.1-bin'],
]);

if (!['legacy', 'new'].includes(architecture)) {
  throw new Error('--architecture must be legacy or new');
}
if (!fs.existsSync(tarball)) {
  throw new Error(`Package tarball does not exist: ${tarball}`);
}

const packagePath = path.join(appDirectory, 'package.json');
const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
packageJson.packageManager = 'yarn@4.18.0';
packageJson.dependencies = {
  ...packageJson.dependencies,
  '@azizuysal/wallet-kit': `file:${tarball}`,
  'react': reactVersion,
  'react-native': reactNativeVersion,
};
packageJson.devDependencies = {
  ...packageJson.devDependencies,
  '@react-native-community/cli': '20.2.0',
  '@react-native/babel-preset': reactNativeVersion,
  '@react-native/metro-config': reactNativeVersion,
  '@react-native/typescript-config': reactNativeVersion,
  'react-native-test-app': '5.4.16',
};
delete packageJson.devDependencies['react-native-builder-bob'];
if (reactNativeMinor >= 89) {
  packageJson.devDependencies['@react-native-community/cli'] = '21.1.2';
  packageJson.devDependencies['@react-native/community-cli-plugin'] =
    reactNativeVersion;
}
if (useAgp9Fixture) {
  delete packageJson.dependencies['react-native-safe-area-context'];
  delete packageJson.devDependencies['react-native-fs'];
  delete packageJson.devDependencies['react-native-test-app'];
  packageJson.devDependencies['@react-native-community/cli-platform-android'] =
    '20.2.0';
}
fs.writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

fs.writeFileSync(
  path.join(appDirectory, '.yarnrc.yml'),
  [
    'enableGlobalCache: false',
    'enableScripts: true',
    'nodeLinker: node-modules',
    'npmMinimalAgeGate: 0',
    'packageExtensions:',
    '  babel-plugin-transform-flow-enums@0.0.2:',
    '    peerDependencies:',
    "      '@babel/core': ^7.0.0-0",
    '',
  ].join('\n')
);

fs.writeFileSync(
  path.join(appDirectory, 'react-native.config.js'),
  `const path = require('path');
const { configureProjects } = require('react-native-test-app');

module.exports = {
  project: configureProjects({
    android: { sourceDir: 'android' },
    ios: { sourceDir: 'ios' },
  }),
  dependencies: {
    '@azizuysal/wallet-kit': {
      root: path.join(
        __dirname,
        'node_modules',
        '@azizuysal',
        'wallet-kit'
      ),
      platforms: {
        android: {},
        ios: {},
      },
    },
  },
};
`
);

const gradlePropertiesPath = path.join(
  appDirectory,
  'android',
  'gradle.properties'
);
let properties = readOptionalFile(gradlePropertiesPath);
if (properties !== undefined) {
  const useNewArchitecture = architecture === 'new' || reactNativeMinor >= 82;
  const setting = `newArchEnabled=${useNewArchitecture}`;
  properties = /^newArchEnabled=.*$/m.test(properties)
    ? properties.replace(/^newArchEnabled=.*$/m, setting)
    : `${properties.trimEnd()}\n${setting}\n`;
  fs.writeFileSync(gradlePropertiesPath, properties);
}

const gradleWrapperPropertiesPath = path.join(
  appDirectory,
  'android',
  'gradle',
  'wrapper',
  'gradle-wrapper.properties'
);
const gradleDistribution = gradleDistributions.get(reactNativeVersion);
const wrapperProperties = readOptionalFile(gradleWrapperPropertiesPath);
if (gradleDistribution && wrapperProperties !== undefined) {
  const distributionUrl = `distributionUrl=https\\://services.gradle.org/distributions/gradle-${gradleDistribution}.zip`;
  if (!/^distributionUrl=.*$/m.test(wrapperProperties)) {
    throw new Error('Gradle wrapper properties has no distributionUrl');
  }
  fs.writeFileSync(
    gradleWrapperPropertiesPath,
    wrapperProperties.replace(/^distributionUrl=.*$/m, distributionUrl)
  );
}

const podfilePath = path.join(appDirectory, 'ios', 'Podfile');
if (includeNativeTests) {
  fs.writeFileSync(
    podfilePath,
    `ws_dir = Pathname.new(__dir__)
ws_dir = ws_dir.parent until
  File.exist?("#{ws_dir}/node_modules/react-native-test-app/test_app.rb") ||
  ws_dir.expand_path.to_s == '/'
require "#{ws_dir}/node_modules/react-native-test-app/test_app.rb"

workspace 'WalletKitExample.xcworkspace'

use_test_app! :hermes_enabled => true,
              :fabric_enabled => ENV.fetch('RCT_NEW_ARCH_ENABLED', '1') != '0' do |targets|
  targets.tests do
    pod 'wallet-kit',
        :path => '../node_modules/@azizuysal/wallet-kit',
        :testspecs => ['Tests']
  end
end
`
  );
}

if (useAgp9Fixture) {
  fs.cpSync(new URL('./fixtures/agp9/', import.meta.url), appDirectory, {
    recursive: true,
  });
  fs.copyFileSync(
    new URL('../android/gradlew', import.meta.url),
    path.join(appDirectory, 'android', 'gradlew')
  );
  fs.chmodSync(path.join(appDirectory, 'android', 'gradlew'), 0o755);
  fs.copyFileSync(
    new URL('../android/gradle/wrapper/gradle-wrapper.jar', import.meta.url),
    path.join(
      appDirectory,
      'android',
      'gradle',
      'wrapper',
      'gradle-wrapper.jar'
    )
  );
}

console.log(
  `Prepared RN ${reactNativeVersion} / React ${reactVersion} / ${architecture} consumer app`
);
