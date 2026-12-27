package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// limit is how long the probe may take, and the console around it.
const limit = 20 * time.Second

// program is the probe, built once for every test.
var program string

// TestMain also plays the shell of a console: it writes the console's modes from before and after the probe to the
// file STARTUP_PROBE_RESULT names.
func TestMain(m *testing.M) {
	if result := os.Getenv("STARTUP_PROBE_RESULT"); result != "" {
		before := readModes()
		command := exec.Command(os.Getenv("STARTUP_PROBE_PROGRAM"), strings.Fields(os.Getenv("STARTUP_PROBE_ARGS"))...)
		command.Stdin, command.Stdout, command.Stderr = os.Stdin, os.Stdout, os.Stderr
		_ = command.Run()
		text := fmt.Sprintf("%s\n%s\n%d", before, readModes(), command.ProcessState.ExitCode())
		if err := os.WriteFile(result, []byte(text), 0o600); err != nil {
			panic(err)
		}
		os.Exit(0)
	}
	folder, err := os.MkdirTemp("", "startup-probe-")
	if err != nil {
		panic(err)
	}
	program = filepath.Join(folder, "startup-probe.exe")
	if output, err := exec.Command("go", "build", "-o", program, ".").CombinedOutput(); err != nil {
		panic(fmt.Sprintf("%v: %s", err, output))
	}
	code := m.Run()
	_ = os.RemoveAll(folder)
	os.Exit(code)
}

// readModes returns the modes of the console's input and output.
func readModes() string {
	var input, output uint32
	if err := windows.GetConsoleMode(windows.Handle(os.Stdin.Fd()), &input); err != nil {
		return err.Error()
	}
	if err := windows.GetConsoleMode(windows.Handle(os.Stdout.Fd()), &output); err != nil {
		return err.Error()
	}
	return fmt.Sprintf("input %#x, output %#x", input, output)
}

// requireNoError ends a test on an error.
func requireNoError(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// startConsole starts this test binary in a console of its own, and returns its process, what types in the console and
// what shows its screen.
func startConsole(t *testing.T) (process windows.Handle, keys *os.File, shown *os.File) {
	t.Helper()
	input, keys, err := os.Pipe()
	requireNoError(t, err)
	shown, output, err := os.Pipe()
	requireNoError(t, err)
	var console windows.Handle
	size := windows.Coord{X: 80, Y: 10}
	requireNoError(t, windows.CreatePseudoConsole(size, windows.Handle(input.Fd()), windows.Handle(output.Fd()), 0, &console))
	t.Cleanup(func() {
		windows.ClosePseudoConsole(console)
		for _, file := range []*os.File{input, keys, output, shown} {
			file.Close()
		}
	})
	attributes, err := windows.NewProcThreadAttributeList(1)
	requireNoError(t, err)
	defer attributes.Delete()
	// The attribute's value is the console's handle itself, in the place of a pointer.
	value := *(*unsafe.Pointer)(unsafe.Pointer(&console))
	requireNoError(t, attributes.Update(windows.PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, value, unsafe.Sizeof(console)))
	startup := windows.StartupInfoEx{ProcThreadAttributeList: attributes.List()}
	startup.Cb = uint32(unsafe.Sizeof(startup))
	// Without this, the process gets the handles of the test in place of the console's.
	startup.Flags = windows.STARTF_USESTDHANDLES
	binary, err := os.Executable()
	requireNoError(t, err)
	path, err := windows.UTF16PtrFromString(binary)
	requireNoError(t, err)
	var started windows.ProcessInformation
	requireNoError(t, windows.CreateProcess(
		path, nil, nil, nil, false, windows.EXTENDED_STARTUPINFO_PRESENT, nil, nil, &startup.StartupInfo, &started,
	))
	_ = windows.CloseHandle(started.Thread)
	t.Cleanup(func() { _ = windows.CloseHandle(started.Process) })
	return started.Process, keys, shown
}

// TestTheExplorerLeavesTheConsoleAsItWas compares the console's modes from before the probe with those after it.
func TestTheExplorerLeavesTheConsoleAsItWas(t *testing.T) {
	tests := map[string]struct {
		args string
		code string // the exit code
	}{
		"the user quits": {"show explore", "0"},
		"a panic":        {"list", "2"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			result := filepath.Join(t.TempDir(), "result")
			t.Setenv("STARTUP_PROBE_RESULT", result)
			t.Setenv("STARTUP_PROBE_PROGRAM", program)
			t.Setenv("STARTUP_PROBE_ARGS", test.args)
			process, keys, shown := startConsole(t)
			go func() {
				written := ""
				buffer := make([]byte, 4096)
				for {
					count, err := shown.Read(buffer)
					if err != nil {
						return
					}
					if written += string(buffer[:count]); test.code == "0" && strings.Contains(written, "quit") {
						written = ""
						_, _ = keys.WriteString("q")
					}
				}
			}()
			event, err := windows.WaitForSingleObject(process, uint32(limit.Milliseconds()))
			requireNoError(t, err)
			if event != windows.WAIT_OBJECT_0 {
				_ = windows.TerminateProcess(process, 1)
				t.Fatalf("still running after %v", limit)
			}
			text, err := os.ReadFile(result)
			requireNoError(t, err)
			lines := strings.Split(string(text), "\n")
			if !strings.HasPrefix(lines[0], "input ") || lines[0] != lines[1] {
				t.Errorf("the modes were %s, and are %s", lines[0], lines[1])
			}
			if lines[2] != test.code {
				t.Errorf("the exit code is %s, want %s", lines[2], test.code)
			}
		})
	}
}
