import CoreTransferable
import Foundation
import UniformTypeIdentifiers

extension ArchiveImport {
    static func fromFiles(_ url: URL) throws -> ArchiveImport {
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        var coordinationError: NSError?
        var result: Result<ArchiveImport, Error>?
        NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &coordinationError) { coordinated in
            result = Result { try fromRepresentation(coordinated, fallback: .data, name: url.lastPathComponent) }
        }
        guard coordinationError == nil, let result else { throw ArchiveError.fileRead }
        return try result.get()
    }

    static func fromRepresentation(_ url: URL, fallback: UTType, name: String? = nil) throws -> ArchiveImport {
        let bytes = try readBytes(from: url)
        let values = try url.resourceValues(forKeys: [.contentTypeKey])
        let type = values.contentType ?? UTType(filenameExtension: url.pathExtension) ?? fallback
        return ArchiveImport(name: name ?? url.lastPathComponent, type: type.identifier, bytes: bytes)
    }
}

struct PhotoImport: Transferable {
    let input: ArchiveImport

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .image) { file in
            PhotoImport(input: try ArchiveImport.fromRepresentation(file.file, fallback: .image))
        }
        FileRepresentation(importedContentType: .movie) { file in
            PhotoImport(input: try ArchiveImport.fromRepresentation(file.file, fallback: .movie))
        }
    }
}
