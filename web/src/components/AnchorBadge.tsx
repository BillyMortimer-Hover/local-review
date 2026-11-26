import type { Comment } from "../types";
import { Chevron } from "./Chevron";

function origLabel(c: Comment): string {
  const lines = c.endLine > c.startLine ? `L${c.startLine}–${c.endLine}` : `L${c.startLine}`;
  // A rename-followed move shows the original path too.
  return c.currentFilePath ? `${c.filePath}:${lines}` : lines;
}

interface Props {
  comment: Comment;
  compact?: boolean;
  // When provided, the "outdated" badge becomes a toggle for the original-code snippet.
  onToggle?: () => void;
  expanded?: boolean;
}

// Which commit's own diff a comment was written on. The per-commit view drops `viewCommit` from
// the comments it shows (they're all that commit's), so this only appears on the branch's diff.
function CommitBadge({ comment }: { comment: Comment }) {
  if (!comment.viewCommit) return null;
  return (
    <span
      className="badge badge-commit"
      title={`Written on commit ${comment.viewCommit.slice(0, 7)}'s own diff`}
    >
      on {comment.viewCommit.slice(0, 7)}
    </span>
  );
}

export function AnchorBadge(props: Props) {
  return (
    <>
      <CommitBadge comment={props.comment} />
      <StatusBadge {...props} />
    </>
  );
}

function StatusBadge({ comment, compact = false, onToggle, expanded = false }: Props) {
  if (comment.anchorStatus === "moved") {
    return (
      <>
        <span className="badge badge-moved" title={`moved from ${origLabel(comment)}`}>
          moved
        </span>
        {!compact && <span className="muted">was {origLabel(comment)}</span>}
      </>
    );
  }
  if (comment.anchorStatus === "outdated") {
    if (onToggle) {
      return (
        <button
          className="badge badge-outdated badge-toggle"
          onClick={onToggle}
          aria-expanded={expanded}
          title={expanded ? "Hide original code" : "Show original code"}
        >
          outdated
          <Chevron open={expanded} size={8} />
        </button>
      );
    }
    return (
      <span className="badge badge-outdated" title="the commented code no longer exists at head">
        outdated
      </span>
    );
  }
  return null;
}
