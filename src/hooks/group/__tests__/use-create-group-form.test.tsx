import { toast } from "@/lib/toast";
import { RetryableUploadStartError } from "@/lib/upload-retry";
import { chatService } from "@/services";
import { mediaService } from "@/services/media.service";
import type { User } from "@/types";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChangeEvent, ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryWrapper } from "../../../../test/query-wrapper";
import { useCreateGroupForm } from "../use-create-group-form";

vi.mock("@/services", () => ({ chatService: { createGroup: vi.fn() } }));
vi.mock("@/services/media.service", () => ({ mediaService: { uploadDirectMedia: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/logger", () => ({ errorLog: vi.fn() }));

const member = { id: "u2", full_name: "Member" } as User;
const event = (file?: File) =>
  ({
    target: { files: file ? [file] : [], value: "selected" },
  }) as unknown as ChangeEvent<HTMLInputElement>;

describe("create group form", () => {
  let context: ReturnType<typeof createQueryWrapper>;
  let close: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.resetAllMocks();
    context = createQueryWrapper();
    close = vi.fn();
    class TestURL extends URL {
      static createObjectURL = vi.fn(() => "blob:avatar");
      static revokeObjectURL = vi.fn();
    }
    vi.stubGlobal("URL", TestURL);
    vi.mocked(chatService.createGroup).mockResolvedValue({
      id: "new-group",
      messages: [],
    } as never);
    vi.mocked(mediaService.uploadDirectMedia).mockResolvedValue({ id: "avatar-media" } as never);
  });
  afterEach(() => {
    context.client.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  function setup() {
    const Query = context.wrapper;
    return renderHook(
      ({ open }) => ({ ...useCreateGroupForm(close, open), location: useLocation() }),
      {
        initialProps: { open: true },
        wrapper: ({ children }: { children: ReactNode }) => (
          <MemoryRouter>
            <Query>{children}</Query>
          </MemoryRouter>
        ),
      }
    );
  }
  function fill(result: ReturnType<typeof setup>["result"]) {
    act(() => {
      result.current.setGroupName("  Engineering  ");
      result.current.setSelectedMembers([member]);
    });
  }

  it("validates missing group name before contacting the API", async () => {
    const { result } = setup();
    await act(() => result.current.handleCreateGroup());
    expect(result.current.groupErrors.name).toBeTruthy();
    expect(chatService.createGroup).not.toHaveBeenCalled();
    act(() => result.current.validateGroupField("name", "Valid group"));
    expect(result.current.groupErrors.name).toBeUndefined();
    act(() => result.current.validateGroupField("description", "x".repeat(10001)));
    expect(result.current.groupErrors.description).toBeTruthy();
    act(() => result.current.validateGroupField("description", "Short description"));
    expect(result.current.groupErrors.description).toBeUndefined();
  });

  it("requires a member after valid name validation", async () => {
    const { result } = setup();
    act(() => result.current.setGroupName("Engineering"));
    await act(() => result.current.handleCreateGroup());
    expect(toast.error).toHaveBeenCalledWith("Please select at least 1 member");
    expect(chatService.createGroup).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "creates a group with trimmed fields and visibility %s",
    async (isPublic) => {
      const { result } = setup();
      fill(result);
      act(() => {
        result.current.setGroupDescription("  Team discussions  ");
        result.current.setIsPublic(isPublic);
      });
      await act(() => result.current.handleCreateGroup());
      expect(chatService.createGroup).toHaveBeenCalledWith({
        name: "Engineering",
        description: "Team discussions",
        member_ids: ["u2"],
        is_public: isPublic,
      });
      expect(result.current.location.pathname).toBe("/chat/new-group");
      expect(close).toHaveBeenCalledWith(false);
      expect(result.current.groupName).toBe("");
      expect(result.current.selectedMembers).toEqual([]);
      expect(result.current.isPublic).toBe(false);
      expect(result.current.isCreatingGroup).toBe(false);
    }
  );

  it("omits blank description and preserves form inputs on API failure", async () => {
    vi.mocked(chatService.createGroup).mockRejectedValue(new Error("Offline"));
    const { result } = setup();
    fill(result);
    act(() => result.current.setGroupDescription("   "));
    await act(() => result.current.handleCreateGroup());
    expect(chatService.createGroup).toHaveBeenCalledWith({
      name: "Engineering",
      member_ids: ["u2"],
      is_public: false,
    });
    expect(result.current.groupName).toBe("  Engineering  ");
    expect(result.current.selectedMembers).toEqual([member]);
    expect(result.current.isCreatingGroup).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it("rejects unsupported and oversized avatar files without opening crop", () => {
    const { result } = setup();
    act(() => result.current.handleGroupAvatarChange(event()));
    act(() =>
      result.current.handleGroupAvatarChange(
        event(new File(["x"], "virus.exe", { type: "application/octet-stream" }))
      )
    );
    act(() =>
      result.current.handleGroupAvatarChange(
        event(new File([new Uint8Array(2 * 1024 * 1024 + 1)], "large.png", { type: "image/png" }))
      )
    );
    expect(result.current.cropModalOpen).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("File format not supported.", expect.any(Object));
    expect(toast.error).toHaveBeenCalledWith("File exceeds 2MB limit", expect.any(Object));
  });

  it("reads an avatar, crops it preserving its filename, and revokes replaced previews", async () => {
    const { result } = setup();
    const selected = event(new File(["png"], "Team.PNG", { type: "image/png" }));
    act(() => result.current.handleGroupAvatarChange(selected));
    await waitFor(() => expect(result.current.cropModalOpen).toBe(true));
    expect(result.current.selectedImage).toMatch(/^data:image\/png;base64,/);
    expect(selected.target.value).toBe("");
    act(() => result.current.handleCropComplete(new Blob(["cropped"], { type: "image/webp" })));
    expect(result.current.groupAvatar?.name).toBe("Team.PNG");
    expect(result.current.groupAvatar?.type).toBe("image/webp");
    expect(result.current.cropModalOpen).toBe(false);
    act(() => result.current.handleCropComplete(new Blob(["second"])));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:avatar");
    expect(result.current.groupAvatar?.type).toBe("image/jpeg");
    act(() => result.current.handleDeleteGroupAvatar());
    expect(result.current.groupAvatar).toBeNull();
    expect(result.current.groupAvatarPreview).toBeNull();
  });

  it("waits for CAPTCHA then uploads the avatar before group creation", async () => {
    const { result } = setup();
    fill(result);
    act(() => result.current.handleCropComplete(new Blob(["image"], { type: "image/jpeg" })));
    let request: Promise<void>;
    act(() => {
      request = result.current.handleCreateGroup();
    });
    expect(result.current.isCreatingGroup).toBe(true);
    expect(chatService.createGroup).not.toHaveBeenCalled();
    await act(async () => {
      result.current.handleCaptchaVerify("verified-token");
      await request;
    });
    expect(mediaService.uploadDirectMedia).toHaveBeenCalledWith(expect.any(File), {
      usage: "group_avatar",
      captchaToken: "verified-token",
      signal: expect.any(AbortSignal),
    });
    expect(chatService.createGroup).toHaveBeenCalledWith(
      expect.objectContaining({ avatar_media_id: "avatar-media" })
    );
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:avatar");
    expect(result.current.groupAvatar).toBeNull();
  });

  it("recovers from a widget failure without showing a premature error", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    fill(result);
    act(() => result.current.handleCropComplete(new Blob(["image"])));
    const execute = vi.fn();
    result.current.captchaRef.current = { execute, reset: vi.fn(), getResponse: () => undefined };
    let request!: Promise<void>;
    act(() => {
      request = result.current.handleCreateGroup();
      result.current.handleCaptchaError();
    });
    await act(() => vi.advanceTimersByTimeAsync(1200));
    expect(execute).toHaveBeenCalledTimes(2);
    expect(toast.error).not.toHaveBeenCalled();
    await act(async () => {
      result.current.handleCaptchaVerify("fresh-token");
      await request;
    });
    expect(chatService.createGroup).toHaveBeenCalledOnce();
  });

  it("aborts avatar upload when the dialog closes and ignores a late result", async () => {
    const { result, rerender } = setup();
    fill(result);
    act(() => result.current.handleCropComplete(new Blob(["image"])));
    let finish!: (media: Awaited<ReturnType<typeof mediaService.uploadDirectMedia>>) => void;
    vi.mocked(mediaService.uploadDirectMedia).mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve))
    );
    let request!: Promise<void>;
    await act(async () => {
      request = result.current.handleCreateGroup();
      result.current.handleCaptchaVerify("verified-token");
    });
    const signal = vi.mocked(mediaService.uploadDirectMedia).mock.calls[0][1].signal;
    rerender({ open: false });
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      finish({ id: "late-media" } as never);
      await request;
    });
    expect(chatService.createGroup).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("waits for Retry-After and starts the avatar again with a fresh CAPTCHA token", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    fill(result);
    act(() => result.current.handleCropComplete(new Blob(["image"])));
    const execute = vi.fn();
    result.current.captchaRef.current = { execute, reset: vi.fn(), getResponse: () => undefined };
    const rateLimit = { response: { status: 429, headers: { "retry-after": "3" } } };
    vi.mocked(mediaService.uploadDirectMedia).mockRejectedValueOnce(
      new RetryableUploadStartError(rateLimit)
    );

    let request!: Promise<void>;
    await act(async () => {
      request = result.current.handleCreateGroup();
      result.current.handleCaptchaVerify("first-token");
    });
    await act(() => vi.advanceTimersByTimeAsync(2999));
    expect(execute).toHaveBeenCalledOnce();
    expect(chatService.createGroup).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(execute).toHaveBeenCalledTimes(2);
    await act(async () => {
      result.current.handleCaptchaVerify("fresh-token");
      await request;
    });

    expect(
      vi.mocked(mediaService.uploadDirectMedia).mock.calls.map(([, opts]) => opts.captchaToken)
    ).toEqual(["first-token", "fresh-token"]);
    expect(chatService.createGroup).toHaveBeenCalledOnce();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each(["error", "timeout", "upload", "submit"])(
    "retains the avatar and form after %s failure",
    async (failure) => {
      vi.useFakeTimers();
      const { result } = setup();
      fill(result);
      act(() => result.current.handleCropComplete(new Blob(["image"])));
      let request: Promise<void>;
      act(() => {
        request = result.current.handleCreateGroup();
      });
      await act(async () => {
        if (failure === "timeout") await vi.advanceTimersByTimeAsync(92400);
        else if (failure === "error") {
          for (let attempt = 0; attempt < 3; attempt++) {
            result.current.handleCaptchaError();
            await vi.advanceTimersByTimeAsync(1200);
          }
        } else {
          if (failure === "upload") {
            vi.mocked(mediaService.uploadDirectMedia).mockRejectedValue(
              new Error("Storage offline")
            );
          } else {
            vi.mocked(chatService.createGroup).mockRejectedValueOnce(new Error("Connection lost"));
          }
          result.current.handleCaptchaVerify("token");
        }
        await request;
      });
      expect(chatService.createGroup).toHaveBeenCalledTimes(failure === "submit" ? 1 : 0);
      expect(result.current.groupName).toBe("  Engineering  ");
      expect(result.current.groupAvatar).toBeInstanceOf(File);
      expect(result.current.isCreatingGroup).toBe(false);
      expect(close).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledOnce();
    }
  );
});
