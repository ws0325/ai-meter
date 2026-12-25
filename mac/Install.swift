import Darwin
import Foundation

// Swap the complete signed bundle. Never rewrite a running executable in place.
let staged = CommandLine.arguments[1]
let destination = CommandLine.arguments[2]
let fs = FileManager.default
if fs.fileExists(atPath: destination) {
  guard Bundle(path: destination)?.bundleIdentifier == "local.aimeter.desktop" else {
    fatalError("目标位置已有其他应用，已保留原文件。")
  }
  if renamex_np(staged, destination, UInt32(RENAME_SWAP)) != 0 {
    perror("renamex_np")
    exit(1)
  }
} else {
  try fs.moveItem(atPath: staged, toPath: destination)
}
