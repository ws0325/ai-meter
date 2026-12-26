package main

import (
	"encoding/json"
	"golang.org/x/sys/windows"
	"path/filepath"
	"regexp"
)

type driveStatus struct {
	Total    int    `json:"total"`
	Uploaded int    `json:"uploaded"`
	Pending  int    `json:"pending"`
	Issue    string `json:"issue"`
}

var localDeviceID = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{3}$`)
var syncShard = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{3}\.(0|[1-9]\d{0,7})\.aim\.gz$`)

// Read the configured directory from our own service. The renderer cannot pass
// a directory to this bridge. Query Cloud Files attributes only, never hydrate.
func (d *desktopWindow) cloudStatus() driveStatus {
	var cfg struct{ Folder, Device string }
	if post(d.service, "icloud-local", &cfg) != nil || !filepath.IsAbs(cfg.Folder) || !localDeviceID.MatchString(cfg.Device) {
		return driveStatus{Issue: "unknown"}
	}
	return inspectDrive(cfg.Folder, cfg.Device)
}
func inspectDrive(folder, device string) driveStatus {
	stateFn := windows.NewLazySystemDLL("cldapi.dll").NewProc("CfGetPlaceholderStateFromAttributeTag")
	if stateFn.Find() != nil {
		return driveStatus{Issue: "unknown"}
	}
	var data windows.Win32finddata
	handle, err := windows.FindFirstFile(wide(filepath.Join(folder, device+".*.aim.gz")), &data)
	if err != nil {
		return driveStatus{Issue: "unknown"}
	}
	defer windows.FindClose(handle)
	var s driveStatus
	for {
		name := windows.UTF16ToString(data.FileName[:])
		if syncShard.MatchString(name) && name[:12] == device && data.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY == 0 {
			state, _, _ := stateFn.Call(uintptr(data.FileAttributes), uintptr(data.Reserved0))
			s.Total++
			// CF_PLACEHOLDER_STATE_PLACEHOLDER and CF_PLACEHOLDER_STATE_IN_SYNC.
			// A plain file has no provider confirmation at all.
			if uint32(state) != 0xffffffff && state&1 != 0 {
				if state&8 != 0 {
					s.Uploaded++
				} else {
					s.Pending++
				}
			}
		}
		if err = windows.FindNextFile(handle, &data); err != nil {
			break
		}
	}
	if err != windows.ERROR_NO_MORE_FILES {
		s.Issue = "unknown"
	}
	return s
}
func (s driveStatus) reply(id int64) wireReply {
	data, _ := json.Marshal(s)
	return wireReply{ID: id, Result: data}
}
