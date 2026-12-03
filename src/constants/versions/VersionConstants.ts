// Filled in from package.json when the bundle is built. Unbuilt code (tests) reports 0.0.0-dev,
// which beats reporting a wrong version.
declare const __CRYPTOFORT_VERSION__: string | undefined;
export const VERSION =
  typeof __CRYPTOFORT_VERSION__ === 'string' ? __CRYPTOFORT_VERSION__ : '0.0.0-dev';
