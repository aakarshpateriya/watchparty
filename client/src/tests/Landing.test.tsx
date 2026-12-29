import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Landing from "../components/Landing";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("Landing", () => {
  it("requires a name before creating a room", () => {
    render(<Landing onEnter={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /create a room/i }));
    expect(screen.getByText("Please enter your name first.")).toBeInTheDocument();
  });

  it("validates 6-character room code before joining", () => {
    render(<Landing onEnter={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Aarav" } });
    fireEvent.change(screen.getByLabelText("Room key"), { target: { value: "ab1" } });
    fireEvent.click(screen.getByRole("button", { name: /join/i }));
    expect(screen.getByText("Room keys have 6 characters.")).toBeInTheDocument();
  });
});
