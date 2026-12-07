export function getHttpStatus(error: unknown) {
  const requestError = error as { response?: { status?: number }; status?: number } | null;
  return requestError?.response?.status ?? requestError?.status;
}

export function isRequestAbort(error: unknown) {
  const name = (error as { name?: string } | null)?.name;
  return name === "AbortError" || name === "CanceledError" || name === "Aborted";
}

export function isTransientStatus(status?: number) {
  return (
    status === undefined || status === 408 || status === 429 || (status >= 500 && status < 600)
  );
}

export function getRetryAfterMs(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return 0;
  if (/^\d+$/.test(value.trim())) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

export function retryAfterMs(error: unknown) {
  const headers = (error as { response?: { headers?: Record<string, unknown> } } | null)?.response
    ?.headers;
  return getRetryAfterMs(headers?.["retry-after"]);
}

const MAX_RETRY_AFTER_MS = 30_000;

export function shouldRetryRequest(error: unknown) {
  return (
    !isRequestAbort(error) &&
    isTransientStatus(getHttpStatus(error)) &&
    retryAfterMs(error) <= MAX_RETRY_AFTER_MS
  );
}

export function requestRetryDelay(attempt: number, error: unknown) {
  return Math.max(1000 * 2 ** attempt, retryAfterMs(error));
}

export const readRetryOptions = {
  retry: (failureCount: number, error: unknown) => failureCount < 3 && shouldRetryRequest(error),
  retryDelay: requestRetryDelay,
};

export function waitForRetry(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
