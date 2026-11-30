import { useEffect, useMemo, useRef, useState } from "react";
import { AddFileModal } from "./components/AddFileModal";
import { AgentPromptsModal } from "./components/AgentPromptsModal";
import { CommentRefPopover } from "./components/CommentRefPopover";
import { CommentsPanel } from "./components/CommentsPanel";
import { CommitHeader } from "./components/CommitHeader";
import { CommitList } from "./components/CommitList";
import { DiffView } from "./components/DiffView";
import { ExportModal } from "./components/ExportModal";
import { FileExplorer, orderedFiles } from "./components/FileExplorer";
import { FindBar } from "./components/FindBar";
import { SettingsModal } from "./components/SettingsModal";
import { LanguagesModal } from "./components/LanguagesModal";
import { LazyFile } from "./components/LazyFile";
import { PaneRail } from "./components/PaneRail";
import { ResetConfirmModal } from "./components/ResetConfirmModal";
import { ReviewSummary } from "./components/ReviewSummary";
import { TopBar } from "./components/TopBar";
import { UndoToast } from "./components/UndoToast";
import { EmptyState } from "./components/EmptyState";
import {
  IconFileDiff,
  IconFolder,
  IconGitBranch,
  IconGitCommit,
  IconX,
} from "./components/icons";
import { useActiveFile } from "./useActiveFile";
import { useCommentActions } from "./useCommentActions";
import { useCommentRefs } from "./useCommentRefs";
import { useJump } from "./useJump";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";
import { useOccurrenceHighlight } from "./useOccurrenceHighlight";
import { usePanelResize } from "./usePanelResize";
import { useReview } from "./useReview";
import { useUndoableDelete } from "./useUndoableDelete";
import { useUnseenActivity } from "./useUnseenActivity";
import { pruneDrafts, showDraftsFor, useLeaveWarning } from "./drafts";
import { setFontsRepo } from "./fonts";
import { setLangMapRepo } from "./langMap";
import { setThemeRepo } from "./theme";
import type { CommentFilter } from "./commentFilter";
import { NO_FILTER, authorsOf, filterComments } from "./commentFilter";
import type { CommentSort } from "./commentSort";
import { isCommentSort, sortComments } from "./commentSort";
import { awaitingYouCount } from "./commentTurn";
import { commentsFor, groupByPath } from "./commentsByPath";
import { commentSignal, pathSignal } from "./cardSignals";
import { CommentIdsContext } from "./commentRef";
import { diffRowHeight, estFileHeight } from "./fileHeight";
import { useDefaultLayout } from "./diffLayout";
import { offsetOf, useFonts } from "./fonts";
import { totalStat } from "./diffStats";
import { nextUnreviewed } from "./reviewNav";
import type { Comment, FileDiff } from "./types";
import { effectivePath } from "./types";
import { LS, getBool, getString, setBool, setString, writeBasePref } from "./storage";
import { clamp } from "./util";

// Shown for the reviewed marks while a single commit is: they belong to the branch's diff.
const NO_MARKS: Set<string> = new Set();

// In the per-commit view, a comment written on that commit's own diff sits at the lines it was
// written on — they're numbered in that commit's version, which is what the cards show — so the
// head-relative relocation the server derived doesn't apply here.
function atCommit(c: Comment): Comment {
  return {
    ...c,
    anchorStatus: "current",
    currentStartLine: undefined,
    currentEndLine: undefined,
    currentFilePath: undefined,
    viewCommit: undefined,
  };
}

