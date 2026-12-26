export function data(env?: Record<string, string | undefined>, scriptDir?: string): string;
export function installedCopy(
  env?: Record<string, string | undefined>,
  scriptDir?: string,
): string | null;
export function readJson<T = unknown>(path: string): T | null;
export function writeJson(path: string, value: unknown, options?: { mode?: number }): void;
export function pidAlive(pid?: number | null): boolean;
export function sleep(ms: number): void;
export type LockOptions = { wait?: number; stale?: "age" | "dead" };
export function lock(guard: string, options?: LockOptions): (() => void) | null;
export function update<T = unknown>(
  file: string,
  change: (value: T | null) => T | null | undefined,
  options?: LockOptions & { force?: boolean; guard?: string },
): boolean;
