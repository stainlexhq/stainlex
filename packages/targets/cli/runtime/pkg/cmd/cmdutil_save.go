package cmd

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
)

// saveBody writes a body to the file at a path. A file that is there already stays as it is until the whole body has
// arrived, and nothing is left of a body that does not.
func saveBody(body io.Reader, path string) error {
	mode := newFileMode()
	info, err := os.Stat(path)
	switch {
	case err == nil && !info.Mode().IsRegular(), isOpenFilePath(path):
		return overwrite(body, path)
	case err == nil:
		// Only a file that the user may write is replaced.
		existing, err := os.OpenFile(path, os.O_WRONLY, 0)
		if err != nil {
			return err
		}
		_ = existing.Close()
		mode = info.Mode().Perm()
	case !errors.Is(err, fs.ErrNotExist):
		return overwrite(body, path)
	}
	target := followLinks(path)
	file, err := os.CreateTemp(folderOf(target), ".download-*")
	if err != nil {
		// The user may write the file, but not add one beside it. Otherwise this gives the error.
		return overwrite(body, path)
	}
	partial := &partialFile{file: file}
	if err := partial.receive(body); err != nil {
		partial.discard()
		return fmt.Errorf("%s was not saved: %w", path, err)
	}
	// Some file systems have no modes to change.
	_ = os.Chmod(file.Name(), mode)
	err = file.Close()
	if err == nil {
		err = os.Rename(file.Name(), target)
	}
	if err != nil {
		partial.discard()
		return fmt.Errorf("%s was not saved: %w", path, err)
	}
	return nil
}

// overwrite writes a body straight to what is at a path, such as a device or a named pipe.
func overwrite(body io.Reader, path string) error {
	// Opened for writing only, a named pipe waits for its reader.
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o666)
	if err != nil {
		return err
	}
	_, err = io.Copy(file, body)
	if err := errors.Join(err, file.Close()); err != nil {
		return fmt.Errorf("%s is incomplete: %w", path, err)
	}
	return nil
}

// isOpenFilePath tells whether a path stands for a file that is open already, such as /dev/stdout. The program that
// opened it would not see one that replaces it.
func isOpenFilePath(path string) bool {
	return strings.HasPrefix(path, "/dev/") || strings.HasPrefix(path, "/proc/")
}

// maxLinks is how many symbolic links are followed one after another, as on most systems.
const maxLinks = 40

// followLinks returns the path a symbolic link leads to, whether a file is there or not, or a path that is not one.
func followLinks(path string) string {
	for range maxLinks {
		next, err := os.Readlink(path)
		if err != nil {
			break
		}
		if !filepath.IsAbs(next) {
			next = folderOf(path) + next
		}
		path = next
	}
	return path
}

// folderOf returns the folder of a path, with a separator at the end. It keeps each .. of the path, which may follow a
// link.
func folderOf(path string) string {
	if folder, _ := filepath.Split(path); folder != "" {
		return folder
	}
	return "." + string(filepath.Separator)
}

// partialFile is a file that a body is arriving in.
type partialFile struct {
	file  *os.File
	mutex sync.Mutex // held while the file is written or closed
}

// Write writes a part of the body.
func (p *partialFile) Write(part []byte) (int, error) {
	p.mutex.Lock()
	defer p.mutex.Unlock()
	return p.file.Write(part)
}

// discard removes the file.
func (p *partialFile) discard() {
	p.mutex.Lock()
	defer p.mutex.Unlock()
	_ = p.file.Close()
	_ = os.Remove(p.file.Name())
}

// receive writes the body to the file. When a signal such as Ctrl+C ends the program meanwhile, the file is removed
// first.
func (p *partialFile) receive(body io.Reader) error {
	interrupts := make(chan os.Signal, 1)
	for _, ending := range []os.Signal{os.Interrupt, syscall.SIGTERM, syscall.SIGHUP} {
		// One that is ignored, as nohup does, must not end the program.
		if !signal.Ignored(ending) {
			signal.Notify(interrupts, ending)
		}
	}
	defer signal.Stop(interrupts)
	copied := make(chan error, 1)
	go func() {
		_, err := io.Copy(p, body)
		copied <- err
	}()
	select {
	case err := <-copied:
		return err
	case received := <-interrupts:
		p.discard()
		signal.Stop(interrupts)
		return endBy(received)
	}
}
