package git

// WorktreeLine says where line of path, as `from` has it, sits in the working tree's copy: from is
// a ref, or "" for the index. It is what lets a line seen on a commit, or on a branch that isn't
// checked out, open at the right place in the file on disk. A line the working tree no longer has
// lands where its replacement starts (exact is false); a path git sees no change to keeps its line.
func (r *Repo) WorktreeLine(from, path string, line int) (n int, exact bool, err error) {
	args := []string{"--", path}
	if from != "" {
		args = append([]string{from}, args...)
	}
	out, err := r.run(diffArgs(args...)...)
	if err != nil {
		return 0, false, err
	}
	files, err := parseDiff(out)
	if err != nil {
		return 0, false, err
	}
	if len(files) == 0 || line < 1 {
		return line, true, nil
	}
	hunks := files[0].Hunks
	if n, ok := MapOldLine(hunks, line); ok {
		return n, true, nil
	}
	// The line was deleted: the nearest survivor above it is followed by whatever replaced it.
	for k := line - 1; k >= 1; k-- {
		if n, ok := MapOldLine(hunks, k); ok {
			return n + 1, false, nil
		}
	}
	return 1, false, nil
}

// WorktreePath resolves path to its file on disk, confined to the repo and kept out of .git, with
// ErrNotFound when the working tree has no such file.
func (r *Repo) WorktreePath(path string) (string, error) {
	return r.worktreePath(path)
}
