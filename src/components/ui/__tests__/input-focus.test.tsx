import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "../dialog";
import { Popover, PopoverContent } from "../popover";
import { Sheet, SheetContent, SheetTitle } from "../sheet";

describe("surface input focus", () => {
  it.each(["dialog", "popover", "sheet"])("does not focus the input when opening %s", (surface) => {
    const input = <input aria-label="Search" />;
    render(
      surface === "dialog" ? (
        <Dialog open>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Search</DialogTitle>
            {input}
          </DialogContent>
        </Dialog>
      ) : surface === "sheet" ? (
        <Sheet open>
          <SheetContent aria-describedby={undefined}>
            <SheetTitle>Search</SheetTitle>
            {input}
          </SheetContent>
        </Sheet>
      ) : (
        <Popover open>
          <PopoverContent>{input}</PopoverContent>
        </Popover>
      )
    );
    expect(screen.getByRole("textbox")).not.toHaveFocus();
  });
});
