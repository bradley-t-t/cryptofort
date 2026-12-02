// Replaced at bundle time from package.json. Running from source (tests) leaves
// it undeclared, and a build that reports a version it is not is worse than one
// that says it does not know.
declare const __CRYPTOFORT_VERSION__: string | undefined;
export const VERSION =
  typeof __CRYPTOFORT_VERSION__ === 'string' ? __CRYPTOFORT_VERSION__ : '0.0.0-dev';
