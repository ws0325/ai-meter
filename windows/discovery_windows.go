package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const wmPicker = 0x8046

func packageRoot(family string) string {
	dll := windows.NewLazySystemDLL("kernel32.dll")
	list := dll.NewProc("GetPackagesByPackageFamily")
	locate := dll.NewProc("GetPackagePathByFullName")
	if list.Find() != nil || locate.Find() != nil {
		return ""
	}
	var count, size uint32
	list.Call(uintptr(unsafe.Pointer(wide(family))), uintptr(unsafe.Pointer(&count)), 0, uintptr(unsafe.Pointer(&size)), 0)
	if count < 1 || count > 64 || size == 0 || size > 65536 {
		return ""
	}
	names := make([]*uint16, count)
	buf := make([]uint16, size)
	ret, _, _ := list.Call(uintptr(unsafe.Pointer(wide(family))), uintptr(unsafe.Pointer(&count)), uintptr(unsafe.Pointer(&names[0])), uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&buf[0])))
	if ret != 0 {
		return ""
	}
	for _, name := range names {
		path := make([]uint16, 32768)
		n := uint32(len(path))
		ok, _, _ := locate.Call(uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(&n)), uintptr(unsafe.Pointer(&path[0])))
		if ok == 0 {
			return windows.UTF16ToString(path)
		}
	}
	return ""
}

type cloudLocations struct {
	Installed   bool     `json:"installed"`
	Unavailable bool     `json:"unavailable"`
	Folders     []string `json:"folders"`
}

func findICloud() cloudLocations {
	home, _ := os.UserHomeDir()
	found := cloudLocations{Installed: packageRoot("AppleInc.iCloud_nzyj5cx40ttqa") != "", Folders: []string{}}
	seen := map[string]bool{}
	add := func(path string, registered bool) {
		path = strings.Trim(path, " \"")
		if strings.Contains(path, "%") {
			if p, err := registry.ExpandString(path); err == nil {
				path = p
			}
		}
		if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) {
			return
		}
		path = filepath.Clean(path)
		if filepath.Dir(path) == path {
			return
		}
		key := strings.ToLower(path)
		if seen[key] {
			return
		}
		seen[key] = true
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			found.Folders = append(found.Folders, path)
		} else if registered {
			found.Unavailable = true
		}
	}
	// SyncRootManager identifies redirected folders independent of the drive
	// letter. Read only the current user's root, not other profiles or files.
	user, _ := windows.GetCurrentProcessToken().GetTokenUser()
	for _, base := range []struct {
		h   registry.Key
		key string
	}{
		{registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\SyncRootManager`},
		{registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Explorer\SyncRootManager`},
		{registry.CURRENT_USER, `Software\SyncEngines\Providers`},
	} {
		key, err := registry.OpenKey(base.h, base.key, registry.READ|registry.WOW64_64KEY)
		if err != nil {
			continue
		}
		names, _ := key.ReadSubKeyNames(-1)
		for _, name := range names {
			lower := strings.ToLower(name)
			if !strings.Contains(lower, "icloud") || strings.Contains(lower, "photo") {
				continue
			}
			found.Installed = true
			if user != nil {
				if sub, err := registry.OpenKey(key, name+`\UserSyncRoots`, registry.QUERY_VALUE|registry.WOW64_64KEY); err == nil {
					p, _, _ := sub.GetStringValue(user.User.Sid.String())
					sub.Close()
					add(p, true)
				}
			}
			if sub, err := registry.OpenKey(key, name, registry.QUERY_VALUE|registry.WOW64_64KEY); err == nil {
				for _, field := range []string{"MountPoint", "UserFolder"} {
					v, _, _ := sub.GetStringValue(field)
					add(v, true)
				}
				sub.Close()
			}
		}
		key.Close()
	}
	for _, path := range []string{`Software\Apple Inc.\Internet Services\iCloudDrive`, `Software\Apple Inc.\iCloudDrive`, `Software\Apple Inc.\Internet Services\CloudDocs`} {
		if key, err := registry.OpenKey(registry.CURRENT_USER, path, registry.QUERY_VALUE); err == nil {
			found.Installed = true
			for _, field := range []string{"UserFolder", "RootPath", "MountPoint", "Path"} {
				v, _, _ := key.GetStringValue(field)
				add(v, true)
			}
			key.Close()
		}
	}
	add(os.Getenv("iCloudDrive"), false)
	for _, root := range []string{home, filepath.Join(home, "Documents")} {
		add(filepath.Join(root, "iCloudDrive"), false)
		add(filepath.Join(root, "iCloud Drive"), false)
	}
	drives, _ := windows.GetLogicalDrives()
	for c := 'C'; c <= 'Z'; c++ {
		if drives&(1<<(c-'A')) == 0 {
			continue
		}
		root := string(c) + ":\\"
		if windows.GetDriveType(wide(root)) != windows.DRIVE_FIXED {
			continue
		}
		add(filepath.Join(root, "iCloudDrive"), false)
		add(filepath.Join(root, "iCloud Drive"), false)
	}
	return found
}

// A modal folder picker must run after the WebView2 message callback returns.
func (d *desktopWindow) notifyPicker(id int64) { postMessage.Call(d.hwnd, wmPicker, uintptr(id), 0) }
func (d *desktopWindow) pickFolder(id int64) {
	var output [32768]uint16
	info := struct {
		owner, root     uintptr
		display, title  *uint16
		flags           uint32
		callback, param uintptr
		image           int32
	}{owner: d.hwnd, display: &output[0], title: wide(tr("选择同步文件夹")), flags: 0x51}
	shell := windows.NewLazySystemDLL("shell32.dll")
	item, _, _ := shell.NewProc("SHBrowseForFolderW").Call(uintptr(unsafe.Pointer(&info)))
	path := ""
	if item != 0 {
		ok, _, _ := shell.NewProc("SHGetPathFromIDListW").Call(item, uintptr(unsafe.Pointer(&output[0])))
		windows.NewLazySystemDLL("ole32.dll").NewProc("CoTaskMemFree").Call(item)
		if ok != 0 {
			path = windows.UTF16ToString(output[:])
		}
	}
	data, _ := json.Marshal(path)
	d.respond(wireReply{ID: id, Result: data})
}
