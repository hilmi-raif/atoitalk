import type { CaptchaHandle } from "@/components/auth/captcha";
import { waitForRetry } from "@/lib/retry";
import {
  CAPTCHA_RETRY_DELAY_MS,
  MAX_UPLOAD_RETRIES,
  RetryableUploadStartError,
  uploadStartRetryDelay,
} from "@/lib/upload-retry";
import { mediaService } from "@/services/media.service";
import { useEffect, useRef } from "react";

export function useAvatarUpload(open: boolean, usage: "user_avatar" | "group_avatar") {
  const captchaRef = useRef<CaptchaHandle>(null);
  const challengeRef = useRef<{
    verify: (token: string) => void;
    fail: () => void;
  } | null>(null);
  const uploadRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    return () => {
      if (!uploadRef.current) return;
      uploadRef.current.abort();
      uploadRef.current = null;
      captchaRef.current?.reset();
    };
  }, [open]);

  const solveCaptcha = (signal: AbortSignal) =>
    new Promise<string>((resolve, reject) => {
      signal.throwIfAborted();

      const clearChallenge = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        challengeRef.current = null;
      };
      const onAbort = () => {
        clearChallenge();
        reject(signal.reason);
      };
      const fail = (message: string) => {
        clearChallenge();
        reject(new Error(message));
      };
      const timer = setTimeout(() => fail("Captcha verification timed out"), 30_000);
      challengeRef.current = {
        verify: (token) => {
          clearChallenge();
          resolve(token);
        },
        fail: () => fail("Captcha verification failed"),
      };
      signal.addEventListener("abort", onAbort, { once: true });
      captchaRef.current?.execute();
    });

  const uploadAvatar = async (file: File) => {
    if (!open || uploadRef.current) return null;
    const controller = new AbortController();
    const { signal } = controller;
    uploadRef.current = controller;

    try {
      for (let attempt = 0; ; attempt++) {
        let captchaToken: string;
        try {
          captchaToken = await solveCaptcha(signal);
        } catch (error) {
          if (signal.aborted || attempt >= MAX_UPLOAD_RETRIES) throw error;
          await waitForRetry(CAPTCHA_RETRY_DELAY_MS, signal);
          continue;
        }

        signal.throwIfAborted();
        try {
          const media = await mediaService.uploadDirectMedia(file, { usage, captchaToken, signal });
          return signal.aborted ? null : media;
        } catch (error) {
          if (
            signal.aborted ||
            !(error instanceof RetryableUploadStartError) ||
            attempt >= MAX_UPLOAD_RETRIES
          ) {
            throw error;
          }
          await waitForRetry(uploadStartRetryDelay(error, attempt + 1), signal);
        }
      }
    } catch (error) {
      if (signal.aborted) return null;
      throw error;
    } finally {
      if (uploadRef.current === controller) {
        uploadRef.current = null;
        captchaRef.current?.reset();
      }
    }
  };

  return {
    captchaRef,
    uploadAvatar,
    handleCaptchaVerify: (token: string) => challengeRef.current?.verify(token),
    handleCaptchaError: () => challengeRef.current?.fail(),
  };
}
