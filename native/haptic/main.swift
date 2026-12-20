// lc-haptic: gives the Mac's trackpad a small tap, for the start box's mode wheel.
//
//   lc-haptic        reads lines from stdin: "tap" taps once (the "alignment" pattern, the click
//                    macOS gives when something snaps into place), "quit" ends. It also ends when
//                    stdin closes, so it never outlives the app. It prints nothing.
//
// A tap is only felt on a Force Touch trackpad (every MacBook since 2015, and the Magic Trackpad
// 2), with a finger on it. A mouse, or a Mac without one, simply feels nothing, and the helper
// never fails because of it. Whether macOS lets a helper with no window of its own tap while the
// app's window is in front is what the spike checks: it can only be told by feeling it.

import AppKit

// A program with no Dock icon and no window, but a live connection to the window server, which
// the haptic performer needs.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let performer = NSHapticFeedbackManager.defaultPerformer

DispatchQueue.global(qos: .userInteractive).async {
  while let line = readLine() {
    switch line.trimmingCharacters(in: .whitespacesAndNewlines) {
    case "tap":
      DispatchQueue.main.async {
        performer.perform(.alignment, performanceTime: .now)
      }
    case "quit":
      exit(0)
    default:
      break
    }
  }
  exit(0)
}

app.run()
