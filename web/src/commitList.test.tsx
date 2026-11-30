import { expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CommitList } from "./components/CommitList";
import { CommitHeader } from "./components/CommitHeader";

const commits = [
  { sha: "c3sha", shortSha: "c3", subject: "third", relDate: "1 hour ago" },
  { sha: "c2sha", shortSha: "c2", subject: "second", relDate: "2 hours ago" },
  { sha: "c1sha", shortSha: "c1", subject: "first", relDate: "3 hours ago" },
];

test("the list offers All changes then each commit, marks the one on screen, and picks by sha", () => {
  const onSelect = vi.fn();
  render(
    <CommitList
      commits={commits}
      selected="c2sha"
      onSelect={onSelect}
      commentCounts={new Map([["c2sha", 2]])}
      truncated={false}
      open
      onToggle={() => {}}
    />
  );
  const rows = screen.getAllByRole("listitem");
  expect(rows.map((r) => r.querySelector(".commit-subject")?.textContent)).toEqual([
    "All changes",
    "third",
    "second",
    "first",
  ]);
  expect(rows[2].getAttribute("aria-current")).toBe("true");
  expect(rows[2].querySelector(".comment-count")?.textContent).toContain("2");
  fireEvent.click(rows[3]);
  expect(onSelect).toHaveBeenLastCalledWith("c1sha");
  fireEvent.click(rows[0]);
  expect(onSelect).toHaveBeenLastCalledWith("");
});

test("the header steps to the newer and older neighbours, and stops at the ends", () => {
  const onSelect = vi.fn();
  const { rerender } = render(<CommitHeader commit="c2sha" commits={commits} onSelect={onSelect} />);
  fireEvent.click(screen.getByLabelText("Newer commit"));
  expect(onSelect).toHaveBeenLastCalledWith("c3sha");
  fireEvent.click(screen.getByLabelText("Older commit"));
  expect(onSelect).toHaveBeenLastCalledWith("c1sha");
  expect(screen.getByText("2 of 3")).toBeTruthy();

  rerender(<CommitHeader commit="c1sha" commits={commits} onSelect={onSelect} />);
  expect((screen.getByLabelText("Older commit") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("All changes"));
  expect(onSelect).toHaveBeenLastCalledWith("");
});

test("the header shows a commit's description below it, line breaks kept, and nothing for a one-liner", () => {
  const withBody = [
    { sha: "b2sha", shortSha: "b2", subject: "described", relDate: "", body: "Why:\n\n- one\n- two" },
    { sha: "b1sha", shortSha: "b1", subject: "terse", relDate: "", body: "" },
  ];
  const { rerender } = render(<CommitHeader commit="b2sha" commits={withBody} onSelect={() => {}} />);
  const desc = screen.getByLabelText("Commit description");
  expect(desc.textContent).toBe("Why:\n\n- one\n- two");

  rerender(<CommitHeader commit="b1sha" commits={withBody} onSelect={() => {}} />);
  expect(screen.queryByLabelText("Commit description")).toBeNull();
});

test("a click on the tagline folds the description away and back, and the choice is remembered", () => {
  localStorage.clear();
  const withBody = [
    { sha: "b2sha", shortSha: "b2", subject: "described", relDate: "", body: "Why: because" },
    { sha: "b1sha", shortSha: "b1", subject: "terse", relDate: "", body: "" },
  ];
  const { rerender, unmount } = render(<CommitHeader commit="b2sha" commits={withBody} onSelect={() => {}} />);
  const toggle = screen.getByRole("button", { name: /described/ });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByText("described"));
  expect(screen.queryByLabelText("Commit description")).toBeNull();
  expect(toggle.getAttribute("aria-expanded")).toBe("false");

  // A commit with no description has nothing to fold, so its tagline isn't a button.
  rerender(<CommitHeader commit="b1sha" commits={withBody} onSelect={() => {}} />);
  expect(screen.queryByRole("button", { name: /terse/ })).toBeNull();

  // Folded stays folded on the next mount; unfolding brings the text back.
  unmount();
  render(<CommitHeader commit="b2sha" commits={withBody} onSelect={() => {}} />);
  expect(screen.queryByLabelText("Commit description")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /described/ }));
  expect(screen.getByLabelText("Commit description").textContent).toBe("Why: because");
  localStorage.clear();
});