export default function App() {
  const {
    repos,
    reposLoaded,
    repo,
    changeRepo,
    branches,
    branchesLoaded,
    head,
    changeHead,
    base,
    setBase,
    review,
    files,
    baseSha,
    comments: storedComments,
    setComments,
    reviewedFiles,
    from,
    changeFrom,
    commit,
    changeCommit,
    commits,
    commitsTruncated,
    viewRef,
    commitCount,
    headIsCurrent,
    baseIsHead,
    loading,
    error,
    setError,
    side,
    changeSide,
    shortSha,
    repoOptions,
    headOptions,
    baseOptions,
    fromOptions,
    startReview,
    resetReview,
    setReviewedPaths,
    toggleReviewed,
    setSummary,
  } = useReview();

  const pendingDelete = useUndoableDelete({ setComments, setError, reviewId: review?.id });
  const { hidden: hiddenComments } = pendingDelete;
  // Every comment on the review: what the export, the reset and the unseen-activity count describe.
  const reviewComments = useMemo(
    () =>
      hiddenComments.size === 0
        ? storedComments
        : storedComments.filter((c) => !hiddenComments.has(c.id)),
    [storedComments, hiddenComments]
  );
  // The comments of the diff on screen, which everything inline, in the pane and in n/p works off: all
  // of them on the branch's diff; on one commit's, only those written on that commit, where they were.
  const comments = useMemo(
    () =>
      commit ? reviewComments.filter((c) => c.viewCommit === commit).map(atCommit) : reviewComments,
    [reviewComments, commit]
  );
  // Open threads per commit, for the commit list's badges.
  const commitCommentCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of reviewComments) {
      if (c.viewCommit && !c.resolved) m.set(c.viewCommit, (m.get(c.viewCommit) ?? 0) + 1);
    }
    return m;
  }, [reviewComments]);
  const [commitsOpen, setCommitsOpen] = useState(() => getBool(LS.commitsOpen, true));

  // Files opened only to comment on. Session state: the comment-bearing ones re-derive from `comments` on reload.
  const [openedFiles, setOpenedFiles] = useState<string[]>([]);
  const [showAddFile, setShowAddFile] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showPrompts, setShowPrompts] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showLanguages, setShowLanguages] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [commentSort, setCommentSort] = useState<CommentSort>(() => {
    const stored = getString(LS.commentSort);
    return isCommentSort(stored) ? stored : "file";
  });
  const [commentFilter, setCommentFilter] = useState<CommentFilter>(NO_FILTER);
  const diffColRef = useRef<HTMLDivElement>(null);
  const explorerSearchRef = useRef<HTMLInputElement>(null);
  // Plain state on purpose: the React Compiler keeps unchanged DiffViews from re-rendering on it.
  const [selectedFile, setSelectedFile] = useState<string | null>(null);

  const {
    leftW,
    rightW,
    leftOpen,
    rightOpen,
    toggleLeft,
    toggleRight,
    gridTemplateColumns,
    mainRef,
    startResize,
    onResizeKey,
  } = usePanelResize();
  const fonts = useFonts();
  const { suppress: suppressActiveFile } = useActiveFile(diffColRef, setSelectedFile, review?.id);
  const {
    activeComment,
    expandTarget,
    expandComment,
    jumpTo,
    jumpToFile,
    jumpToDraft,
    resetJump,
  } = useJump({
    comments,
    setSelectedFile,
    rootRef: diffColRef,
    onProgrammaticScroll: suppressActiveFile,
  });
  const [showFullSignal, setShowFullSignal] = useState<{ path: string; n: number } | null>(null);
  const highlight = useOccurrenceHighlight(!!review, diffColRef);
  const refHover = useCommentRefs(jumpToComment);
  const { commentActions, handleAddComment } = useCommentActions({
    review,
    setComments,
    setError,
    side,
    commit,
    onDelete: pendingDelete.remove,
  });

  // A #ref or a jump to a comment the commit on screen doesn't hold goes back to the branch's diff,
  // which holds every comment, and jumps once that view's comments include it.
  const [pendingJump, setPendingJump] = useState<number | null>(null);
  function jumpToComment(id: number) {
    if (commit && !comments.some((c) => c.id === id) && reviewComments.some((c) => c.id === id)) {
      changeCommit("");
      setPendingJump(id);
      return;
    }
    jumpTo(id);
  }
  useEffect(() => {
    if (pendingJump === null || !comments.some((c) => c.id === pendingJump)) return;
    setPendingJump(null);
    jumpTo(pendingJump);
  }, [pendingJump, comments, jumpTo]);

  const unseen = useUnseenActivity(reviewComments, review?.id);
  useLeaveWarning();

  useEffect(() => {
    const badge = unseen > 0 ? `(${unseen}) ` : "";
    document.title = review
      ? `${badge}${repo} · ${review.headRef}${commit ? `@${commit.slice(0, 7)}` : ""} → ${review.baseRef} — local-review`
      : "local-review";
  }, [review, repo, unseen, commit]);

  const reviewId = review ? review.id : null;
  // A filter carried into another review would silently hide its comments.
  useEffect(() => {
    setCommentFilter(NO_FILTER);
    showDraftsFor(reviewId);
  }, [reviewId]);

  // After showDraftsFor: pruning checks the review it is handed is the one whose drafts are shown.
  useEffect(() => {
    if (review) pruneDrafts(review.id, review.comments ?? []);
  }, [review]);

  // Both stores ignore the empty repo the first render carries, having seeded from the remembered one.
  useEffect(() => {
    setThemeRepo(repo);
    setFontsRepo(repo);
    setLangMapRepo(repo);
  }, [repo]);

  // Keyed on repo alone, deliberately (resetJump isn't a dep); useReview resets its own data.
  useEffect(() => {
    if (!repo) return;
    setSelectedFile(null);
    setOpenedFiles([]);
    resetJump();
  }, [repo]);

  function showFullFile() {
    const path = highlight.path;
    if (path) setShowFullSignal((s) => ({ path, n: (s?.n ?? 0) + 1 }));
  }

  // One predicate behind both canReset and requestReset's guard, so they can't drift apart.
  const hasReviewState = reviewComments.length > 0 || reviewedFiles.size > 0 || !!review?.summary;
  // Reviewed marks are the branch's: on one commit's diff they're neither shown nor taken, or a mark
  // would read as "this commit reviewed" and collapse the card.
  const reviewable = !commit;
  const shownReviewed = reviewable ? reviewedFiles : NO_MARKS;

  function requestReset() {
    if (!review || !hasReviewState) return;
    setConfirmingReset(true);
  }

  function performReset() {
    setConfirmingReset(false);
    resetReview();
  }

  function openFile(path: string) {
    setShowAddFile(false);
    setOpenedFiles((s) => (s.includes(path) ? s : [...s, path]));
    // The card mounts on the next render; jumpToFile's aim waits for it.
    jumpToFile(path);
  }

  // Synthetic cards for paths the diff didn't touch: opened here, or anchoring a comment — which
  // is also what restores them after a reload.
  const allFiles = useMemo(() => {
    const inDiff = new Set(files.map((f) => f.newPath || f.oldPath));
    const extras = new Set<string>();
    for (const p of openedFiles) if (p && !inDiff.has(p)) extras.add(p);
    for (const c of comments) {
      const p = effectivePath(c);
      if (p && !inDiff.has(p)) extras.add(p);
    }
    const synthetic: FileDiff[] = [...extras].map((p) => ({
      oldPath: p,
      newPath: p,
      status: "unchanged",
      hunks: [],
    }));
    return [...files, ...synthetic];
  }, [files, openedFiles, comments]);

  // Off the real diff: the synthetic cards in `allFiles` have nothing to count.
  const diffStat = useMemo(() => totalStat(files), [files]);

  const orderedDiffFiles = useMemo(() => orderedFiles(allFiles), [allFiles]);
  const orderedFilePaths = useMemo(
    () => orderedDiffFiles.map((f) => f.newPath || f.oldPath),
    [orderedDiffFiles]
  );
  // Keyed on the joined id list, not the array: a no-op SSE refetch must keep the Set's
  // identity, or every <Markdown> re-runs markdown-it + Shiki.
  const commentIdKey = comments.map((c) => c.id).join(",");
  const commentIds = useMemo(
    () => new Set(commentIdKey ? commentIdKey.split(",").map(Number) : []),
    [commentIdKey]
  );
  // Per-file slices are what let DiffView's memo skip cards whose comments didn't change.
  const commentsByPath = useMemo(() => groupByPath(comments), [comments]);

  // Off the live font size, not a constant: the placeholder has to be drawn at the scale the card
  // will mount at, or every card below it jumps when it does.
  const rowH = diffRowHeight(offsetOf(fonts, "monoOffset"));
  const layout = useDefaultLayout();
  const estHeight = (f: FileDiff) => {
    const path = f.newPath || f.oldPath;
    return estFileHeight({
      file: f,
      reviewed: shownReviewed.has(path),
      comments: commentsFor(commentsByPath, path),
      rowH,
      layout,
    });
  };

  // The pane and the n/p nav share one ordering and one filter.
  const sortedComments = useMemo(
    () => sortComments(filterComments(comments, commentFilter), commentSort, orderedFilePaths),
    [comments, commentFilter, commentSort, orderedFilePaths]
  );
  const commentAuthors = useMemo(() => authorsOf(comments), [comments]);
  // Off the unfiltered list on purpose: this count describes the review, not the pane.
  const awaitingYou = useMemo(() => awaitingYouCount(comments), [comments]);
  const orderedCommentIds = useMemo(() => sortedComments.map((c) => c.id), [sortedComments]);

  function moveFile(delta: number) {
    const fileList = orderedDiffFiles.map((f) => f.newPath || f.oldPath);
    if (fileList.length === 0) return;
    const cur = selectedFile ? fileList.indexOf(selectedFile) : -1;
    const next =
      cur === -1 ? (delta > 0 ? 0 : fileList.length - 1) : clamp(cur + delta, 0, fileList.length - 1);
    jumpToFile(fileList[next]);
  }
  function moveComment(delta: number) {
    if (orderedCommentIds.length === 0) return;
    const cur = activeComment != null ? orderedCommentIds.indexOf(activeComment) : -1;
    const next =
      cur === -1
        ? delta > 0
          ? 0
          : orderedCommentIds.length - 1
        : clamp(cur + delta, 0, orderedCommentIds.length - 1);
    jumpTo(orderedCommentIds[next]);
  }

  // Unmarking stays put: undoing a keystroke shouldn't also move you.
  function markReviewedAndAdvance() {
    if (!selectedFile || !reviewable) return;
    if (reviewedFiles.has(selectedFile)) {
      toggleReviewed(selectedFile, false);
      return;
    }
    toggleReviewed(selectedFile, true);
    const next = nextUnreviewed(orderedFilePaths, selectedFile, reviewedFiles);
    if (!next) return;
    // Marking collapses the card above the target; the jump re-aims per frame, so it lands anyway.
    jumpToFile(next);
  }

  // Steps the commit list as it reads, top to bottom: All, then newest to oldest.
  function moveCommit(delta: number) {
    const rows = ["", ...commits.map((c) => c.sha)];
    const cur = rows.indexOf(commit);
    const next = clamp((cur === -1 ? 0 : cur) + delta, 0, rows.length - 1);
    if (rows[next] !== commit) changeCommit(rows[next]);
  }

  useKeyboardShortcuts({
    enabled: !!review,
    modalOpen: showSettings || showLanguages || confirmingReset || showExport || showPrompts || showAddFile,
    settingsOpen: showSettings,
    loading,
    onNextFile: () => moveFile(1),
    onPrevFile: () => moveFile(-1),
    onNextComment: () => moveComment(1),
    onPrevComment: () => moveComment(-1),
    onExport: () => setShowExport(true),
    onReload: startReview,
    onMarkReviewed: markReviewedAndAdvance,
    onNewerCommit: () => moveCommit(-1),
    onOlderCommit: () => moveCommit(1),
    onOpenSettings: () => setShowSettings(true),
    onCloseSettings: () => setShowSettings(false),
    // Open the pane first; the input only exists on the frame after the commit.
    onFocusSearch: () => {
      if (leftOpen) explorerSearchRef.current?.focus();
      else {
        toggleLeft();
        requestAnimationFrame(() => explorerSearchRef.current?.focus());
      }
    },
    onToggleFilesPane: toggleLeft,
    onToggleCommentsPane: toggleRight,
    hasHighlight: highlight.term !== null,
    onNextMatch: highlight.next,
    onPrevMatch: highlight.prev,
    onDismissHighlight: highlight.clear,
  });

  return (
    <div className="app">
      <TopBar
        selection={{
          repo,
          repoOptions,
          onRepoChange: (v) => {
            changeRepo(v);
            setString(LS.repo, v);
          },
          head,
          headOptions,
          onHeadChange: changeHead,
          base,
          baseOptions,
          onBaseChange: (v) => {
            setBase(v);
            writeBasePref(repo, v);
          },
          baseRelevant: from === "all",
          from,
          fromOptions,
          onFromChange: changeFrom,
          commit,
          commitCount,
          headIsCurrent,
          baseIsHead,
          side,
          onSideChange: changeSide,
          loading,
          onReload: startReview,
        }}
        actions={{
          onShowPrompts: () => setShowPrompts(true),
          onShowExport: () => setShowExport(true),
          onReset: requestReset,
          onShowSettings: () => setShowSettings(true),
        }}
        status={{
          review,
          shortSha,
          baseSha,
          // `files`, not `allFiles`: the synthetic cards aren't changes this diff made.
          fileCount: files.length,
          stat: diffStat,
          // The export's count, so every comment on the review, whatever the view.
          openCommentCount: reviewComments.filter((c) => !c.resolved).length,
          canReset: hasReviewState,
        }}
      />

      {error && (
        <div className="error banner" role="alert">
          <span>{error}</span>
          <button
            className="banner-dismiss"
            onClick={() => setError(null)}
            title="Dismiss"
            aria-label="Dismiss error"
          >
            <IconX />
          </button>
        </div>
      )}

      {/* Not an error: nothing failed, the server just couldn't read the repo to judge staleness. */}
      {review?.annotationError && (
        <div className="warn banner" role="status">
          <span>
            {review.annotationError}. Comment staleness and reviewed marks aren’t being
            checked — what you see is the last saved state.
          </span>
        </div>
      )}

      {!review &&
        !error &&
        (!reposLoaded ? (
          <div className="empty">
            <span className="spinner" aria-hidden="true" />
            Loading…
          </div>
        ) : repos.length === 0 ? (
          <EmptyState
            icon={<IconFolder />}
            title="No git repositories found"
            hint="local-review serves every git repository directly under the folder it was started with. Restart it with -root pointing at a folder that contains some."
          />
        ) : branchesLoaded && branches.length === 0 ? (
          <EmptyState
            icon={<IconGitCommit />}
            title={`${repo} has no commits yet`}
            hint="There is nothing to review until the repository has at least one commit."
          />
        ) : (
          <EmptyState
            icon={<IconGitBranch />}
            title="Select a branch to start a review"
            hint="Pick the head branch you want to review in the toolbar above. The base defaults to the repository's main branch."
          />
        ))}

      {review && (
        <div className="main" ref={mainRef} style={{ gridTemplateColumns }}>
          <aside className={`explorer-column${leftOpen ? "" : " pane-collapsed"}`}>
            {!leftOpen && (
              <PaneRail label="Files" count={allFiles.length} side="left" onExpand={toggleLeft} />
            )}
            {leftOpen && (
              <CommitList
                commits={commits}
                selected={commit}
                onSelect={changeCommit}
                commentCounts={commitCommentCounts}
                truncated={commitsTruncated}
                open={commitsOpen}
                onToggle={() => {
                  setCommitsOpen(!commitsOpen);
                  setBool(LS.commitsOpen, !commitsOpen);
                }}
              />
            )}
            {leftOpen && (
              <FileExplorer
                files={allFiles}
                comments={comments}
                reviewed={shownReviewed}
                reviewable={reviewable}
                selected={selectedFile}
                onSelect={jumpToFile}
                onToggleReviewed={toggleReviewed}
                onToggleFolder={setReviewedPaths}
                onAddFile={() => setShowAddFile(true)}
                onCollapse={toggleLeft}
                searchRef={explorerSearchRef}
              />
            )}
          </aside>
          {/* Inert while shut: a drag would clamp the stored width back up to the minimum. */}
          <div
            className={`resizer${leftOpen ? "" : " resizer-inert"}`}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize files panel"
            aria-valuemin={160}
            aria-valuemax={560}
            aria-valuenow={leftW}
            tabIndex={leftOpen ? 0 : -1}
            onMouseDown={leftOpen ? (e) => startResize(e, "left") : undefined}
            onKeyDown={leftOpen ? (e) => onResizeKey(e, "left") : undefined}
          />
          <div className="diff-pane">
            {commit && <CommitHeader commit={commit} commits={commits} onSelect={changeCommit} />}
            <div className="diff-column" ref={diffColRef}>
              {allFiles.length === 0 && loading && (
                <div className="empty">
                  <span className="spinner" aria-hidden="true" />
                  Loading diff…
                </div>
              )}
              {allFiles.length === 0 && !loading && (
                <EmptyState
                  icon={<IconFileDiff />}
                  title="No changes to review"
                  hint={
                    commit
                      ? "This commit changes no file content — a merge resolved cleanly, or an empty commit."
                      : "Nothing differs between the two ends of this comparison. Widen it from the toolbar — a different base, an earlier commit to start from, or the staged / working-tree side."
                  }
                />
              )}
              <CommentIdsContext.Provider value={commentIds}>
                {orderedDiffFiles.map((f) => {
                  const path = f.newPath || f.oldPath;
                  const fileComments = commentsFor(commentsByPath, path);
                  return (
                    <LazyFile
                      key={path}
                      anchorId={`file-${path}`}
                      label={path}
                      estHeight={estHeight(f)}
                      rootRef={diffColRef}
                    >
                      <DiffView
                        file={f}
                        repo={repo}
                        headRef={viewRef}
                        baseRef={baseSha}
                        side={side}
                        comments={fileComments}
                        onAddComment={handleAddComment}
                        actions={commentActions}
                        reviewed={shownReviewed.has(path)}
                        reviewable={reviewable}
                        onToggleReviewed={toggleReviewed}
                        expandTarget={pathSignal(expandTarget, path)}
                        expandComment={commentSignal(expandComment, fileComments)}
                        showFullSignal={pathSignal(showFullSignal, path)}
                        activeComment={commentSignal(activeComment, fileComments)}
                        onError={setError}
                      />
                    </LazyFile>
                  );
                })}
              </CommentIdsContext.Provider>
            </div>
            {highlight.term && (
              <FindBar
                term={highlight.term}
                count={highlight.count}
                index={highlight.index}
                changedOnly={highlight.viewMode === "changed"}
                onNext={highlight.next}
                onPrev={highlight.prev}
                onShowFullFile={showFullFile}
                onClear={highlight.clear}
              />
            )}
          </div>
          <div
            className={`resizer${rightOpen ? "" : " resizer-inert"}`}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize comments panel"
            aria-valuemin={220}
            aria-valuemax={640}
            aria-valuenow={rightW}
            tabIndex={rightOpen ? 0 : -1}
            onMouseDown={rightOpen ? (e) => startResize(e, "right") : undefined}
            onKeyDown={rightOpen ? (e) => onResizeKey(e, "right") : undefined}
          />
          <aside className={`side-column${rightOpen ? "" : " pane-collapsed"}`}>
            {!rightOpen && (
              <PaneRail
                label="Comments"
                count={comments.length}
                side="right"
                onExpand={toggleRight}
              />
            )}
            {rightOpen && (
              <>
                <ReviewSummary
                  summary={review.summary}
                  onSave={setSummary}
                  onCollapse={toggleRight}
                />
                <CommentsPanel
                  comments={sortedComments}
                  total={comments.length}
                  awaitingYou={awaitingYou}
                  sort={commentSort}
                  onSortChange={(v) => {
                    setCommentSort(v);
                    setString(LS.commentSort, v);
                  }}
                  filter={commentFilter}
                  onFilterChange={setCommentFilter}
                  authors={commentAuthors}
                  onJump={jumpToComment}
                  onJumpToDraft={jumpToDraft}
                  fileOrder={orderedFilePaths}
                  onDelete={commentActions.onDelete}
                />
              </>
            )}
          </aside>
        </div>
      )}

      {showAddFile && review && (
        <AddFileModal
          repo={repo}
          headRef={viewRef}
          present={new Set(orderedFilePaths)}
          onSelect={openFile}
          onClose={() => setShowAddFile(false)}
        />
      )}

      {showExport && review && (
        <ExportModal reviewId={review.id} onClose={() => setShowExport(false)} />
      )}

      {showPrompts && review && (
        // Keyed on repo so a switch remounts the editor instead of carrying drafts across.
        <AgentPromptsModal
          key={repo}
          repo={repo}
          vars={{
            origin: window.location.origin,
            reviewId: review.id,
            headRef: review.headRef,
            baseRef: review.baseRef,
          }}
          onClose={() => setShowPrompts(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          onEditLanguages={() => {
            setShowSettings(false);
            setShowLanguages(true);
          }}
        />
      )}

      {showLanguages && (
        <LanguagesModal
          onClose={() => setShowLanguages(false)}
          onBack={() => {
            setShowLanguages(false);
            setShowSettings(true);
          }}
        />
      )}

      {confirmingReset && (
        <ResetConfirmModal
          commentCount={reviewComments.length}
          reviewedCount={reviewedFiles.size}
          hasSummary={!!review?.summary}
          onCancel={() => setConfirmingReset(false)}
          onConfirm={performReset}
        />
      )}

      <CommentRefPopover hovered={refHover} comments={reviewComments} />

      {pendingDelete.pending !== null && (
        <UndoToast
          key={pendingDelete.pending}
          message={`Deleted comment #${pendingDelete.pending}`}
          onUndo={pendingDelete.undo}
        />
      )}
    </div>
  );
}
