import api from "@/lib/axios";
import { getHttpStatus, retryAfterMs, shouldRetryRequest, waitForRetry } from "@/lib/retry";
import { MAX_UPLOAD_RETRIES, RetryableUploadStartError } from "@/lib/upload-retry";
import type {
  ApiResponse,
  Media,
  MediaUsage,
  UploadMediaRequest,
  UploadMediaResponse,
} from "@/types";

interface UploadDirectMediaOptions {
  usage: MediaUsage;
  captchaToken: string;
  signal?: AbortSignal;
}

const STAGE_RETRY_DELAY_MS = 400;
const stageDelay = (attempt: number, error: unknown) =>
  Math.max(STAGE_RETRY_DELAY_MS * (attempt + 1), retryAfterMs(error));

function isCaptchaRejection(error: unknown) {
  const status = getHttpStatus(error);
  if (status !== 400 && status !== 403) return false;
  const data = (error as { response?: { data?: { error?: unknown } } }).response?.data;
  const message = data?.error;
  return (
    typeof message === "string" &&
    /\b(captcha|turnstile)\b/i.test(message) &&
    /\b(invalid|expired|duplicate|verification failed)\b/i.test(message)
  );
}

export const mediaService = {
  async uploadDirectMedia(file: File, options: UploadDirectMediaOptions): Promise<Media> {
    const body: UploadMediaRequest = {
      usage: options.usage,
      original_name: file.name,
      file_size: file.size,
      mime_type: file.type || "application/octet-stream",
      captcha_token: options.captchaToken,
    };

    const config = { signal: options.signal, suppressRateLimitToast: true };
    const uploadResponse = await api
      .post<ApiResponse<UploadMediaResponse>>("/api/media/upload", body, config)
      .catch((error: unknown) => {
        if (!options.signal?.aborted && (shouldRetryRequest(error) || isCaptchaRejection(error))) {
          throw new RetryableUploadStartError(error);
        }
        throw error;
      });
    const upload = uploadResponse.data.data;

    for (let attempt = 0; ; attempt++) {
      try {
        const storageResponse = await fetch(upload.upload_url, {
          method: upload.upload_method,
          headers: upload.upload_headers,
          body: file,
          signal: options.signal,
        });

        if (storageResponse.ok) break;

        const message =
          `Storage upload failed: ${storageResponse.status} ${storageResponse.statusText}`.trim();
        throw Object.assign(new Error(message), {
          response: {
            status: storageResponse.status,
            headers: { "retry-after": storageResponse.headers?.get("Retry-After") },
          },
        });
      } catch (error) {
        if (
          options.signal?.aborted ||
          !shouldRetryRequest(error) ||
          attempt >= MAX_UPLOAD_RETRIES
        ) {
          throw error;
        }
        await waitForRetry(stageDelay(attempt, error), options.signal);
      }
    }

    for (let attempt = 0; ; attempt++) {
      try {
        const completeResponse = await api.post<ApiResponse<Media>>(
          `/api/media/${upload.media.id}/complete`,
          undefined,
          config
        );
        return completeResponse.data.data;
      } catch (error) {
        if (
          options.signal?.aborted ||
          !shouldRetryRequest(error) ||
          attempt >= MAX_UPLOAD_RETRIES
        ) {
          throw error;
        }
        await waitForRetry(stageDelay(attempt, error), options.signal);
      }
    }
  },

  async uploadMedia(file: File, captchaToken: string, signal?: AbortSignal): Promise<Media> {
    return mediaService.uploadDirectMedia(file, {
      usage: "message_attachment",
      captchaToken,
      signal,
    });
  },

  async refreshMediaUrl(mediaId: string): Promise<string> {
    const response = await api.get<ApiResponse<{ url: string }>>(`/api/media/${mediaId}/url`);
    return response.data.data.url;
  },
};

export default mediaService;
