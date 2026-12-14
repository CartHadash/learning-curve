// lc-dictate: turns speech into words with macOS's own on-device speech engine.
//
//   lc-dictate check <locale>    one JSON line: does macOS know this language, is its model here
//   lc-dictate listen <locale>   reads sound from stdin, writes JSON lines of words to stdout
//
// Sound comes in as raw 16 kHz, one channel, 16-bit little-endian samples: the app's window
// records the microphone and passes it on, so this helper never touches the microphone itself.
// Nothing leaves the Mac: the recogniser runs on the device, with the language models macOS
// already keeps for its own Dictation. This helper never downloads one.

import AVFAudio
import CoreMedia
import Foundation
import Speech

let sampleRate = 16_000.0

func emit(_ line: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: line),
    let text = String(data: data, encoding: .utf8)
  else { return }
  print(text)
  fflush(stdout)
}

/// The recogniser for a language tag such as "en-US", or nil when macOS has none for it.
/// The newer speech model is used where it knows the language (English and others); the
/// dictation model covers the rest, Russian among them.
func recogniser(for tag: String) async -> (any SpeechModule)? {
  let asked = Locale(identifier: tag)
  if SpeechTranscriber.isAvailable,
    let locale = await SpeechTranscriber.supportedLocale(equivalentTo: asked)
  {
    return SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
  }
  if let locale = await DictationTranscriber.supportedLocale(equivalentTo: asked) {
    return DictationTranscriber(locale: locale, preset: .progressiveLongDictation)
  }
  return nil
}

/// Words as they come: "partial" may still change, "final" will not.
func report(_ module: any SpeechModule) -> Task<Void, any Error> {
  Task {
    if let speech = module as? SpeechTranscriber {
      for try await result in speech.results {
        emit(["type": result.isFinal ? "final" : "partial", "text": String(result.text.characters)])
      }
    } else if let dictation = module as? DictationTranscriber {
      for try await result in dictation.results {
        emit(["type": result.isFinal ? "final" : "partial", "text": String(result.text.characters)])
      }
    }
  }
}

/// Whether macOS already holds the model for this recogniser's language.
func ready(_ module: any SpeechModule) async -> Bool {
  let here: [Locale]
  let wanted: [Locale]
  if let speech = module as? SpeechTranscriber {
    here = await SpeechTranscriber.installedLocales
    wanted = speech.selectedLocales
  } else if let dictation = module as? DictationTranscriber {
    here = await DictationTranscriber.installedLocales
    wanted = dictation.selectedLocales
  } else {
    return false
  }
  let names = Set(here.map(\.identifier))
  return wanted.allSatisfy { names.contains($0.identifier) }
}

func check(_ tag: String) async -> Int32 {
  guard let module = await recogniser(for: tag) else {
    emit(["supported": false, "ready": false])
    return 0
  }
  emit(["supported": true, "ready": await ready(module)])
  return 0
}

/// Sound from stdin in pieces, read on its own thread so waiting for it never blocks the rest.
func soundFromStdin() -> AsyncStream<Data> {
  AsyncStream { feed in
    let thread = Thread {
      let input = FileHandle.standardInput
      while true {
        let piece = input.availableData
        if piece.isEmpty { break }
        feed.yield(piece)
      }
      feed.finish()
    }
    thread.start()
  }
}

func listen(_ tag: String) async -> Int32 {
  guard let module = await recogniser(for: tag) else {
    emit(["type": "error", "code": "unsupported"])
    return 3
  }
  guard await ready(module) else {
    emit(["type": "error", "code": "no_model"])
    return 4
  }
  guard
    let wanted = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module]),
    let given = AVAudioFormat(
      commonFormat: .pcmFormatInt16, sampleRate: sampleRate, channels: 1, interleaved: false),
    let converter = AVAudioConverter(from: given, to: wanted)
  else {
    emit(["type": "error", "code": "failed", "detail": "no audio format"])
    return 5
  }

  let (inputs, feed) = AsyncStream<AnalyzerInput>.makeStream()
  let analyzer = SpeechAnalyzer(modules: [module])

  let words = report(module)

  do {
    try await analyzer.start(inputSequence: inputs)
    emit(["type": "ready"])

    var odd = Data()  // a single byte left over when a piece ends mid-sample
    for await piece in soundFromStdin() {
      var bytes = odd + piece
      odd = bytes.count % 2 == 1 ? bytes.suffix(1) : Data()
      if !odd.isEmpty { bytes.removeLast() }
      let frames = AVAudioFrameCount(bytes.count / 2)
      guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: given, frameCapacity: frames)
      else { continue }
      buffer.frameLength = frames
      bytes.withUnsafeBytes { raw in
        if let from = raw.baseAddress, let to = buffer.int16ChannelData?[0] {
          memcpy(to, from, bytes.count)
        }
      }

      let ratio = wanted.sampleRate / given.sampleRate
      let room = AVAudioFrameCount((Double(frames) * ratio).rounded(.up)) + 64
      guard let out = AVAudioPCMBuffer(pcmFormat: wanted, frameCapacity: room) else { continue }
      var handed = false
      var problem: NSError?
      converter.convert(to: out, error: &problem) { _, state in
        if handed {
          state.pointee = .noDataNow
          return nil
        }
        handed = true
        state.pointee = .haveData
        return buffer
      }
      if problem == nil, out.frameLength > 0 { feed.yield(AnalyzerInput(buffer: out)) }
    }

    feed.finish()
    try await analyzer.finalizeAndFinishThroughEndOfInput()
    try await words.value
    emit(["type": "end"])
    return 0
  } catch {
    emit(["type": "error", "code": "failed", "detail": error.localizedDescription])
    return 5
  }
}

let args = CommandLine.arguments
guard args.count == 3 else {
  FileHandle.standardError.write(Data("usage: lc-dictate check|listen <locale>\n".utf8))
  exit(64)
}
switch args[1] {
case "check": exit(await check(args[2]))
case "listen": exit(await listen(args[2]))
default: exit(64)
}
