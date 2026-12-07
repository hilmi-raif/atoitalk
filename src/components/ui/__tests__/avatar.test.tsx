import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Avatar, AvatarFallback, AvatarImage } from "../avatar";

describe("AvatarImage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a cached image immediately without showing a skeleton", () => {
    const OriginalImage = window.Image;
    class CachedImage {
      complete = true;
      naturalWidth = 64;
      src = "";
      addEventListener() {}
      removeEventListener() {}
    }
    vi.stubGlobal("Image", CachedImage);

    try {
      const statusChanges: string[] = [];
      const { container } = render(
        <Avatar>
          <AvatarImage
            src="https://cdn.example/avatar.png"
            alt="Ada"
            onLoadingStatusChange={(status) => statusChanges.push(status)}
          />
          <AvatarFallback>A</AvatarFallback>
        </Avatar>
      );

      expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(screen.getByRole("img", { name: "Ada" })).not.toHaveClass("opacity-0");
      expect(statusChanges).toContain("loaded");
    } finally {
      vi.stubGlobal("Image", OriginalImage);
    }
  });

  it("resets loading state when src changes", () => {
    const { container, rerender } = render(
      <Avatar>
        <AvatarImage src="https://cdn.example/a.png" alt="Ada" />
        <AvatarFallback>A</AvatarFallback>
      </Avatar>
    );

    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();

    rerender(
      <Avatar>
        <AvatarImage src={undefined} alt="Ada" />
        <AvatarFallback>A</AvatarFallback>
      </Avatar>
    );

    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(screen.getByText("A")).toBeVisible();
  });
});
