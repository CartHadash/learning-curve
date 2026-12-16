// lc-pdftext: reads PDFs for Learning Curve with macOS's PDFKit, one page at a time, so even a
// 200 MB textbook never has to be loaded whole. Read-only. Prints JSON on stdout.
//
//   lc-pdftext info <file>               {"pages":N,"outline":[{"title":"…","page":n},…]}
//   lc-pdftext pages <file> <from> <to>  one JSON object per line: {"page":n,"text":"…"} (1-based, inclusive)
//   lc-pdftext ocr <file> <from> <to> [fast|accurate]
//                                        the same, but the text is recognised from a picture of each page
//                                        (for scans with no text layer), with macOS's on-device Vision
//   lc-pdftext render <file> <page> <out.jpg> [longSide]
//                                        draws one page to a JPEG; prints {"width":w,"height":h}
//   lc-pdftext lines <file> <page>       one JSON object per text line, top to bottom:
//                                        {"text":"…","top":t,"bottom":b} (0 = page top, 1 = page bottom)
//   lc-pdftext ocr-image <file>          a photo (PNG, JPEG, HEIC, WebP) read as one page: {"page":1,"text":"…"}
//   lc-pdftext render-image <file> <out.jpg> [longSide]
//                                        draws a photo, the right way up, to a JPEG; prints {"width":w,"height":h}
//
// Exit codes: 0 ok, 2 not a readable PDF or picture, 3 password-protected, 4 could not write the picture,
// 64 bad usage.
import Foundation
import ImageIO
import PDFKit
import Vision

func fail(_ message: String, _ code: Int32) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(code)
}

func printJSON(_ object: Any) {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes]) else { return }
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}

/// Draws a page on a white background, its longer side `longSide` pixels, the right way up.
func renderPage(_ page: PDFPage, longSide: CGFloat) -> CGImage? {
  let box = page.bounds(for: .mediaBox)
  let sideways = abs(page.rotation) % 180 == 90
  let w = sideways ? box.height : box.width, h = sideways ? box.width : box.height
  guard w > 0, h > 0 else { return nil }
  let scale = longSide / max(w, h)
  let width = Int((w * scale).rounded()), height = Int((h * scale).rounded())
  guard let ctx = CGContext(
    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
  else { return nil }
  ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
  ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
  ctx.scaleBy(x: scale, y: scale)
  page.draw(with: .mediaBox, to: ctx)  // applies the page's rotation and box offset
  return ctx.makeImage()
}

/// On-device text recognition (runs on the Neural Engine where there is one); lines in reading order.
func recognise(_ image: CGImage, fast: Bool) -> String {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = fast ? .fast : .accurate
  request.usesLanguageCorrection = !fast
  if #available(macOS 13.0, *) { request.automaticallyDetectsLanguage = true }
  do { try VNImageRequestHandler(cgImage: image, options: [:]).perform([request]) } catch { return "" }
  return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
}

/// A photo, turned the way its camera says (EXIF orientation), its longer side at most `longSide`.
func loadImage(_ path: String, longSide: Int) -> CGImage? {
  guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil) else { return nil }
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: longSide,
  ]
  return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
}

