import Foundation

struct ArchiveItem: Codable, Equatable, Identifiable, Sendable {
    let id: UUID
    let name: String
    let type: String
    let byteCount: Int
    let importedAt: Date
}

struct ArchiveCatalog: Codable, Equatable {
    var items: [ArchiveItem] = []
}

struct ArchiveImport {
    static let limit = 25 * 1024 * 1024
    let name: String
    let type: String
    let bytes: Data

    static func readBytes(from url: URL) throws -> Data {
        let values = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard values.isRegularFile == true else { throw ArchiveError.unsupportedFile }
        if let size = values.fileSize, size > limit { throw ArchiveError.tooLarge }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var bytes = Data()
        while bytes.count <= limit {
            let requested = min(1024 * 1024, limit + 1 - bytes.count)
            guard let chunk = try handle.read(upToCount: requested), !chunk.isEmpty else { return bytes }
            bytes.append(chunk)
        }
        throw ArchiveError.tooLarge
    }
}

enum ArchiveError: LocalizedError {
    case locked, unavailable, cancelled, authenticationFailed, missingKey, invalidArchive
    case tooLarge, unsupportedFile, fileRead, fileWrite, invalidTransferPassphrase

    var errorDescription: String? {
        switch self {
        case .locked: return "The Archive is locked. Unlock it and try again."
        case .unavailable: return "Face ID and a device passcode must be available. Check Settings."
        case .cancelled: return "Face ID was canceled. The Archive is locked."
        case .authenticationFailed: return "Face ID or secure Keychain access failed. Try again when Face ID is available."
        case .missingKey: return "The Archive key is unavailable. The existing Archive has been preserved."
        case .invalidArchive: return "The Archive could not be verified. Its encrypted files have been preserved."
        case .tooLarge: return "Each imported file must be 25 MiB or smaller."
        case .unsupportedFile: return "Select a regular file or an available photo or video."
        case .fileRead: return "The file could not be read."
        case .fileWrite: return "The change could not be saved."
        case .invalidTransferPassphrase: return "Choose a transfer passphrase with at least 16 characters and at most 1,024 UTF-8 bytes."
        }
    }
}
