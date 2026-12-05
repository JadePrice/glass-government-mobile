import CryptoKit
import ExpoModulesCore
import Foundation

private enum FileHasherError: LocalizedError {
  case invalidUri(String)
  case fileNotFound(String)

  var errorDescription: String? {
    switch self {
    case .invalidUri(let detail):
      return "Invalid file URI: \(detail)"
    case .fileNotFound(let path):
      return "File not found at path: \(path)"
    }
  }
}

public class FileHasherModule: Module {
  private static let chunkSize = 65_536

  public func definition() -> ModuleDefinition {
    Name("FileHasher")

    AsyncFunction("sha256File") { (fileUri: String) -> String in
      let fileURL = try Self.resolveFileURL(fileUri)
      guard FileManager.default.fileExists(atPath: fileURL.path) else {
        throw FileHasherError.fileNotFound(fileURL.path)
      }

      let handle = try FileHandle(forReadingFrom: fileURL)
      defer {
        try? handle.close()
      }

      var hasher = SHA256()
      while true {
        let reachedEOF: Bool = try autoreleasepool {
          guard let chunk = try handle.read(upToCount: Self.chunkSize), !chunk.isEmpty else {
            return true
          }
          hasher.update(data: chunk)
          return false
        }
        if reachedEOF {
          break
        }
      }

      let digest = hasher.finalize()
      return digest.map { String(format: "%02x", $0) }.joined()
    }
  }

  private static func resolveFileURL(_ rawUri: String) throws -> URL {
    let trimmed = rawUri.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else {
      throw FileHasherError.invalidUri("empty URI")
    }

    if trimmed.hasPrefix("file://") {
      if let parsed = URL(string: trimmed), parsed.isFileURL {
        return parsed
      }
      let stripped = String(trimmed.dropFirst("file://".count))
      let decoded = stripped.removingPercentEncoding ?? stripped
      return URL(fileURLWithPath: decoded)
    }

    return URL(fileURLWithPath: trimmed)
  }
}