func writeJPEG(_ image: CGImage, to path: String) -> Bool {
  guard let dest = CGImageDestinationCreateWithURL(
    URL(fileURLWithPath: path) as CFURL, "public.jpeg" as CFString, 1, nil)
  else { return false }
  CGImageDestinationAddImage(
    dest, image, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
  return CGImageDestinationFinalize(dest)
}

func pageRange(_ doc: PDFDocument, _ args: [String]) -> ClosedRange<Int>? {
  guard args.count == 5 || (args.count == 6 && args[1] == "ocr"), let from = Int(args[3]), let to = Int(args[4]) else {
    fail("usage: lc-pdftext \(args[1]) <file> <from> <to>", 64)
  }
  let first = max(1, from), last = min(doc.pageCount, to)
  return first <= last ? first...last : nil
}

let usage = "usage: lc-pdftext info|pages|ocr|render|lines|ocr-image|render-image <file> …"
let args = CommandLine.arguments
guard args.count >= 3 else { fail(usage, 64) }

// Photos are not PDFs: they are handled before a PDF is opened.
switch args[1] {
case "ocr-image":
  // The same size a PDF page is read at: enough for handwriting and small print.
  guard let image = loadImage(args[2], longSide: 2000) else { fail("not a readable picture", 2) }
  printJSON(["page": 1, "text": recognise(image, fast: false)])
  exit(0)
case "render-image":
  guard args.count >= 4 else { fail("usage: lc-pdftext render-image <file> <out.jpg> [longSide]", 64) }
  let longSide = args.count >= 5 ? Int(args[4]) ?? 1400 : 1400
  guard let image = loadImage(args[2], longSide: longSide) else { fail("not a readable picture", 2) }
  guard writeJPEG(image, to: args[3]) else { fail("could not write the picture", 4) }
  printJSON(["width": image.width, "height": image.height])
  exit(0)
default:
  break
}
guard let doc = PDFDocument(url: URL(fileURLWithPath: args[2])) else { fail("not a readable PDF", 2) }
if doc.isLocked { fail("password-protected", 3) }

switch args[1] {
case "info":
  // Bookmarks, two levels deep: enough for a chapter map.
  var outline: [[String: Any]] = []
  func walk(_ node: PDFOutline, depth: Int) {
    for i in 0..<node.numberOfChildren {
      guard let child = node.child(at: i) else { continue }
      if let label = child.label, let page = child.destination?.page {
        outline.append(["title": label, "page": doc.index(for: page) + 1, "depth": depth])
      }
      if depth < 1 { walk(child, depth: depth + 1) }
    }
  }
  if let root = doc.outlineRoot { walk(root, depth: 0) }
  printJSON(["pages": doc.pageCount, "outline": outline])

case "pages":
  for n in pageRange(doc, args) ?? 1...0 {
    // Each page's text and objects are released before the next page is read.
    autoreleasepool {
      let text = doc.page(at: n - 1)?.string ?? ""
      printJSON(["page": n, "text": text])
    }
  }

case "ocr":
  let mode = args.count == 6 ? args[5] : "accurate"
  for n in pageRange(doc, args) ?? 1...0 {
    autoreleasepool {
      // About 180 dpi for a letter page: enough for small print, light on memory.
      let text =
        doc.page(at: n - 1).flatMap { renderPage($0, longSide: 2000) }
        .map { recognise($0, fast: mode == "fast") } ?? ""
      printJSON(["page": n, "text": text])
    }
  }

case "render":
  guard args.count >= 5, let n = Int(args[3]), n >= 1, n <= doc.pageCount else {
    fail("usage: lc-pdftext render <file> <page> <out.jpg> [longSide]", 64)
  }
  let longSide = CGFloat(args.count >= 6 ? Double(args[5]) ?? 1400 : 1400)
  guard let page = doc.page(at: n - 1), let image = renderPage(page, longSide: longSide),
    let dest = CGImageDestinationCreateWithURL(
      URL(fileURLWithPath: args[4]) as CFURL, "public.jpeg" as CFString, 1, nil)
  else { fail("could not draw that page", 4) }
  CGImageDestinationAddImage(
    dest, image, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
  guard CGImageDestinationFinalize(dest) else { fail("could not write the picture", 4) }
  printJSON(["width": image.width, "height": image.height])

case "lines":
  // Where each line of text sits on the page, so a question's picture can be cut between lines.
  guard args.count == 4, let n = Int(args[3]), n >= 1, n <= doc.pageCount else {
    fail("usage: lc-pdftext lines <file> <page>", 64)
  }
  guard let page = doc.page(at: n - 1) else { fail("could not read that page", 2) }
  let box = page.bounds(for: .mediaBox)
  if box.height > 0, let all = page.selection(for: box) {
    var found: [(text: String, top: Double, bottom: Double)] = []
    for line in all.selectionsByLine() {
      let text = (line.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      let b = line.bounds(for: page)
      if text.isEmpty || b.isEmpty { continue }
      // PDF space counts up from the bottom; the app counts down from the top.
      let top = min(1, max(0, Double((box.maxY - b.maxY) / box.height)))
      let bottom = min(1, max(0, Double((box.maxY - b.minY) / box.height)))
      found.append((text, top, bottom))
    }
    for l in found.sorted(by: { $0.top < $1.top }) {
      printJSON(["text": l.text, "top": l.top, "bottom": l.bottom])
    }
  }

default:
  fail(usage, 64)
}
