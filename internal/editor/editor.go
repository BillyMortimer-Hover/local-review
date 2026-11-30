// Package editor opens a file at a line in the reviewer's editor: VS Code, through its `code` CLI.
package editor

import (
	"bytes"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// ErrNoEditor says no command was found to open files with.
var ErrNoEditor = errors.New("no editor found: put VS Code's `code` command on PATH, or start local-review with -editor <command>")

// Under WSL the Windows PATH is often not inherited, but the Windows install's own bin/code script
// still works from here: it is what opens a Linux path in VS Code's WSL remote.
var wslCandidates = []string{
	"/mnt/c/Users/*/AppData/Local/Programs/Microsoft VS Code/bin/code",
	"/mnt/c/Program Files/Microsoft VS Code/bin/code",
}

// Find names the command to run: the configured one (a name looked up on PATH, or a path), else
// `code` on PATH, else under WSL the Windows install's bin/code. It is asked on every open, so an
// editor installed while the server runs is found without a restart.
func Find(configured string) (string, error) {
	if configured != "" {
		p, err := exec.LookPath(configured)
		if err != nil {
			return "", fmt.Errorf("editor %q: %w", configured, err)
		}
		return p, nil
	}
	if p, err := exec.LookPath("code"); err == nil {
		return p, nil
	}
	if isWSL() {
		for _, pattern := range wslCandidates {
			matches, _ := filepath.Glob(pattern)
			for _, m := range matches {
				if info, err := os.Stat(m); err == nil && info.Mode().IsRegular() {
					return m, nil
				}
			}
		}
	}
	return "", ErrNoEditor
}

func isWSL() bool {
	if os.Getenv("WSL_DISTRO_NAME") != "" {
		return true
	}
	b, err := os.ReadFile("/proc/sys/kernel/osrelease")
	return err == nil && strings.Contains(strings.ToLower(string(b)), "microsoft")
}

// Args is the command line after the command: the repository folder, so VS Code opens (or focuses)
// the window holding the project and its language servers see the whole of it, then the file at
// the line. Both paths are absolute, so neither can read as a flag. A line under 1 opens the file
// at the top.
func Args(folder, file string, line int) []string {
	target := file
	if line >= 1 {
		target = fmt.Sprintf("%s:%d", file, line)
	}
	return []string{folder, "--goto", target}
}

// Open starts the editor without waiting for it: the CLI may stay up while VS Code starts, and the
// request shouldn't. A failure past the start is only logged, since the response has gone by then.
func Open(cmd, folder, file string, line int) error {
	c := exec.Command(cmd, Args(folder, file, line)...)
	c.Dir = folder
	var stderr bytes.Buffer
	c.Stderr = &stderr
	if err := c.Start(); err != nil {
		return fmt.Errorf("start %s: %w", cmd, err)
	}
	go func() {
		if err := c.Wait(); err != nil {
			log.Printf("editor %s: %v: %s", cmd, err, strings.TrimSpace(stderr.String()))
		}
	}()
	return nil
}
