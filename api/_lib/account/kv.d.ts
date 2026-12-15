/** See kv.js. Only what the app's tests use is declared. */
export interface AccountKv {
  dump(): [string, unknown][];
}
export function memoryKv(options?: { now?: () => number }): AccountKv;
