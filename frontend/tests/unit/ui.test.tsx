/**
 * Regression tests for the v0.1.1 design-system refinements (shared components and navigation).
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { Badge, DataTable, Field, Input, Modal, Priority, Progress, SearchSelect, Segmented, Stat, Status, sentence, useSubmit } from "../../src/components/ui";
import { NAV, visibleNav } from "../../src/layouts/nav";
import { applyDensity, readDensity } from "../../src/hooks/useDensity";

afterEach(cleanup);

describe("status communicates without colour alone", () => {
  it("renders readable text and an icon for every status", () => {
    const { container } = render(<><Status value="revision_required" /><Status value="todo" /><Status value="approved" /></>);
    expect(screen.getByText("Revision required")).toBeInTheDocument();
    expect(screen.getByText("To do")).toBeInTheDocument();
    expect(screen.getByText("Approved")).toBeInTheDocument();
    expect(container.querySelectorAll("svg").length).toBe(3);
  });
  it("uses sentence case, not upper case", () => {
    render(<Badge tone="warn">Pending review</Badge>);
    expect(screen.getByText("Pending review").className).not.toMatch(/uppercase/);
    expect(sentence("under_review")).toBe("Under review");
  });
  it("labels priority in words", () => {
    render(<Priority value="urgent" />);
    expect(screen.getByText("Urgent priority")).toBeInTheDocument();
  });
  it("progress exposes its value to assistive technology and as text", () => {
    render(<Progress value={42.4} showValue label="Project progress" />);
    const bar = screen.getByRole("progressbar", { name: "Project progress" });
    expect(bar).toHaveAttribute("aria-valuenow", "42");
    expect(screen.getByText("42%")).toBeInTheDocument();
  });
});

describe("forms", () => {
  it("marks required fields and shows inline errors", () => {
    render(<Field label="Full name" required error="Enter a name"><Input /></Field>);
    expect(screen.getByLabelText(/Full name/)).toBeInTheDocument();
    expect(screen.getByText("(required)")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name");
  });
  it("marks optional fields", () => {
    render(<Field label="Phone" optional><Input /></Field>);
    expect(screen.getByText("(optional)")).toBeInTheDocument();
  });
  it("searchable dropdown filters and selects by keyboard", () => {
    function Harness() {
      const [v, setV] = useState("");
      return <><SearchSelect ariaLabel="Assignee" value={v} onChange={setV}
        options={[{ value: 1, label: "Alpha Person" }, { value: 2, label: "Beta Person" }, { value: 3, label: "Gamma Person" }]} />
        <output>{v}</output></>;
    }
    render(<Harness />);
    const box = screen.getByRole("combobox", { name: "Assignee" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "gam" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(document.querySelector("output")!.textContent).toBe("3");
  });
  it("useSubmit ignores a second click while the first is running", async () => {
    const fn = vi.fn(() => new Promise((r) => setTimeout(r, 30)));
    function Harness() {
      const [run, busy] = useSubmit(fn);
      return <button onClick={() => run()} disabled={false}>{busy ? "Saving" : "Save"}</button>;
    }
    render(<Harness />);
    const b = screen.getByRole("button");
    await act(async () => { fireEvent.click(b); fireEvent.click(b); fireEvent.click(b); await new Promise((r) => setTimeout(r, 60)); });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("tables", () => {
  const rows = [{ id: 1, name: "B", size: 20 }, { id: 2, name: "A", size: 3 }];
  const cols = [{ key: "name", label: "Name" }, { key: "size", label: "Size", align: "right" as const }];
  it("announces sort order and right-aligns numbers", () => {
    render(<DataTable rows={rows} columns={cols} />);
    const header = screen.getByRole("columnheader", { name: /Name/ });
    expect(header).toHaveAttribute("aria-sort", "none");
    fireEvent.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "ascending");
    const cells = screen.getAllByRole("cell");
    expect(cells[0]).toHaveTextContent("A");
    expect(cells[1].className).toMatch(/text-right/);
  });
});

describe("view switches, dialogs and dashboard cards", () => {
  it("segmented control behaves like a radio group", () => {
    const on = vi.fn();
    render(<Segmented ariaLabel="View" value="table" onChange={on} options={[{ key: "table", label: "Table" }, { key: "grid", label: "Grid" }]} />);
    expect(screen.getByRole("radio", { name: "Table" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Grid" }));
    expect(on).toHaveBeenCalledWith("grid");
  });
  it("modal is labelled, focuses inside and closes on Escape", () => {
    const close = vi.fn();
    render(<Modal open onClose={close} title="Edit task"><input aria-label="Title" /></Modal>);
    expect(screen.getByRole("dialog", { name: "Edit task" })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText("Title"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(close).toHaveBeenCalled();
  });
  it("clickable stat cards link to the records they count", () => {
    render(<MemoryRouter><Stat label="Overdue tasks" value={2} to="/my-tasks?filter=overdue" /></MemoryRouter>);
    const link = screen.getByRole("link", { name: /Overdue tasks: 2/ });
    expect(link).toHaveAttribute("href", "/my-tasks?filter=overdue");
  });
});

describe("navigation structure (v0.1.1)", () => {
  it("groups modules into the five requested sections in order", () => {
    expect(NAV.map((s) => s.section)).toEqual(["Workspace", "Communication", "People", "Management", "System"]);
    const items = (sec: string) => NAV.find((s) => s.section === sec)!.items.map((i) => i.label);
    expect(items("Workspace")).toEqual(["Dashboard", "My Tasks", "Projects", "Calendar"]);
    expect(items("Communication")).toEqual(["File Explorer", "File Transfers", "Messenger"]);
    expect(items("People")).toEqual(["Employees", "Attendance", "Timesheets", "Leave", "Clients", "Consultants and Contractors"]);
    expect(items("Management")).toEqual(["Reports", "Approvals", "Activity Log"]);
    expect(items("System")).toEqual(["User Management", "Storage Management", "Backup and Restore", "Settings"]);
  });
  it("only counters backed by /api/nav/counts are configured", () => {
    const counters = NAV.flatMap((s) => s.items).filter((i) => i.counter).map((i) => i.counter);
    expect(counters.sort()).toEqual(["approvals", "messenger", "my_tasks", "transfers"]);
  });
  it("employees still do not see the System section", () => {
    expect(visibleNav(() => false).map((s) => s.section)).not.toContain("System");
  });
});

describe("density preference", () => {
  it("defaults to comfortable and applies to the document", () => {
    localStorage.removeItem("studioos.density");
    expect(readDensity()).toBe("comfortable");
    applyDensity("compact");
    expect(document.documentElement.dataset.density).toBe("compact");
  });
});
