package editor

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestArgs(t *testing.T) {
	cases := []struct {
		w    Window
		line int
		want []string
	}{
		{WindowReuse, 12, []string{"--reuse-window", "--goto", "/r/f.go:12"}},
		{WindowReuse, 0, []string{"--reuse-window", "--goto", "/r/f.go"}},
		{WindowProject, 12, []string{"/r", "--goto", "/r/f.go:12"}},
		{WindowProject, 0, []string{"/r", "--goto", "/r/f.go"}},
	}
	for _, c := range cases {
		if got := Args(c.w, "/r", "/r/f.go", c.line); !slices.Equal(got, c.want) {
			t.Errorf("Args(%s, L%d) = %v, want %v", c.w, c.line, got, c.want)
		}
	}
}

func TestParseWindow(t *testing.T) {
	for in, want := range map[string]Window{"": WindowReuse, "reuse": WindowReuse, "project": WindowProject} {
		if got, err := ParseWindow(in); err != nil || got != want {
			t.Errorf("ParseWindow(%q) = %q, %v, want %q", in, got, err, want)
		}
	}
	if _, err := ParseWindow("new"); err == nil {
		t.Error("ParseWindow accepted an unknown mode")
	}
}

func TestFindConfigured(t *testing.T) {
	if p, err := Find("/bin/sh"); err != nil || p != "/bin/sh" {
		t.Errorf("Find(/bin/sh) = %q, %v", p, err)
	}
	if _, err := Find("definitely-not-an-editor-on-this-machine"); err == nil {
		t.Error("Find of a missing command succeeded")
	}
}

// Open runs the command with the folder and file:line and doesn't wait for it to finish.
func TestOpenRunsTheCommand(t *testing.T) {
	dir := t.TempDir()
	out := filepath.Join(dir, "args")
	script := filepath.Join(dir, "fake-code")
	body := "#!/bin/sh\nprintf '%s\\n' \"$@\" > " + out + ".tmp && mv " + out + ".tmp " + out + "\n"
	if err := os.WriteFile(script, []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := Open(script, WindowProject, dir, dir+"/main.c", 7); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		b, err := os.ReadFile(out)
		if err == nil {
			want := dir + "\n--goto\n" + dir + "/main.c:7\n"
			if string(b) != want {
				t.Errorf("args = %q, want %q", b, want)
			}
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the editor command never ran")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestOpenReportsACommandThatCannotStart(t *testing.T) {
	err := Open(filepath.Join(t.TempDir(), "missing"), WindowReuse, t.TempDir(), "/x", 1)
	if err == nil || !strings.Contains(err.Error(), "start") {
		t.Errorf("Open of a missing command: %v", err)
	}
}
