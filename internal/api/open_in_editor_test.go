package api

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"

	"local-review/internal/editor"
)

type opened struct {
	cmd    string
	window editor.Window
	folder string
	file   string
	line   int
}

// A branch commit that pushes f.txt down a line, and a working tree that pushes it down another and
// rewrites "b": a line read on the commit, the index or main must each land on its working-tree twin.
func editorFixture(t *testing.T) (r *testRepo, s *Server, feature string, got *[]opened) {
	r = newRepo(t)
	r.write("f.txt", "a\nb\nc\nd\ne\n")
	r.commitAll("init")
	r.git("checkout", "-q", "-b", "feature")
	r.write("f.txt", "top\na\nb\nc\nd\ne\n")
	feature = r.commitAll("feature")
	r.write("f.txt", "new1\ntop\na\nB2\nc\nd\ne\n")

	s = r.server()
	s.EditorCommand = "/bin/true"
	got = &[]opened{}
	s.openEditor = func(cmd string, w editor.Window, folder, file string, line int) error {
		*got = append(*got, opened{cmd, w, folder, file, line})
		return nil
	}
	return r, s, feature, got
}

func TestOpenInEditorMapsTheLineOntoTheWorkingTree(t *testing.T) {
	r, s, feature, got := editorFixture(t)
	cases := []struct {
		name      string
		side, ref string
		line      int
		want      int
		exact     bool
	}{
		{"head at the commit", "head", feature, 4, 5, true},               // "c"
		{"head at main", "head", "main", 3, 5, true},                      // "c"
		{"a line the working tree rewrote", "head", feature, 3, 4, false}, // "b" → where "B2" is
		{"the index", "index", "", 1, 2, true},                            // "top"
		{"the working tree as is", "worktree", "", 4, 4, true},
		{"no line", "head", feature, 0, 0, true},
	}
	for _, c := range cases {
		rec := postJSON(t, s.handleOpenInEditor, 0, map[string]any{
			"repo": r.name, "path": "f.txt", "line": c.line, "side": c.side, "ref": c.ref,
		})
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status %d: %s", c.name, rec.Code, rec.Body.String())
		}
		var resp openInEditorResp
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		if resp.Line != c.want || resp.Exact != c.exact {
			t.Errorf("%s: L%d exact=%v, want L%d exact=%v", c.name, resp.Line, resp.Exact, c.want, c.exact)
		}
		last := (*got)[len(*got)-1]
		if last.line != c.want {
			t.Errorf("%s: editor got L%d, want L%d", c.name, last.line, c.want)
		}
	}

	dir, _ := filepath.EvalSymlinks(r.dir)
	last := (*got)[0]
	if last.cmd != "/bin/true" || last.folder != dir || last.file != filepath.Join(dir, "f.txt") {
		t.Errorf("editor opened %+v, want /bin/true on %s/f.txt in %s", last, dir, dir)
	}
	// Unconfigured, an open window is reused; -editor-window project is passed through.
	if last.window != editor.WindowReuse {
		t.Errorf("default window = %q, want %q", last.window, editor.WindowReuse)
	}
	s.EditorWindow = editor.WindowProject
	postJSON(t, s.handleOpenInEditor, 0, map[string]any{"repo": r.name, "path": "f.txt", "line": 1, "side": "worktree"})
	if w := (*got)[len(*got)-1].window; w != editor.WindowProject {
		t.Errorf("configured window = %q, want %q", w, editor.WindowProject)
	}
}

func TestOpenInEditorRefusals(t *testing.T) {
	r, s, feature, got := editorFixture(t)
	r.write("gone.txt", "x\n")
	r.commitAll("adds gone.txt")
	r.remove("gone.txt")

	cases := []struct {
		name string
		body map[string]any
		code int
	}{
		{"a file the working tree lacks", map[string]any{"path": "gone.txt", "line": 1}, http.StatusNotFound},
		{"a path out of the repo", map[string]any{"path": "../x", "line": 1}, http.StatusBadRequest},
		{"a path into .git", map[string]any{"path": ".git/config", "line": 1}, http.StatusBadRequest},
		{"a flag-shaped ref", map[string]any{"path": "f.txt", "line": 1, "ref": "-x"}, http.StatusBadRequest},
		{"a negative line", map[string]any{"path": "f.txt", "line": -1, "ref": feature}, http.StatusBadRequest},
		{"an unknown side", map[string]any{"path": "f.txt", "line": 1, "side": "nope"}, http.StatusBadRequest},
		{"a repo outside the root", map[string]any{"repo": "..", "path": "f.txt", "line": 1}, http.StatusBadRequest},
	}
	for _, c := range cases {
		body := map[string]any{"repo": r.name, "side": "head", "ref": "HEAD"}
		for k, v := range c.body {
			body[k] = v
		}
		if rec := postJSON(t, s.handleOpenInEditor, 0, body); rec.Code != c.code {
			t.Errorf("%s: status %d, want %d (%s)", c.name, rec.Code, c.code, rec.Body.String())
		}
	}

	s.EditorCommand = "definitely-not-an-editor-on-this-machine"
	rec := postJSON(t, s.handleOpenInEditor, 0, map[string]any{"repo": r.name, "path": "f.txt", "line": 1, "side": "worktree"})
	if rec.Code != http.StatusNotImplemented {
		t.Errorf("no editor: status %d, want 501 (%s)", rec.Code, rec.Body.String())
	}
	if len(*got) != 0 {
		t.Errorf("an editor was launched for a refused request: %+v", *got)
	}
}
