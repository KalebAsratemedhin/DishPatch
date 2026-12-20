export interface RuntimeConfig {
  /** Base URL of the API gateway. */
  apiUrl: string;
}

let pending: Promise<RuntimeConfig> | undefined;

/** Loads /runtime-config once and shares the result; retries on the next call if it failed. */
export function getRuntimeConfig(): Promise<RuntimeConfig> {
  pending ??= fetch('/runtime-config')
    .then((res) => {
      if (!res.ok) throw new Error(`runtime-config responded ${res.status}`);
      return res.json() as Promise<RuntimeConfig>;
    })
    .catch((err: unknown) => {
      pending = undefined;
      throw err;
    });
  return pending;
}
