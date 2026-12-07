import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../dropdown-menu";
import { Popover, PopoverContent } from "../popover";
import { Sheet, SheetContent, SheetTitle } from "../sheet";

describe("closing surface content", () => {
  it("closes a nested menu before its parent on Back", async () => {
    function NestedMenu() {
      const [open, setOpen] = useState(false);
      const [subOpen, setSubOpen] = useState(false);
      return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger>Options</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuSub open={subOpen} onOpenChange={setSubOpen}>
              <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem>Nested action</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    render(<NestedMenu />);

    fireEvent.pointerDown(screen.getByRole("button", { name: "Options" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(await screen.findByRole("menuitem", { name: "More" })).toBeVisible();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "More" }), { key: "ArrowRight" });
    expect(await screen.findByRole("menuitem", { name: "Nested action" })).toBeVisible();

    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(document.querySelector('[data-slot="dropdown-menu-sub-trigger"]')).toHaveAttribute(
      "aria-expanded",
      "false"
    );

    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(document.querySelector('[data-slot="dropdown-menu-trigger"]')).toHaveAttribute(
      "aria-expanded",
      "false"
    );
  });

  it("retains sheet content until its closing animation unmounts it", () => {
    const view = (open: boolean, name: string) => (
      <Sheet open={open}>
        <SheetContent forceMount aria-describedby={undefined}>
          <SheetTitle>{name}</SheetTitle>
        </SheetContent>
      </Sheet>
    );
    const { rerender } = render(view(true, "Selected account"));
    rerender(view(false, "No account selected"));
    expect(screen.getByText("Selected account")).toBeInTheDocument();
    expect(screen.queryByText("No account selected")).not.toBeInTheDocument();
    rerender(view(true, "Another account"));
    expect(screen.getByText("Another account")).toBeInTheDocument();
  });

  it("retains popover content while closed and refreshes it on reopening", () => {
    const view = (open: boolean, text: string) => (
      <Popover open={open}>
        <PopoverContent forceMount>{text}</PopoverContent>
      </Popover>
    );
    const { rerender } = render(view(true, "Selected item"));
    rerender(view(false, "Selection cleared"));
    expect(screen.getByText("Selected item")).toBeInTheDocument();
    rerender(view(true, "New item"));
    expect(screen.getByText("New item")).toBeInTheDocument();
  });
});
