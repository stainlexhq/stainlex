// Command module-zip writes the zip of a Go module that a module proxy serves (go.dev/ref/mod, "Module zip
// files"): go run main.go <folder> <module path>@<version> <zip file>.
package main

import (
	"archive/zip"
	"io/fs"
	"log"
	"os"
	"path/filepath"
)

func main() {
	folder, prefix := os.Args[1], os.Args[2]
	output, err := os.Create(os.Args[3])
	if err != nil {
		log.Fatal(err)
	}
	archive := zip.NewWriter(output)
	err = filepath.WalkDir(folder, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		name, err := filepath.Rel(folder, path)
		if err != nil {
			return err
		}
		content, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		file, err := archive.Create(prefix + "/" + filepath.ToSlash(name))
		if err != nil {
			return err
		}
		_, err = file.Write(content)
		return err
	})
	if err != nil {
		log.Fatal(err)
	}
	if err := archive.Close(); err != nil {
		log.Fatal(err)
	}
	if err := output.Close(); err != nil {
		log.Fatal(err)
	}
}
