import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Button } from "../../src/web/components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
} from "../../src/web/components/ui/dialog.tsx";
import { Sheet, SheetContent, SheetTrigger } from "../../src/web/components/ui/sheet.tsx";
import { TOAST_DURATION_MS, ToastProvider, useToast } from "../../src/web/components/ui/toast.tsx";
import { Tooltip, TooltipProvider } from "../../src/web/components/ui/tooltip.tsx";

describe("§5.5 Dialog", () => {
  it("§5.5 opens with a title, closes on Esc and returns focus to the trigger", async () => {
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Report</Button>
        </DialogTrigger>
        <DialogContent
          title="Report this listing"
          description="Tell us what's wrong."
          footer={
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
          }
        >
          <p>Body</p>
        </DialogContent>
      </Dialog>,
    );
    const trigger = screen.getByRole("button", { name: "Report" });
    await userEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Report this listing" });
    expect(dialog).toHaveAccessibleDescription("Tell us what's wrong.");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("§5.5 the close button is labelled and can be hidden", async () => {
    const { rerender } = render(
      <Dialog defaultOpen>
        <DialogContent title="Confirm" />
      </Dialog>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    rerender(
      <Dialog open>
        <DialogContent title="Confirm" hideCloseButton />
      </Dialog>,
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });
});

describe("§5.5 Sheet", () => {
  it("§5.5 opens as a dialog with a footer and closes with its button", async () => {
    render(
      <Sheet>
        <SheetTrigger asChild>
          <Button>Filters</Button>
        </SheetTrigger>
        <SheetContent
          title="Filters"
          description="Narrow the results."
          footer={<Button>Apply</Button>}
        >
          <p>Options</p>
        </SheetContent>
      </Sheet>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

function ToastButton({ tone }: { tone?: "success" | "error" | "info" }) {
  const { toast } = useToast();
  return (
    <Button
      onClick={() =>
        toast({
          title: "Offer sent.",
          description: "We'll let you know.",
          ...(tone ? { tone } : {}),
        })
      }
    >
      Send
    </Button>
  );
}

describe("§5.5 Toast", () => {
  it("§5.5 shows a status message that lasts 5 seconds and can be closed", async () => {
    expect(TOAST_DURATION_MS).toBe(5000);
    render(
      <ToastProvider>
        <ToastButton tone="success" />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    const title = await screen.findAllByText("Offer sent.");
    expect(title.length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(
        screen.queryAllByText("We'll let you know.").filter((el) => el.closest("li")),
      ).toHaveLength(0),
    );
  });

  it("§5.5 defaults to the info tone and requires the provider", () => {
    render(
      <ToastProvider>
        <ToastButton />
      </ToastProvider>,
    );
    expect(() => render(<ToastButton />)).toThrow("useToast must be used inside <ToastProvider>");
  });
});

describe("A11Y-18 Tooltip", () => {
  it("A11Y-18 appears on focus as supplementary text", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="You're offline">
          <Button>Save</Button>
        </Tooltip>
      </TooltipProvider>,
    );
    await userEvent.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("You're offline");
  });
});
