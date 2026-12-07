import { CaptchaHandle } from "@/components/auth/captcha";
import { debugLog, errorLog } from "@/lib/logger";
import { toast } from "@/lib/toast";
import {
  CAPTCHA_RETRY_DELAY_MS,
  MAX_UPLOAD_RETRIES,
  RetryableUploadStartError,
  uploadStartRetryDelay,
} from "@/lib/upload-retry";
import { Media, MediaUsage } from "@/types";
import React, { useEffect, useRef, useState } from "react";

interface UseChatUploadProps {
  uploadMedia: (variables: {
    file: File;
    usage: MediaUsage;
    captchaToken: string;
    signal?: AbortSignal;
  }) => Promise<Media>;
  setAttachments: React.Dispatch<React.SetStateAction<Media[]>>;
  attachments: Media[];
}

const getFileKey = (file: File) => `${file.name}-${file.size}-${file.lastModified}`;

const matchesFile = (a: File, b: File) =>
  a === b || (a.name === b.name && a.size === b.size && a.lastModified === b.lastModified);

export function useChatUpload({ uploadMedia, setAttachments, attachments }: UseChatUploadProps) {
  const [uploadingFiles, setUploadingFiles] = useState<File[]>([]);
  const [isSolvingCaptcha, setIsSolvingCaptcha] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [batchTotal, setBatchTotal] = useState(0);
  const [isCancelling, setIsCancelling] = useState(false);

  const pendingUploadsRef = useRef<File[]>([]);
  const uploadingKeysRef = useRef<Set<string>>(new Set());
  const abortControllerRef = useRef<AbortController | null>(null);
  const captchaRef = useRef<CaptchaHandle>(null);
  const failedFilesRef = useRef<string[]>([]);
  const retryCountRef = useRef<Map<string, number>>(new Map());
  const captchaRetryCountRef = useRef(0);
  const isProcessingRef = useRef(false);
  const captchaPendingRef = useRef(false);
  const errorToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clearRetryTimer = () => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (errorToastTimerRef.current) {
        clearTimeout(errorToastTimerRef.current);
      }
      clearRetryTimer();
      clearTimeout(cancelTimerRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  const truncateFilename = (name: string, maxLength: number = 20) => {
    if (name.length <= maxLength) return name;
    const extensionIndex = name.lastIndexOf(".");
    const extension = extensionIndex !== -1 ? name.substring(extensionIndex) : "";
    const nameWithoutExt = extensionIndex !== -1 ? name.substring(0, extensionIndex) : name;

    const visibleChars = maxLength - extension.length - 3;
    if (visibleChars <= 0) return name;

    const half = Math.floor(visibleChars / 2);
    return `${nameWithoutExt.substring(0, half)}...${nameWithoutExt.substring(nameWithoutExt.length - half)}${extension}`;
  };

  const formatFileSummary = (names: string[]) => {
    const shown = names.slice(0, 2).map((name) => `"${truncateFilename(name)}"`);
    if (names.length <= 2) return shown.join(", ");
    return `${shown.join(", ")}, +${names.length - 2} more`;
  };

  const scheduleErrorToast = (message: string) => {
    if (errorToastTimerRef.current) {
      clearTimeout(errorToastTimerRef.current);
    }
    errorToastTimerRef.current = setTimeout(() => {
      errorToastTimerRef.current = null;
      toast.error(message);
    }, 0);
  };

  const reportUploadFailures = (names: string[]) => {
    if (names.length === 0) return;
    if (names.length === 1) {
      scheduleErrorToast(`Failed to upload "${truncateFilename(names[0])}"`);
      return;
    }
    scheduleErrorToast(`Failed to upload ${names.length} files (${formatFileSummary(names)})`);
  };

  const executeCaptcha = () => {
    captchaPendingRef.current = true;
    captchaRef.current?.execute();
  };

  const scheduleCaptchaExecute = (delayMs: number) => {
    clearRetryTimer();
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      if (pendingUploadsRef.current.length > 0) {
        executeCaptcha();
      } else {
        setIsRetrying(false);
        setIsSolvingCaptcha(false);
      }
    }, delayMs);
  };

  const handleCaptchaError = (delayMs = CAPTCHA_RETRY_DELAY_MS) => {
    if (!captchaPendingRef.current || isProcessingRef.current) return;
    captchaPendingRef.current = false;

    if (captchaRetryCountRef.current < MAX_UPLOAD_RETRIES) {
      captchaRetryCountRef.current += 1;
      setIsRetrying(true);
      if (delayMs > 0) scheduleCaptchaExecute(delayMs);
      else executeCaptcha();
      return;
    }

    clearRetryTimer();
    setIsRetrying(false);
    setIsSolvingCaptcha(false);
    setBatchTotal(0);
    captchaRetryCountRef.current = 0;

    const failedBatch = [
      ...failedFilesRef.current,
      ...pendingUploadsRef.current.map((file) => file.name),
    ];
    failedFilesRef.current = failedBatch;
    reportUploadFailures(failedBatch);

    pendingUploadsRef.current = [];
    setUploadingFiles([]);
    uploadingKeysRef.current.clear();
    retryCountRef.current.clear();
    abortControllerRef.current = null;
    captchaRef.current?.reset();
  };

  const handleCancelUploads = () => {
    setIsCancelling(true);

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    if (errorToastTimerRef.current) {
      clearTimeout(errorToastTimerRef.current);
      errorToastTimerRef.current = null;
    }
    clearRetryTimer();
    captchaPendingRef.current = false;
    captchaRef.current?.reset();

    pendingUploadsRef.current = [];
    failedFilesRef.current = [];
    retryCountRef.current.clear();
    captchaRetryCountRef.current = 0;
    isProcessingRef.current = false;
    setUploadingFiles([]);
    uploadingKeysRef.current.clear();
    setIsRetrying(false);
    setBatchTotal(0);
    setIsSolvingCaptcha(false);

    clearTimeout(cancelTimerRef.current);
    cancelTimerRef.current = setTimeout(() => {
      setIsCancelling(false);
    }, 1000);
  };

  const processNextFile = async (token: string) => {
    if (!captchaPendingRef.current || isProcessingRef.current || !pendingUploadsRef.current.length)
      return;
    captchaPendingRef.current = false;

    captchaRetryCountRef.current = 0;
    const file = pendingUploadsRef.current[0];
    const remainingFiles = pendingUploadsRef.current.slice(1);
    const key = getFileKey(file);

    pendingUploadsRef.current = remainingFiles;
    isProcessingRef.current = true;
    setIsRetrying((retryCountRef.current.get(key) ?? 0) > 0);

    if (!abortControllerRef.current) {
      abortControllerRef.current = new AbortController();
    }
    const signal = abortControllerRef.current.signal;

    try {
      const media = await uploadMedia({
        file,
        usage: "message_attachment",
        captchaToken: token,
        signal,
      });

      if (!signal.aborted) {
        isProcessingRef.current = false;
        retryCountRef.current.delete(key);
        setAttachments((prev) => [...prev, media]);

        setUploadingFiles((prev) => prev.filter((f) => !matchesFile(f, file)));
        uploadingKeysRef.current.delete(key);
        setIsRetrying(false);

        if (pendingUploadsRef.current.length > 0) {
          executeCaptcha();
        } else {
          abortControllerRef.current = null;
          setBatchTotal(0);
          setIsSolvingCaptcha(false);
        }
      }
    } catch (error) {
      if (signal.aborted) {
        debugLog("Upload aborted for", file.name);
        return;
      }
      isProcessingRef.current = false;

      const attempts = retryCountRef.current.get(key) ?? 0;
      if (error instanceof RetryableUploadStartError && attempts < MAX_UPLOAD_RETRIES) {
        const nextAttempt = attempts + 1;
        retryCountRef.current.set(key, nextAttempt);
        pendingUploadsRef.current = [...pendingUploadsRef.current, file];
        setIsRetrying(true);
        scheduleCaptchaExecute(uploadStartRetryDelay(error, nextAttempt));
        return;
      }

      errorLog("File upload error:", error);
      retryCountRef.current.delete(key);

      setUploadingFiles((prev) => prev.filter((f) => !matchesFile(f, file)));
      uploadingKeysRef.current.delete(key);
      setIsRetrying(false);

      if (pendingUploadsRef.current.length > 0) {
        executeCaptcha();
      } else {
        abortControllerRef.current = null;
        setBatchTotal(0);
        setIsSolvingCaptcha(false);
      }

      failedFilesRef.current = [...failedFilesRef.current, file.name];
      reportUploadFailures(failedFilesRef.current);
    }
  };

  const handleFilesChange = async (newFiles: File[]) => {
    const addedFiles = newFiles.filter((nf) => !uploadingFiles.some((uf) => matchesFile(uf, nf)));

    const notUploadedFiles = addedFiles.filter(
      (nf) => !attachments.some((att) => att.original_name === nf.name && att.file_size === nf.size)
    );

    const trulyNewFiles = notUploadedFiles.filter(
      (nf) => !uploadingKeysRef.current.has(getFileKey(nf))
    );

    const validFiles: File[] = [];
    const oversizedNames: string[] = [];
    const MAX_SIZE = 20 * 1024 * 1024;

    for (const file of trulyNewFiles) {
      if (file.size > MAX_SIZE) {
        uploadingKeysRef.current.add(getFileKey(file));
        oversizedNames.push(file.name);
        continue;
      }
      validFiles.push(file);
    }

    if (oversizedNames.length === 1) {
      scheduleErrorToast(`File "${truncateFilename(oversizedNames[0])}" exceeds 20MB`);
    } else if (oversizedNames.length > 1) {
      scheduleErrorToast(
        `${oversizedNames.length} files exceed 20MB (${formatFileSummary(oversizedNames)})`
      );
    }

    if (validFiles.length === 0) {
      return;
    }

    if (
      pendingUploadsRef.current.length === 0 &&
      !isProcessingRef.current &&
      !retryTimerRef.current
    ) {
      failedFilesRef.current = [];
      retryCountRef.current.clear();
      captchaRetryCountRef.current = 0;
      setBatchTotal(validFiles.length);
    } else {
      setBatchTotal((prev) => prev + validFiles.length);
    }

    validFiles.forEach((f) => {
      uploadingKeysRef.current.add(getFileKey(f));
    });

    setUploadingFiles((prev) => {
      const uniqueNew = validFiles.filter((nf) => !prev.some((uf) => matchesFile(uf, nf)));
      return [...prev, ...uniqueNew];
    });

    pendingUploadsRef.current = [...pendingUploadsRef.current, ...validFiles];
    setIsSolvingCaptcha(true);
    if (!captchaPendingRef.current && !isProcessingRef.current && !retryTimerRef.current) {
      executeCaptcha();
    }
  };

  return {
    uploadingFiles,
    setUploadingFiles,
    isSolvingCaptcha,
    setIsSolvingCaptcha,
    isRetrying,
    batchTotal,
    isCancelling,
    pendingUploadsRef,
    uploadingKeysRef,
    captchaRef,
    handleFilesChange,
    handleCancelUploads,
    handleCaptchaError,
    handleCaptchaExpire: () => handleCaptchaError(0),
    processNextFile,
  };
}
