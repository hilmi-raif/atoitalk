import { toast } from "@/lib/toast";
import { toast as sonnerToast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
    promise: vi.fn(),
    custom: vi.fn(),
    message: vi.fn(),
  }),
}));

describe("toast wrapper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("assigns distinct ids for rapid notifications within the same millisecond", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);

    toast.error("First error");
    toast.error("Second error");

    const firstId = vi.mocked(sonnerToast.error).mock.calls[0]?.[1]?.id;
    const secondId = vi.mocked(sonnerToast.error).mock.calls[1]?.[1]?.id;

    expect(firstId).toBeTruthy();
    expect(secondId).toBeTruthy();
    expect(firstId).not.toBe(secondId);
  });
});
