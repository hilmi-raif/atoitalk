import { toast } from "@/lib/toast";
import { RetryableUploadStartError } from "@/lib/upload-retry";
import type { Media } from "@/types";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChatUpload } from "../use-chat-upload";

vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/logger", () => ({ debugLog: vi.fn(), errorLog: vi.fn() }));

const media: Media = {
  id: "media-1",
  url: "https://storage.example/file",
  file_name: "stored.txt",
  original_name: "notes.txt",
  mime_type: "text/plain",
  file_size: 5,
};
const file = () => new File(["hello"], "notes.txt", { type: "text/plain", lastModified: 1 });

function setup(initial: Media[] = []) {
  const uploadMedia =
    vi.fn<
      (variables: {
        file: File;
        usage: string;
        captchaToken: string;
        signal?: AbortSignal;
      }) => Promise<Media>
    >();
  const execute = vi.fn();
  const hook = renderHook(() => {
    const [attachments, setAttachments] = useState(initial);
    return { ...useChatUpload({ uploadMedia, attachments, setAttachments }), attachments };
  });
  hook.result.current.captchaRef.current = { execute, reset: vi.fn(), getResponse: () => "token" };
  return { ...hook, uploadMedia, execute };
}

describe("chat upload queue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("queues a file once even when another selection occurs before rendering", async () => {
    const { result, execute } = setup();
    await act(async () => {
      await result.current.handleFilesChange([file()]);
      await result.current.handleFilesChange([file()]);
    });
    expect(result.current.uploadingFiles).toHaveLength(1);
    expect(result.current.isSolvingCaptcha).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("ignores an attachment with the same original name and size", async () => {
    const { result, execute } = setup([media]);
    await act(() => result.current.handleFilesChange([file()]));
    expect(result.current.uploadingFiles).toEqual([]);
    expect(execute).not.toHaveBeenCalled();
  });
  it("ignores a repeated rendered selection but accepts a different modification time", async () => {
    const { result } = setup();
    const first = file();
    await act(() => result.current.handleFilesChange([first]));
    await act(() => result.current.handleFilesChange([file()]));
    expect(result.current.uploadingFiles).toEqual([first]);
    const changed = new File(["hello"], "notes.txt", { lastModified: 2 });
    await act(() => result.current.handleFilesChange([changed]));
    expect(result.current.uploadingFiles).toEqual([first, changed]);
  });
  it.each([false, true])(
    "finishes one upload without removing a different queued file (failed=%s)",
    async (failed) => {
      const { result, uploadMedia } = setup();
      const first = file();
      const second = new File(["other"], "other.txt", { lastModified: 2 });
      if (failed) uploadMedia.mockRejectedValueOnce({ response: { status: 422 } });
      else uploadMedia.mockResolvedValueOnce(media);
      await act(() => result.current.handleFilesChange([first, second]));
      await act(() => result.current.processNextFile("token"));
      expect(result.current.uploadingFiles).toEqual([second]);
      expect(result.current.isSolvingCaptcha).toBe(true);
    }
  );

  it("rejects files over 20 MiB and reports a bounded filename", async () => {
    const large = new File(["x"], "a-very-long-filename-for-an-upload.txt");
    Object.defineProperty(large, "size", { value: 20 * 1024 * 1024 + 1 });
    const { result, uploadMedia } = setup();
    await act(() => result.current.handleFilesChange([large]));
    act(() => vi.runOnlyPendingTimers());
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/^File ".*\.\.\..*\.txt" exceeds 20MB$/)
    );
    expect(result.current.uploadingFiles).toEqual([]);
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("accepts the exact size limit", async () => {
    const boundary = file();
    Object.defineProperty(boundary, "size", { value: 20 * 1024 * 1024 });
    const { result } = setup();
    await act(() => result.current.handleFilesChange([boundary]));
    expect(result.current.uploadingFiles).toEqual([boundary]);
  });

  it.each(["a-long-filename-without-an-extension", "a.filename-extension-that-is-too-long"])(
    "reports a failed upload without losing its filename shape for %s",
    async (name) => {
      const selected = new File(["hello"], name, { lastModified: 1 });
      const { result, uploadMedia } = setup();
      uploadMedia.mockRejectedValue(new Error("storage unavailable"));
      await act(() => result.current.handleFilesChange([selected]));
      await act(() => result.current.processNextFile("token-1"));
      act(() => vi.runOnlyPendingTimers());
      const shown = vi.mocked(toast.error).mock.calls[0][0];
      expect(shown).toBe(
        name.includes(".") ? `Failed to upload "${name}"` : 'Failed to upload "a-long-f...xtension"'
      );
      expect(result.current.uploadingFiles).toEqual([]);
      expect(result.current.isSolvingCaptcha).toBe(false);
    }
  );

  it("cancels queued files before storage starts without requiring a CAPTCHA widget", async () => {
    const { result, uploadMedia } = setup();
    result.current.captchaRef.current = null;
    await act(() => result.current.handleFilesChange([file()]));
    act(() => result.current.handleCancelUploads());
    await act(() => result.current.processNextFile("late-token"));
    expect(result.current.pendingUploadsRef.current).toEqual([]);
    expect(result.current.uploadingFiles).toEqual([]);
    expect(uploadMedia).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.isCancelling).toBe(false);
  });

  it("uploads serially using a fresh CAPTCHA for each file and preserves existing attachments", async () => {
    const first = file();
    const second = new File(["other"], "second.txt");
    const existing = { ...media, id: "existing", original_name: "existing.txt" };
    const secondMedia = { ...media, id: "media-2", original_name: second.name };
    const { result, uploadMedia, execute } = setup([existing]);
    uploadMedia.mockResolvedValueOnce(media).mockResolvedValueOnce(secondMedia);
    await act(() => result.current.handleFilesChange([first, second]));
    await act(() => result.current.processNextFile("captcha-1"));
    expect(result.current.attachments).toEqual([existing, media]);
    expect(result.current.uploadingFiles).toEqual([second]);
    expect(execute).toHaveBeenCalledTimes(2);
    await act(() => result.current.processNextFile("captcha-2"));
    expect(uploadMedia).toHaveBeenNthCalledWith(1, {
      file: first,
      usage: "message_attachment",
      captchaToken: "captcha-1",
      signal: expect.any(AbortSignal),
    });
    expect(uploadMedia).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ file: second, captchaToken: "captcha-2" })
    );
    expect(result.current.attachments).toEqual([existing, media, secondMedia]);
    expect(result.current.uploadingFiles).toEqual([]);
    expect(result.current.isSolvingCaptcha).toBe(false);
  });

  it("continues with the next file after a failed upload", async () => {
    const { result, uploadMedia, execute } = setup();
    const second = new File(["other"], "second.txt");
    uploadMedia.mockRejectedValueOnce({ response: { status: 422 } }).mockResolvedValueOnce(media);
    await act(() => result.current.handleFilesChange([file(), second]));
    await act(() => result.current.processNextFile("token"));
    act(() => vi.runOnlyPendingTimers());
    expect(toast.error).toHaveBeenCalledWith('Failed to upload "notes.txt"');
    expect(result.current.uploadingFiles).toEqual([second]);
    expect(execute).toHaveBeenCalledTimes(2);
    await act(() => result.current.processNextFile("new-token"));
    expect(result.current.attachments).toEqual([media]);
  });

  it("does not start a new upload after storage or completion has exhausted its own retries", async () => {
    const { result, uploadMedia, execute } = setup();
    uploadMedia.mockRejectedValueOnce(new Error("Storage unavailable"));
    await act(() => result.current.handleFilesChange([file()]));
    await act(() => result.current.processNextFile("token"));
    act(() => vi.runOnlyPendingTimers());
    expect(execute).toHaveBeenCalledOnce();
    expect(result.current.uploadingFiles).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('Failed to upload "notes.txt"');
  });

  it("allows retrying a failed file", async () => {
    const { result, uploadMedia } = setup();
    uploadMedia.mockRejectedValueOnce({ response: { status: 422 } }).mockResolvedValueOnce(media);
    await act(() => result.current.handleFilesChange([file()]));
    await act(() => result.current.processNextFile("token"));
    await act(() => result.current.handleFilesChange([file()]));
    expect(result.current.uploadingFiles).toHaveLength(1);
    await act(() => result.current.processNextFile("retry-token"));
    expect(result.current.attachments).toEqual([media]);
  });

  it("automatically retries a transient or 429 failure with a fresh CAPTCHA token before failing", async () => {
    const { result, uploadMedia, execute } = setup();
    uploadMedia
      .mockRejectedValueOnce(new RetryableUploadStartError({ response: { status: 429 } }))
      .mockResolvedValueOnce(media);

    await act(() => result.current.handleFilesChange([file()]));
    await act(() => result.current.processNextFile("token-1"));

    expect(result.current.isRetrying).toBe(true);
    expect(result.current.isSolvingCaptcha).toBe(true);
    expect(result.current.uploadingFiles).toHaveLength(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(2000));
    expect(execute).toHaveBeenCalledTimes(2);

    await act(() => result.current.processNextFile("token-2"));
    expect(result.current.attachments).toEqual([media]);
    expect(result.current.uploadingFiles).toEqual([]);
    expect(result.current.isRetrying).toBe(false);
    expect(result.current.isSolvingCaptcha).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("ignores duplicate CAPTCHA callbacks during a file upload", async () => {
    let finish!: (value: Media) => void;
    const { result, uploadMedia, execute } = setup();
    uploadMedia.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await act(() => result.current.handleFilesChange([file(), new File(["a"], "second.txt")]));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.processNextFile("first-token");
      result.current.handleCaptchaError();
      void result.current.processNextFile("duplicate-token");
      vi.advanceTimersByTime(1200);
    });
    expect(uploadMedia).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledOnce();

    await act(async () => {
      finish(media);
      await pending;
    });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("discards a late success after cancellation and unlocks cancellation state after one second", async () => {
    let finish!: (value: Media) => void;
    const { result, uploadMedia } = setup();
    uploadMedia.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    await act(() => result.current.handleFilesChange([file()]));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.processNextFile("token");
    });
    const signal = uploadMedia.mock.calls[0][0].signal!;
    act(() => result.current.handleCancelUploads());
    expect(signal.aborted).toBe(true);
    expect(result.current.isCancelling).toBe(true);
    expect(result.current.uploadingFiles).toEqual([]);
    await act(async () => {
      finish(media);
      await pending;
    });
    expect(result.current.attachments).toEqual([]);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.isCancelling).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("does not report an aborted request as an upload failure", async () => {
    let reject!: (reason: Error) => void;
    const { result, uploadMedia } = setup();
    uploadMedia.mockImplementation(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        })
    );
    await act(() => result.current.handleFilesChange([file()]));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.processNextFile("token");
    });
    act(() => result.current.handleCancelUploads());
    await act(async () => {
      reject(new Error("aborted"));
      await pending;
    });
    act(() => vi.runOnlyPendingTimers());
    expect(toast.error).not.toHaveBeenCalled();
    expect(result.current.isSolvingCaptcha).toBe(false);
  });

  it("retries transient CAPTCHA errors before clearing pending files and summarizing failures", async () => {
    const { result, execute } = setup();
    await act(() => result.current.handleFilesChange([file(), new File(["x"], "second")]));
    expect(execute).toHaveBeenCalledTimes(1);

    act(() => result.current.handleCaptchaError());
    expect(result.current.isRetrying).toBe(true);
    expect(result.current.isSolvingCaptcha).toBe(true);
    expect(result.current.uploadingFiles).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1200));
    expect(execute).toHaveBeenCalledTimes(2);

    act(() => result.current.handleCaptchaError());
    act(() => vi.advanceTimersByTime(1200));
    expect(execute).toHaveBeenCalledTimes(3);

    act(() => result.current.handleCaptchaError());
    act(() => vi.runOnlyPendingTimers());
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('Failed to upload 2 files ("notes.txt", "second")');
    expect(result.current.uploadingFiles).toEqual([]);
    expect(result.current.isRetrying).toBe(false);
    expect(result.current.isSolvingCaptcha).toBe(false);
    await act(() => result.current.handleFilesChange([file()]));
    expect(result.current.uploadingFiles).toHaveLength(1);
  });

  it("recovers a 4-file batch when CAPTCHA errors transiently mid-batch", async () => {
    const files = ["one.png", "two.png", "three.png", "four.png"].map(
      (name, index) => new File([String(index)], name, { lastModified: index + 1 })
    );
    const { result, uploadMedia, execute } = setup();
    uploadMedia.mockImplementation(async ({ file: target }) => ({
      ...media,
      id: target.name,
      original_name: target.name,
    }));

    await act(() => result.current.handleFilesChange(files));
    await act(() => result.current.processNextFile("t1"));
    await act(() => result.current.processNextFile("t2"));

    act(() => result.current.handleCaptchaError());
    expect(result.current.uploadingFiles).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1200));
    expect(execute).toHaveBeenCalledTimes(4);

    await act(() => result.current.processNextFile("t3"));
    await act(() => result.current.processNextFile("t4"));
    act(() => vi.runOnlyPendingTimers());

    expect(result.current.attachments).toHaveLength(4);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("reports all failed files in a 4-file batch when 2 succeed and 2 fail permanently", async () => {
    const first = new File(["1"], "one.png", { lastModified: 1 });
    const second = new File(["2"], "two.png", { lastModified: 2 });
    const third = new File(["3"], "three.png", { lastModified: 3 });
    const fourth = new File(["4"], "four.png", { lastModified: 4 });
    const { result, uploadMedia } = setup();

    uploadMedia
      .mockResolvedValueOnce({ ...media, id: "m1", original_name: "one.png" })
      .mockResolvedValueOnce({ ...media, id: "m2", original_name: "two.png" })
      .mockRejectedValueOnce({ response: { status: 422 } })
      .mockRejectedValueOnce({ response: { status: 422 } });

    await act(() => result.current.handleFilesChange([first, second, third, fourth]));
    await act(() => result.current.processNextFile("t1"));
    await act(() => result.current.processNextFile("t2"));
    await act(() => result.current.processNextFile("t3"));
    await act(() => result.current.processNextFile("t4"));
    act(() => vi.runOnlyPendingTimers());

    expect(result.current.attachments).toHaveLength(2);
    expect(toast.error).toHaveBeenLastCalledWith(
      'Failed to upload 2 files ("three.png", "four.png")'
    );
  });

  it("summarizes multiple oversized files and resets batch failures on the next selection", async () => {
    const big1 = new File(["x"], "big-1.png", { lastModified: 1 });
    const big2 = new File(["x"], "big-2.png", { lastModified: 2 });
    const big3 = new File(["x"], "big-3.png", { lastModified: 3 });
    [big1, big2, big3].forEach((item) =>
      Object.defineProperty(item, "size", { value: 20 * 1024 * 1024 + 1 })
    );

    const { result, uploadMedia } = setup();
    await act(() => result.current.handleFilesChange([big1, big2, big3]));
    act(() => vi.runOnlyPendingTimers());
    expect(toast.error).toHaveBeenCalledWith(
      '3 files exceed 20MB ("big-1.png", "big-2.png", +1 more)'
    );

    vi.mocked(toast.error).mockClear();
    uploadMedia
      .mockRejectedValueOnce({ response: { status: 422 } })
      .mockRejectedValueOnce({ response: { status: 422 } });

    await act(() =>
      result.current.handleFilesChange([
        new File(["a"], "a.png", { lastModified: 10 }),
        new File(["b"], "b.png", { lastModified: 11 }),
      ])
    );
    await act(() => result.current.processNextFile("t1"));
    await act(() => result.current.processNextFile("t2"));
    act(() => vi.runOnlyPendingTimers());
    expect(toast.error).toHaveBeenLastCalledWith('Failed to upload 2 files ("a.png", "b.png")');

    vi.mocked(toast.error).mockClear();
    uploadMedia.mockRejectedValueOnce({ response: { status: 422 } });
    await act(() =>
      result.current.handleFilesChange([new File(["c"], "c.png", { lastModified: 12 })])
    );
    await act(() => result.current.processNextFile("t3"));
    act(() => vi.runOnlyPendingTimers());
    expect(toast.error).toHaveBeenLastCalledWith('Failed to upload "c.png"');
  });

  it("cancels a pending retry timer without re-triggering CAPTCHA", async () => {
    const { result, uploadMedia, execute } = setup();
    uploadMedia.mockRejectedValueOnce(new RetryableUploadStartError(new Error("temporary")));

    await act(() => result.current.handleFilesChange([file()]));
    await act(() => result.current.processNextFile("token-1"));
    expect(result.current.isRetrying).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);

    act(() => result.current.handleCancelUploads());
    expect(result.current.isRetrying).toBe(false);
    expect(result.current.uploadingFiles).toEqual([]);

    act(() => vi.advanceTimersByTime(5000));
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("ignores a late CAPTCHA callback when the queue is empty", async () => {
    const { result, uploadMedia } = setup();
    await act(() => result.current.processNextFile("late-token"));
    expect(uploadMedia).not.toHaveBeenCalled();
    expect(result.current.isSolvingCaptcha).toBe(false);
  });
});
