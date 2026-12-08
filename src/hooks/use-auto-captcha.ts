import { CaptchaHandle } from "@/components/auth/captcha";
import { warnLog } from "@/lib/logger";
import { useCallback, useMemo, useRef, useState } from "react";

/**
 * Manages auto-solving Turnstile captcha state, reset helper, and `<Captcha />` props.
 */
export function useAutoCaptcha() {
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [isCaptchaSolving, setIsCaptchaSolving] = useState(true);
  const captchaRef = useRef<CaptchaHandle>(null);

  const resetCaptcha = useCallback(() => {
    captchaRef.current?.reset();
    setCaptchaToken(null);
    setIsCaptchaSolving(true);
  }, []);

  const onVerify = useCallback((token: string) => {
    setCaptchaToken(token);
    setIsCaptchaSolving(false);
  }, []);

  const onError = useCallback(() => {
    setCaptchaToken(null);
    setIsCaptchaSolving(true);
    warnLog("Captcha failed to load, retrying...");
  }, []);

  const captchaProps = useMemo(
    () => ({
      ref: captchaRef,
      onVerify,
      onError,
      onExpire: resetCaptcha,
    }),
    [onVerify, onError, resetCaptcha]
  );

  return {
    captchaToken,
    isCaptchaSolving,
    resetCaptcha,
    captchaProps,
  };
}
