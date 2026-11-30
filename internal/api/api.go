// Package api wires the HTTP handlers over the git service and store.
package api

import (
	"net/http"

	"local-review/internal/editor"
	"local-review/internal/git"
	"local-review/internal/review"
	"local-review/internal/store"
	"local-review/internal/workspace"
)

type Server struct {
	Store *store.Store
	repos *workspace.Workspace
	hub   *hub
	watch *watchRegistry
	// One cache for the whole process: the poller re-reads a review every 1.5s, and the
	// diffs a re-anchor needs are the same ones every time until head moves.
	diffs *review.DiffCache
	// EditorCommand is -editor: the command that opens a file at a line, "" to look for VS Code.
	EditorCommand string
	// EditorWindow is -editor-window: reuse an open VS Code window (the zero value), or open the
	// repository's own.
	EditorWindow editor.Window
	// openEditor is editor.Open, swapped out by tests that must not launch anything.
	openEditor func(cmd string, w editor.Window, folder, file string, line int) error
}

func New(root string, st *store.Store) *Server {
	h := newHub()
	return &Server{
		Store: st,
		repos: workspace.New(root),
		hub:   h,
		watch: newWatchRegistry(h),
		diffs: review.NewDiffCache(),

		openEditor: editor.Open,
	}
}

// repoParam resolves the `repo` query param. Every failure here is the client naming a
// repo the server won't serve, so they are all 400s.
func (s *Server) repoParam(r *http.Request) (*git.Repo, error) {
	repo, err := s.repos.Open(r.URL.Query().Get("repo"))
	if err != nil {
		return nil, badRequest(err)
	}
	return repo, nil
}

// reviewRepo opens the repository a review's anchors are read against. Three mutation
// paths and the watcher need it, and each used to open it its own way — including two
// that quietly treated an unreadable review as "no repo".
func (s *Server) reviewRepo(reviewID int64) (*git.Repo, string, error) {
	repoPath, headRef, err := s.Store.ReviewRepoHead(reviewID)
	if err != nil {
		return nil, "", storeErr(err)
	}
	return git.New(repoPath), headRef, nil
}

// Routes wires every handler through handle(), so a failure is written in exactly one place.
func (s *Server) Routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/repos", handle(s.handleRepos))
	mux.HandleFunc("GET /api/branches", handle(s.handleBranches))
	mux.HandleFunc("GET /api/diff", handle(s.handleDiff))
	mux.HandleFunc("GET /api/files", handle(s.handleFiles))
	mux.HandleFunc("GET /api/commits", handle(s.handleCommits))
	mux.HandleFunc("GET /api/file", handle(s.handleFile))
	mux.HandleFunc("GET /api/blob", handle(s.handleBlob))
	mux.HandleFunc("POST /api/open-in-editor", handle(s.handleOpenInEditor))

	mux.HandleFunc("POST /api/reviews", handle(s.handleCreateReview))
	mux.HandleFunc("GET /api/reviews/{id}", handle(s.handleGetReview))
	mux.HandleFunc("GET /api/reviews/{id}/events", handle(s.handleEvents))
	mux.HandleFunc("POST /api/reviews/{id}/export", handle(s.handleExport))
	mux.HandleFunc("POST /api/reviews/{id}/export.md", handle(s.handleExportMarkdown))
	mux.HandleFunc("POST /api/reviews/{id}/reset", handle(s.handleResetReview))
	mux.HandleFunc("POST /api/reviews/{id}/reviewed", handle(s.handleSetReviewed))
	mux.HandleFunc("POST /api/reviews/{id}/summary", handle(s.handleSetSummary))

	mux.HandleFunc("POST /api/reviews/{id}/comments", handle(s.handleAddComment))
	mux.HandleFunc("GET /api/reviews/{id}/comments", handle(s.handleListComments))
	mux.HandleFunc("PATCH /api/comments/{id}", handle(s.handleUpdateComment))
	mux.HandleFunc("DELETE /api/comments/{id}", handle(s.handleDeleteComment))
	mux.HandleFunc("POST /api/comments/{id}/resolved", handle(s.handleSetResolved))

	mux.HandleFunc("POST /api/comments/{id}/replies", handle(s.handleAddReply))
	mux.HandleFunc("PATCH /api/replies/{id}", handle(s.handleUpdateReply))
	mux.HandleFunc("DELETE /api/replies/{id}", handle(s.handleDeleteReply))
}
