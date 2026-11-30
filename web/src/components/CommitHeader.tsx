import { useState, type ReactNode } from "react";
import { LS, getBool, setBool } from "../storage";
import type { Commit } from "../types";
import { Chevron } from "./Chevron";
import { IconChevronLeft, IconChevronRight, IconX } from "./icons";

interface Props {
  commit: string;
  commits: Commit[];
  onSelect: (sha: string) => void;
}

// Heads the diff column while one commit is shown on its own: which commit, and the way to its
// neighbours or back to the whole branch, then the commit's description below when it has one. The
// list runs newest first, so newer is up it and older down. A click on the tagline (everything left
// of the buttons) folds the description away or back; the choice is remembered across commits and
// reloads, so stepping through a branch keeps whichever way the reviewer left it.
export function CommitHeader({ commit, commits, onSelect }: Props) {
  const [bodyOpen, setBodyOpen] = useState(() => getBool(LS.commitBodyOpen, true));
  const i = commits.findIndex((c) => c.sha === commit);
  const c = i >= 0 ? commits[i] : null;
  const newer = i > 0 ? commits[i - 1] : null;
  const older = i >= 0 && i < commits.length - 1 ? commits[i + 1] : null;
  const hasBody = !!c?.body;

  function toggleBody() {
    setBodyOpen(!bodyOpen);
    setBool(LS.commitBodyOpen, !bodyOpen);
  }

  const tagline: ReactNode = (
    <>
      <span className="commit-header-label muted">Commit</span>
      <code className="commit-sha">{c?.shortSha ?? commit.slice(0, 7)}</code>
      <span className="commit-header-subject" title={c?.subject}>
        {c?.subject ?? ""}
      </span>
      {c && <span className="muted commit-header-date">{c.relDate}</span>}
      {i >= 0 && (
        <span className="muted commit-header-pos" title="Position in the branch, oldest first">
          {commits.length - i} of {commits.length}
        </span>
      )}
    </>
  );

  return (
    <div className="commit-header" role="status">
      <div className="commit-header-row">
        {hasBody ? (
          <button
            className="commit-header-tagline commit-header-toggle"
            onClick={toggleBody}
            aria-expanded={bodyOpen}
            title={bodyOpen ? "Hide the commit description" : "Show the commit description"}
          >
            <Chevron open={bodyOpen} size={10} />
            {tagline}
          </button>
        ) : (
          <div className="commit-header-tagline">{tagline}</div>
        )}
        <button
          className="btn btn-icon"
          onClick={() => newer && onSelect(newer.sha)}
          disabled={!newer}
          title={newer ? `Newer: ${newer.shortSha} ${newer.subject} ( , )` : "This is the newest commit"}
          aria-label="Newer commit"
        >
          <IconChevronLeft />
        </button>
        <button
          className="btn btn-icon"
          onClick={() => older && onSelect(older.sha)}
          disabled={!older}
          title={older ? `Older: ${older.shortSha} ${older.subject} ( . )` : "This is the oldest commit"}
          aria-label="Older commit"
        >
          <IconChevronRight />
        </button>
        <button
          className="btn commit-header-all"
          onClick={() => onSelect("")}
          title="Back to every change the branch makes"
        >
          <IconX size={12} />
          All changes
        </button>
      </div>
      {/* Plain text with its own line breaks kept: a commit message is prose, not markdown. */}
      {hasBody && bodyOpen && (
        <div className="commit-header-body" aria-label="Commit description">
          {c?.body}
        </div>
      )}
    </div>
  );
}
