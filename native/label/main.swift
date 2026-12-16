// lc-label: gives exam questions their syllabus topic with Apple's on-device model.
//
//   lc-label check   one JSON line: {"available":true} or {"available":false,"reason":"..."}
//   lc-label label   reads {"topics":[{"code","name"}],"items":[{"id","snippet"}]} from stdin,
//                    writes {"labels":{"<id>":"<code>"},"failed":<n>} to stdout
//
// The model is the one Apple Intelligence keeps on the Mac (Foundation Models framework): nothing
// leaves the Mac and nothing is downloaded. Each question gets a fresh session, and guided
// generation limits the answer to the given topics. A question the model refuses or fails on is
// left out and counted in "failed". When the model is off, "label" writes
// {"error":"unavailable","reason":"..."} and exits with 2.

import Foundation
import FoundationModels

struct Topic: Decodable {
  let code: String
  let name: String
}
struct Item: Decodable {
  let id: String
  let snippet: String
}
struct Request: Decodable {
  let topics: [Topic]
  let items: [Item]
}

func emit(_ line: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: line),
    let text = String(data: data, encoding: .utf8)
  else { return }
  print(text)
  fflush(stdout)
}

/// Why the model can't be used, in a word the app can show, or nil when it can.
func unavailableReason(_ model: SystemLanguageModel) -> String? {
  switch model.availability {
  case .available: return nil
  case .unavailable(.deviceNotEligible): return "device-not-eligible"
  case .unavailable(.appleIntelligenceNotEnabled): return "apple-intelligence-off"
  case .unavailable(.modelNotReady): return "model-not-ready"
  case .unavailable: return "unavailable"
  }
}

let instructions =
  "You sort exam questions into syllabus topics. Pick the one topic the question belongs to."

/// Measured on 30 made-up questions (2026-12-15): asking first for the skill the question tests,
/// then the topic, sorted 23 of 30 right against 20 for the topic alone, at about 0.9 s each.
func label(_ req: Request, model: SystemLanguageModel) async -> (labels: [String: String], failed: Int) {
  var codeOf: [String: String] = [:]
  var choices: [String] = []
  for t in req.topics {
    let choice = "\(t.code): \(t.name)"
    if codeOf[choice] == nil {
      codeOf[choice] = t.code
      choices.append(choice)
    }
  }
  var labels: [String: String] = [:]
  var failed = 0
  guard !choices.isEmpty else { return (labels, req.items.count) }
  let syllabus = choices.joined(separator: "\n")
  let topic = DynamicGenerationSchema(name: "Topic", anyOf: choices)
  let root = DynamicGenerationSchema(
    name: "Label",
    properties: [
      .init(
        name: "skill", description: "The skill the question tests, in a few words",
        schema: DynamicGenerationSchema(type: String.self)),
      .init(name: "topic", schema: topic),
    ])
  guard let schema = try? GenerationSchema(root: root, dependencies: []) else {
    return (labels, req.items.count)
  }
  for item in req.items {
    let snippet = item.snippet.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    let prompt = "Syllabus topics:\n\(syllabus)\n\nQuestion: \(snippet)\n\nWhich topic?"
    let session = LanguageModelSession(model: model, instructions: instructions)
    do {
      let reply = try await session.respond(
        to: prompt, schema: schema, options: GenerationOptions(samplingMode: .greedy))
      let choice = try reply.content.value(String.self, forProperty: "topic")
      if let code = codeOf[choice] { labels[item.id] = code } else { failed += 1 }
    } catch {
      failed += 1
    }
  }
  return (labels, failed)
}

let args = CommandLine.arguments
let model = SystemLanguageModel.default

switch args.count > 1 ? args[1] : "" {
case "check":
  if let reason = unavailableReason(model) {
    emit(["available": false, "reason": reason])
  } else {
    emit(["available": true])
  }
case "label":
  if let reason = unavailableReason(model) {
    emit(["error": "unavailable", "reason": reason])
    exit(2)
  }
  let input = FileHandle.standardInput.readDataToEndOfFile()
  guard let req = try? JSONDecoder().decode(Request.self, from: input) else {
    emit(["error": "bad-input"])
    exit(1)
  }
  let (labels, failed) = await label(req, model: model)
  emit(["labels": labels, "failed": failed])
default:
  FileHandle.standardError.write("usage: lc-label check | lc-label label < request.json\n".data(using: .utf8)!)
  exit(64)
}
