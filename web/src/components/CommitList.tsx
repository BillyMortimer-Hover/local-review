import { useEffect, useRef } from "react";
import type { Commit } from "../types";
import { Chevron } from "./Chevron";
import { CommentCount } from "./CommentCount";

interface Props {
  commits: Commit[];
  // The viewed commit's sha, or "" for the whole branch.
  selected: string;
  onSelect: (sha: string) => void;
  // Open comments written on each commit's own diff, by sha.
  commentCounts: Map<string, number>;
  // The server stopped short of the range: no base resolved, so the list is an ancestry under its ceiling.
  truncated: boolean;
  open: boolean;
  onToggle: () => void;
}

// The branch's own commits over the base, newest first, above the file tree: "All changes" is the
// branch's whole diff, any other row that one commit against its parent. Bitbucket's commit picker,
// laid out as a list so the history reads at a glance.
export function CommitList({
  commits,
  selected,
  onSelect,
  commentCounts,
  truncated,
  open,
  onToggle,
}: Props) {
  const activeRef = useRef<HTMLButtonElement>(null);
  // Stepping with , and . can walk off the visible rows; nudge only when it does.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected, open]);

  return (
    <section className="commits" aria-label="Commits">
      <button className="commits-head" onClick={onToggle} aria-expanded={open}>
        <Chevron open={open} size={10} />
        <span>Commits</span>
        <span className="muted">
          {commits.length}
          {truncated ? "+" : ""}
        </span>
        {!open && selected && (
          <span className="commits-head-current" title="The commit being viewed">
            {selected.slice(0, 7)}
          </span>
        )}
      </button>
      {open && (
        <div className="commits-list" role="list">
          <button
            ref={selected === "" ? activeRef : undefined}
            role="listitem"
            className={`commit-row commit-row-all${selected === "" ? " active" : ""}`}
            aria-current={selected === "" ? "true" : undefined}
            onClick={() => onSelect("")}
            title="Every change the branch makes over its base"
          >
            <span className="commit-subject">All changes</span>
            <span className="commit-meta muted">whole branch</span>
          </button>
          {commits.map((c) => {
            const active = selected === c.sha;
            const n = commentCounts.get(c.sha) ?? 0;
            return (
              <button
                key={c.sha}
                ref={active ? activeRef : undefined}
                role="listitem"
                className={`commit-row${active ? " active" : ""}`}
                aria-current={active ? "true" : undefined}
                onClick={() => onSelect(c.sha)}
                title={`${c.shortSha}  ${c.subject}\n${c.relDate} — only this commit's own changes${c.body ? `\n\n${c.body}` : ""}`}
              >
                <span className="commit-subject">{c.subject}</span>
                <span className="commit-meta">
                  <code className="commit-sha">{c.shortSha}</code>
                  <span className="muted">{c.relDate}</span>
                  {n > 0 && <CommentCount n={n} />}
                </span>
              </button>
            );
          })}
          {commits.length === 0 && (
            <div className="commits-empty muted">No commits of its own over the base.</div>
          )}
          {truncated && (
            <div className="commits-empty muted">
              No base branch resolved, so this is the branch's whole history — only the newest{" "}
              {commits.length} are listed. Pick a base to list just the branch's own commits.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
