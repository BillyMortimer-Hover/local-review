// Package workspace confines the tool to one root directory. The package lists the git
// repositories under the root and resolves a repo name to a path proven to be inside the root.
// Every git-reading request passes through Open, so Open is the boundary that keeps a served
// instance from being talked into reading somewhere else on disk.
//
// A repo name is a slash-separated path. Under a root folder, the tool serves each repo
// directly under the folder, named by the repo directory. Under a root repository, the tool
// serves the root under the root's base name. The repos directly under a root repository are
// served too, with the root's base name as a prefix. In both shapes the tool also serves the
// checked-out submodules of a served repo, at any depth.
package workspace

import (
	"bufio"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"local-review/internal/git"
)

type Workspace struct {
	Root string
	// The repo field is non-empty when Root is a repo. The field is then the name of the
	// root repo and the prefix of every nested repo name.
	repo string
}

func New(root string) *Workspace {
	w := &Workspace{Root: root}
	if git.IsRepo(root) {
		w.repo = filepath.Base(root)
	}
	return w
}

// Entry is one repo-picker row. LastActivity is a local YYYY-MM-DD date, not a
// timestamp, so the order can't reshuffle through the working day; empty if undatable.
type Entry struct {
	Name         string `json:"name"`
	LastActivity string `json:"lastActivity"`
}

const activityDateLayout = "2006-01-02"

// Submodules are followed to at most maxDepth levels, so a symlink loop cannot run forever.
const maxDepth = 8

// The served repositories are listed in tree order, with the top-level repos
// newest-worked-in first. Each nested repo is listed directly after the parent repo.
func (w *Workspace) List() ([]Entry, error) {
	children, err := childDirs(w.Root)
	if err != nil {
		return nil, err
	}
	repos := []Entry{}
	if w.repo == "" {
		return w.appendNested(repos, w.Root, "", children, 0), nil
	}
	repos = append(repos, Entry{Name: w.repo, LastActivity: activityDate(w.Root)})
	return w.appendNested(repos, w.Root, w.repo, append(children, submodulePaths(w.Root)...), 1), nil
}

// appendNested appends each repo found at the given paths under dir, depth first. The
// submodules of a repo are listed directly after the repo. A path resolving outside the root is
// not listed.
func (w *Workspace) appendNested(repos []Entry, dir, prefix string, rels []string, depth int) []Entry {
	level := []Entry{}
	seen := map[string]bool{}
	for _, rel := range rels {
		abs := filepath.Join(dir, filepath.FromSlash(rel))
		if seen[rel] || !git.IsRepo(abs) || !w.confines(abs) {
			continue
		}
		seen[rel] = true
		level = append(level, Entry{Name: rel, LastActivity: activityDate(abs)})
	}
	// The order is by date (not timestamp) then name, so repos worked in on the same day
	// keep a stable order. A repo with an empty date is sorted last.
	sort.SliceStable(level, func(i, j int) bool {
		if level[i].LastActivity != level[j].LastActivity {
			return level[i].LastActivity > level[j].LastActivity
		}
		return level[i].Name < level[j].Name
	})
	for _, e := range level {
		abs := filepath.Join(dir, filepath.FromSlash(e.Name))
		if prefix != "" {
			e.Name = prefix + "/" + e.Name
		}
		repos = append(repos, e)
		if depth < maxDepth {
			repos = w.appendNested(repos, abs, e.Name, submodulePaths(abs), depth+1)
		}
	}
	return repos
}

// childDirs names the directories directly under dir, except the dot-directories. The
// caller keeps only the repos.
func childDirs(dir string) ([]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	names := []string{}
	for _, e := range entries {
		if e.IsDir() && !strings.HasPrefix(e.Name(), ".") {
			names = append(names, e.Name())
		}
	}
	return names, nil
}

// submodulePaths reads the submodule paths out of the .gitmodules file in dir. Reading the
// file is cheaper than running `git submodule status` once per repo. A path that could leave
// dir is dropped.
func submodulePaths(dir string) []string {
	f, err := os.Open(filepath.Join(dir, ".gitmodules"))
	if err != nil {
		return nil
	}
	defer f.Close()
	paths := []string{}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		key, val, ok := strings.Cut(sc.Text(), "=")
		if !ok || strings.TrimSpace(key) != "path" {
			continue
		}
		rel := strings.TrimSuffix(strings.Trim(strings.TrimSpace(val), `"`), "/")
		if validRel(rel) {
			paths = append(paths, rel)
		}
	}
	return paths
}

// validRel reports whether rel is a slash-separated path that stays under the starting
// directory and never enters a .git directory.
func validRel(rel string) bool {
	if rel == "" || strings.Contains(rel, `\`) || !filepath.IsLocal(filepath.FromSlash(rel)) {
		return false
	}
	for _, seg := range strings.Split(rel, "/") {
		if seg == "" || seg == "." || seg == ".." || seg == ".git" {
			return false
		}
	}
	return true
}

// confines reports whether abs is inside the root once the symlinks on both sides are
// resolved. git.IsRepo's Stat follows links, so a symlink under the root could otherwise
// point the tool at a repo outside the root.
func (w *Workspace) confines(abs string) bool {
	root, rootErr := filepath.EvalSymlinks(w.Root)
	resolved, resErr := filepath.EvalSymlinks(abs)
	if rootErr != nil || resErr != nil {
		return false
	}
	rel, err := filepath.Rel(root, resolved)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// activityDate dates a repo by its reflog's mtime — one stat, where reading the refs
// would spawn git per repo. A worktree or submodule has a gitlink .git file, so the reflog
// is looked for in the git directory named by that file, and .git is the fallback.
func activityDate(path string) string {
	dotGit := filepath.Join(path, ".git")
	gitDir := dotGit
	if b, err := os.ReadFile(dotGit); err == nil {
		if target, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "gitdir:"); ok {
			gitDir = strings.TrimSpace(target)
			if !filepath.IsAbs(gitDir) {
				gitDir = filepath.Join(path, gitDir)
			}
		}
	}
	for _, p := range []string{filepath.Join(gitDir, "logs", "HEAD"), dotGit} {
		if fi, err := os.Stat(p); err == nil {
			return fi.ModTime().Local().Format(activityDateLayout)
		}
	}
	return ""
}

// ErrInvalidName rejects a name that can't safely address a repo under the root. It is
// deliberately the same error for a traversal attempt and for a symlink escape, so the
// response never reports what does or doesn't exist outside the root.
var ErrInvalidName = errors.New("invalid repo name")

// Open resolves a repo name under the root. validRel is the path-traversal guard, and the
// symlink resolution in confines closes the rest. Any repository inside the root resolves,
// listed or not, since the root is the boundary.
func (w *Workspace) Open(name string) (*git.Repo, error) {
	if name == "" {
		return nil, errors.New("repo is required")
	}
	rel := name
	if w.repo != "" {
		if name == w.repo {
			return git.New(w.Root), nil
		}
		nested, ok := strings.CutPrefix(name, w.repo+"/")
		if !ok {
			return nil, ErrInvalidName
		}
		rel = nested
	}
	if !validRel(rel) {
		return nil, ErrInvalidName
	}
	abs := filepath.Join(w.Root, filepath.FromSlash(rel))
	if !git.IsRepo(abs) {
		return nil, errors.New("not a git repository: " + name)
	}
	if !w.confines(abs) {
		return nil, ErrInvalidName
	}
	return git.New(abs), nil
}
