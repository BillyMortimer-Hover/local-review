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
	if got := Args("/r", "/r/f.go", 12); !slices.Equal(got, []string{"/r", "--goto", "/r/f.go:12"}) {
		t.Errorf("Args = %v", got)
	}
	if got := Args("/r", "/r/f.go", 0); !slices.Equal(got, []string{"/r", "--goto", "/r/f.go"}) {
		t.Errorf("Args without a line = %v", got)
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
	if err := Open(script, dir, dir+"/main.c", 7); err != nil {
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
	err := Open(filepath.Join(t.TempDir(), "missing"), t.TempDir(), "/x", 1)
	if err == nil || !strings.Contains(err.Error(), "start") {
		t.Errorf("Open of a missing command: %v", err)
	}
}
