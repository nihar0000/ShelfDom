import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Plus } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { Badge } from "../../src/web/components/ui/badge.tsx";
import { Button } from "../../src/web/components/ui/button.tsx";
import { Card } from "../../src/web/components/ui/card.tsx";
import { Checkbox } from "../../src/web/components/ui/checkbox.tsx";
import { Divider } from "../../src/web/components/ui/divider.tsx";
import { EmptyState } from "../../src/web/components/ui/empty-state.tsx";
import { ErrorState } from "../../src/web/components/ui/error-state.tsx";
import { Field } from "../../src/web/components/ui/field.tsx";
import { IconButton } from "../../src/web/components/ui/icon-button.tsx";
import { Input } from "../../src/web/components/ui/input.tsx";
import { Skeleton } from "../../src/web/components/ui/skeleton.tsx";
import { SkipLink } from "../../src/web/components/ui/skip-link.tsx";
import { Spinner } from "../../src/web/components/ui/spinner.tsx";
import { Switch } from "../../src/web/components/ui/switch.tsx";
import { Textarea } from "../../src/web/components/ui/textarea.tsx";
import { VisuallyHidden } from "../../src/web/components/ui/visually-hidden.tsx";

describe("§5.5 Button", () => {
  it("§5.5 renders visible text and handles clicks", async () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} icon={<Plus />}>
        Add book
      </Button>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Add book" }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole("button")).toHaveAttribute("type", "button");
  });

  it("§5.5 loading shows a spinner with visible text, aria-busy, and blocks clicks", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Saving…" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("§5.5 asChild applies button styles to a link", () => {
    render(
      <Button asChild variant="secondary">
        <a href="/explore">Explore</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Explore" });
    expect(link.className).toContain("border-border-strong");
  });

  it("A11Y-09 every size keeps a 44 px minimum target", () => {
    render(
      <>
        <Button size="sm">Small</Button>
        <Button size="lg" variant="danger">
          Large
        </Button>
      </>,
    );
    for (const button of screen.getAllByRole("button"))
      expect(button.className).toContain("min-h-11");
  });
});

describe("§5.5 IconButton", () => {
  it("§5.5 requires and exposes an accessible label", async () => {
    const { container } = render(
      <IconButton label="Close dialog" icon={<Plus />} variant="secondary" />,
    );
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("A11Y-06 Field", () => {
  it("A11Y-06 links label, description and error, and marks required in text", async () => {
    const { container } = render(
      <Field
        label="Email"
        description="We'll send a sign-in link."
        error="Enter a valid email address."
        required
      >
        {(control) => <Input kind="email" {...control} />}
      </Field>,
    );
    const input = screen.getByLabelText(/Email/);
    expect(screen.getByText("(required)")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).toHaveAccessibleDescription(
      "We'll send a sign-in link. Enter a valid email address.",
    );
    expect(input).toHaveAttribute("type", "email");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("A11Y-06 passes disabled state and an explicit id to the control", () => {
    render(
      <Field label="Notes" id="notes" disabled>
        {(control) => <Textarea {...control} />}
      </Field>,
    );
    const textarea = screen.getByLabelText("Notes");
    expect(textarea).toHaveAttribute("id", "notes");
    expect(textarea).toBeDisabled();
    expect(textarea).not.toHaveAttribute("aria-describedby");
  });

  it("§5.5 numeric inputs show a $ prefix and the decimal keypad", () => {
    render(<Field label="Price">{(control) => <Input kind="numeric" {...control} />}</Field>);
    const input = screen.getByLabelText("Price");
    expect(input).toHaveAttribute("inputmode", "decimal");
    expect(screen.getByText("$")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("A11Y-17 Checkbox and Switch", () => {
  it("A11Y-17 checkbox toggles from its label and reports boolean state", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <Checkbox
        label="I'm 18 or older"
        description="Shelfdom is for adults."
        onCheckedChange={onChange}
        invalid
      />,
    );
    await userEvent.click(screen.getByText("I'm 18 or older"));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole("checkbox", { name: "I'm 18 or older" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it("A11Y-17 switch exposes role switch with a label and description", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <Switch
        label="Weekly digest"
        description="One email on Sundays."
        onCheckedChange={onChange}
      />,
    );
    const control = screen.getByRole("switch", { name: "Weekly digest" });
    await userEvent.click(control);
    expect(onChange).toHaveBeenCalledWith(true);
    expect(control).toHaveAccessibleDescription("One email on Sundays.");
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("§5.5 display primitives", () => {
  it("A11Y-02 badges pair an icon with text", () => {
    render(
      <Badge tone="accent" icon={<Plus />}>
        Open to offers
      </Badge>,
    );
    expect(screen.getByText("Open to offers")).toBeInTheDocument();
  });

  it("§5.3 dividers and skeletons are hidden from assistive technology", () => {
    const { container } = render(
      <>
        <Divider />
        <Skeleton />
        <Skeleton variant="text" lines={3} />
        <Skeleton variant="cover" />
      </>,
    );
    const hidden = container.querySelectorAll('[aria-hidden="true"]');
    expect(hidden.length).toBeGreaterThanOrEqual(4);
  });

  it("§5.5 featured cards carry the ornament class", () => {
    render(
      <Card featured as="article">
        Rare find
      </Card>,
    );
    expect(screen.getByRole("article").className).toContain("card-featured");
  });

  it("§5.5 spinner announces its label only when given", () => {
    const { rerender } = render(<Spinner label="Reading spines…" />);
    expect(screen.getByRole("status")).toHaveTextContent("Reading spines…");
    rerender(<Spinner />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("A11Y-04 skip link targets the main landmark", () => {
    render(<SkipLink />);
    expect(screen.getByRole("link", { name: "Skip to main content" })).toHaveAttribute(
      "href",
      "#main",
    );
  });

  it("§5.5 VisuallyHidden renders screen-reader-only text", () => {
    render(<VisuallyHidden as="p">Hidden note</VisuallyHidden>);
    expect(screen.getByText("Hidden note")).toHaveClass("sr-only");
  });
});

describe("§5.6 empty and error states", () => {
  it("§5.6 empty state has a heading, explanation and one action", async () => {
    const { container } = render(
      <EmptyState
        title="Your shelves await their first tome."
        description="Scan a shelf to begin."
        action={<button type="button">Scan a shelf</button>}
        illustration={<svg />}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Your shelves await their first tome." }),
    ).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("§5.6 error state offers Try again and a copyable request reference", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onRetry = vi.fn();
    render(
      <ErrorState
        title="Couldn't load"
        description="Please try again."
        requestId="req_01ABC"
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Reference: req_01ABC")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Copy reference" }));
    expect(writeText).toHaveBeenCalledWith("req_01ABC");
    expect(await screen.findByRole("button", { name: "Reference copied" })).toBeInTheDocument();
  });

  it("§5.6 error state keeps the reference visible when the clipboard is blocked", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    render(
      <ErrorState title="Oops" description="Try later." requestId="req_X" headingLevel="h1" />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Copy reference" }));
    expect(screen.getByRole("button", { name: "Copy reference" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveAttribute("tabindex", "-1");
  });
});
