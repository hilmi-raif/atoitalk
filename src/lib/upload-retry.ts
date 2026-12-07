import { getHttpStatus, retryAfterMs } from "@/lib/retry";

export const MAX_UPLOAD_RETRIES = 2;
export const CAPTCHA_RETRY_DELAY_MS = 1200;

export class RetryableUploadStartError extends Error {
  constructor(readonly cause: unknown) {
    super("Could not start upload");
    this.name = "RetryableUploadStartError";
  }
}

export function uploadStartRetryDelay(error: RetryableUploadStartError, attempt: number) {
  return Math.max(
    (getHttpStatus(error.cause) === 429 ? 2000 : 800) * attempt,
    retryAfterMs(error.cause)
  );
}
