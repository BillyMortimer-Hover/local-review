package api

import (
	"errors"
	"net/http"
	"os"

	"local-review/internal/editor"
	"local-review/internal/git"
	"local-review/internal/store"
)

type openInEditorReq struct {
	Repo string `json:"repo"`
	Path string `json:"path"`
	Line int    `json:"line"`
	// The side and ref the line was read on, so it can be mapped onto the working tree's copy.
	Side string `json:"side"`
	Ref  string `json:"ref"`
}

type openInEditorResp struct {
	Path  string `json:"path"`
	Line  int    `json:"line"`
	Exact bool   `json:"exact"`
}

// handleOpenInEditor opens a repository file in the reviewer's editor at the line they were looking
// at. The editor edits the working tree, so a line read on a commit or the index is first mapped
// through the diff to there; a line the working tree has since deleted opens where its replacement
// starts, and the response says so (exact false).
func (s *Server) handleOpenInEditor(w http.ResponseWriter, r *http.Request) error {
	req, err := decodeBody[openInEditorReq](w, r)
	if err != nil {
		return err
	}
	repo, err := s.repos.Open(req.Repo)
	if err != nil {
		return badRequest(err)
	}
	if err := validPath(req.Path); err != nil {
		return err
	}
	if req.Line < 0 {
		return badRequestf("invalid line %d", req.Line)
	}
	side, err := sideOf(req.Side)
	if err != nil {
		return err
	}

	line, exact := req.Line, true
	if line > 0 && side != store.SideWorktree {
		from := ""
		if side.IsHead() {
			if err := validRef(req.Ref); err != nil {
				return err
			}
			from = req.Ref
		}
		if line, exact, err = repo.WorktreeLine(from, req.Path, line); err != nil {
			return err
		}
	}

	file, err := repo.WorktreePath(req.Path)
	if errors.Is(err, git.ErrNotFound) {
		return notFoundf("%s does not exist in the working tree", req.Path)
	}
	if err != nil {
		return badRequest(err)
	}
	if info, err := os.Stat(file); err != nil || !info.Mode().IsRegular() {
		return notFoundf("%s is not a file in the working tree", req.Path)
	}

	cmd, err := editor.Find(s.EditorCommand)
	if err != nil {
		return &statusError{http.StatusNotImplemented, err}
	}
	window := s.EditorWindow
	if window == "" {
		window = editor.WindowReuse
	}
	if err := s.openEditor(cmd, window, repo.Path, file, line); err != nil {
		return err
	}
	return writeJSON(w, openInEditorResp{Path: req.Path, Line: line, Exact: exact})
}
