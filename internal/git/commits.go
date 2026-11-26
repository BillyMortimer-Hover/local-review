package git

import (
	"strconv"
	"strings"
)

type Commit struct {
	SHA      string `json:"sha"`
	ShortSHA string `json:"shortSha"`
	Subject  string `json:"subject"`
	RelDate  string `json:"relDate"`
	// The message after the subject (git's %b), trimmed; "" for a one-line message.
	Body string `json:"body"`
}

// RecentCommits lists up to limit commits of base..ref, newest first (limit <= 0: all of them);
// an empty base lists ref's full ancestry.
//
// Records are NUL-terminated (-z) because a body runs over several lines, and a message can't
// hold a NUL. The body is the last field and split off with SplitN, so whatever it contains —
// even a stray \x1f — stays in it.
func (r *Repo) RecentCommits(base, ref string, limit int) ([]Commit, error) {
	rangeArg := ref
	if base != "" {
		rangeArg = base + ".." + ref
	}
	args := []string{"log", "-z", rangeArg, "--format=%H%x1f%h%x1f%s%x1f%cr%x1f%b"}
	if limit > 0 {
		args = append(args, "-n", strconv.Itoa(limit))
	}
	out, err := r.run(args...)
	if err != nil {
		return nil, err
	}
	commits := []Commit{}
	for _, rec := range strings.Split(out, "\x00") {
		rec = strings.TrimLeft(rec, "\n")
		if rec == "" {
			continue
		}
		f := strings.SplitN(rec, "\x1f", 5)
		if len(f) != 5 {
			continue
		}
		commits = append(commits, Commit{
			SHA: f[0], ShortSHA: f[1], Subject: f[2], RelDate: f[3],
			Body: strings.TrimSpace(f[4]),
		})
	}
	return commits, nil
}
