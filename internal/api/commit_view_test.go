package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"local-review/internal/store"
)

// A branch of three commits over main, each touching f.txt, so a commit's own version of the
// file differs from head's and a line comment there has to be mapped to be found on head.
func commitViewFixture(t *testing.T) (r *testRepo, s *Server, first, second, third string) {
	r = newRepo(t)
	r.write("f.txt", "a\nb\nc\n")
	r.commitAll("init")
	r.git("checkout", "-q", "-b", "feature")
	r.write("f.txt", "a\nb\nc\nd\n")
	r.write("one.txt", "1\n")
	first = r.commitAll("first")
	r.write("f.txt", "top\na\nb\nc\nd\n") // shifts every line of f.txt down by one
	r.write("two.txt", "2\n")
	second = r.commitAll("second")
	r.write("three.txt", "3\n")
	third = r.commitAll("third")
	return r, r.server(), first, second, third
}

// ?commit= is that one commit against its parent, whatever from/uncommitted say.
func TestHandleDiffCommitIsOneCommitsOwnChanges(t *testing.T) {
	r, s, first, second, _ := commitViewFixture(t)
	r.write("dirty.txt", "x\n") // the uncommitted axis must not leak in

	cases := []struct {
		name, commit string
		want         []string
	}{
		{"first", first, []string{"f.txt", "one.txt"}},
		{"second", second, []string{"f.txt", "two.txt"}},
	}
	for _, c := range cases {
		code, d := getDiff(t, s, "repo="+r.name+"&head=feature&uncommitted=true&from=all&commit="+c.commit)
		if code != http.StatusOK {
			t.Fatalf("%s: status %d", c.name, code)
		}
		if got := newPaths(d); !eqStrings(got, c.want) {
			t.Errorf("%s: files = %v, want %v", c.name, got, c.want)
		}
		if parent := strings.TrimSpace(r.git("rev-parse", c.commit+"^")); d.Base != parent {
			t.Errorf("%s: base = %q, want the parent %q", c.name, d.Base, parent)
		}
		if d.Head != c.commit {
			t.Errorf("%s: head = %q, want the commit %q", c.name, d.Head, c.commit)
		}
	}

	if code, _ := getDiff(t, s, "repo="+r.name+"&head=feature&commit=nope"); code != http.StatusBadRequest {
		t.Errorf("unknown commit: status %d, want 400", code)
	}
	if code, _ := getDiff(t, s, "repo="+r.name+"&head=feature&commit=-x"); code != http.StatusBadRequest {
		t.Errorf("flag-shaped commit: status %d, want 400", code)
	}
}

// A comment on a commit's own diff is captured from that commit, remembers it, and is tracked onto
// head through the later commits like any head comment: line 4 of f.txt at `first` is "d", which
// `second` pushes to line 5.
func TestCommentOnACommitIsCapturedThereAndTrackedToHead(t *testing.T) {
	r, s, first, _, third := commitViewFixture(t)
	rev, err := s.Store.CreateOrGetReview(r.dir, "main", "feature", third)
	if err != nil {
		t.Fatal(err)
	}

	rec := postJSON(t, s.handleAddComment, rev.ID, map[string]any{
		"filePath": "f.txt", "startLine": 4, "endLine": 4, "body": "x", "commit": first,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("add: status %d: %s", rec.Code, rec.Body.String())
	}
	var c store.Comment
	if err := json.Unmarshal(rec.Body.Bytes(), &c); err != nil {
		t.Fatal(err)
	}
	if c.Snippet != "d" {
		t.Errorf("snippet = %q, want %q (read at the commit, not head)", c.Snippet, "d")
	}
	if c.ViewCommit != first || c.CommitSHA != first {
		t.Errorf("viewCommit = %q, commitSha = %q, want both %q", c.ViewCommit, c.CommitSHA, first)
	}
	if c.AnchorStatus != store.AnchorMoved || c.CurrentStartLine != 5 {
		t.Errorf("on head: %s at L%d, want moved to L5", c.AnchorStatus, c.CurrentStartLine)
	}

	// The read path agrees, and keeps the stored lines in the commit's numbering.
	got := getReview(t, s, rev.ID).Comments[0]
	if got.ViewCommit != first || got.StartLine != 4 || got.CurrentStartLine != 5 {
		t.Errorf("read back: viewCommit %q L%d → L%d, want %q L4 → L5", got.ViewCommit, got.StartLine, got.CurrentStartLine, first)
	}

	// A re-anchor keeps reading at the commit, not head (where line 2 is "a", not "b").
	upd := postJSON(t, s.handleUpdateComment, c.ID, map[string]any{"startLine": 2, "endLine": 2})
	if upd.Code != http.StatusOK {
		t.Fatalf("update: status %d: %s", upd.Code, upd.Body.String())
	}
	var u store.Comment
	_ = json.Unmarshal(upd.Body.Bytes(), &u)
	if u.Snippet != "b" || u.CommitSHA != first {
		t.Errorf("re-anchored: snippet %q at %q, want \"b\" at %q", u.Snippet, u.CommitSHA, first)
	}
}

func TestCommentOnACommitRejectsWhatIsNotOnTheBranch(t *testing.T) {
	r, s, first, _, third := commitViewFixture(t)
	r.git("checkout", "-q", "main")
	r.write("other.txt", "o\n")
	offBranch := r.commitAll("off the branch")
	rev, err := s.Store.CreateOrGetReview(r.dir, "main", "feature", third)
	if err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name string
		body map[string]any
	}{
		{"a commit off the branch", map[string]any{"commit": offBranch}},
		{"an unknown commit", map[string]any{"commit": "deadbeef"}},
		{"a flag-shaped commit", map[string]any{"commit": "-x"}},
		{"an uncommitted side", map[string]any{"commit": first, "side": "worktree"}},
	}
	for _, c := range cases {
		body := map[string]any{"filePath": "f.txt", "startLine": 1, "endLine": 1, "body": "x"}
		for k, v := range c.body {
			body[k] = v
		}
		if rec := postJSON(t, s.handleAddComment, rev.ID, body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status %d, want 400 (%s)", c.name, rec.Code, rec.Body.String())
		}
	}
}

// The commit list carries each message's body for the commit header: several paragraphs kept whole,
// "" for a one-line message, and records still split right around a body that spans lines.
func TestHandleCommitsCarriesTheMessageBody(t *testing.T) {
	r := newRepo(t)
	r.write("base.txt", "b\n")
	r.commitAll("base")
	r.git("checkout", "-q", "-b", "feature")
	r.git("commit", "-q", "--allow-empty", "-m", "one-liner")
	body := "Why this change:\n\n- first point\n- second point\n\nRefs: PROJ-1234"
	r.git("commit", "-q", "--allow-empty", "-m", "with a body", "-m", body)
	r.git("commit", "-q", "--allow-empty", "-m", "odd body", "-m", "has a \x1f unit separator")
	s := r.server()

	_, c := getCommits(t, s, "repo="+r.name+"&ref=feature&base=main&limit=all")
	if got := subjects(c); !eqStrings(got, []string{"odd body", "with a body", "one-liner"}) {
		t.Fatalf("subjects = %v", got)
	}
	if c.Commits[0].Body != "has a \x1f unit separator" {
		t.Errorf("odd body = %q", c.Commits[0].Body)
	}
	if c.Commits[1].Body != body {
		t.Errorf("body = %q, want %q", c.Commits[1].Body, body)
	}
	if c.Commits[2].Body != "" {
		t.Errorf("one-liner body = %q, want empty", c.Commits[2].Body)
	}
}
