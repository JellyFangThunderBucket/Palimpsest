import Foundation
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct ArchiveExport: Identifiable {
    let id: UUID
    let url: URL
    let directory: URL

    private static let root = URL.cachesDirectory.appendingPathComponent("ArchiveExports", isDirectory: true)

    static func clearAbandonedCopies() {
        try? FileManager.default.removeItem(at: root)
    }

    static func prepare(item: ArchiveItem, bytes: Data) throws -> ArchiveExport {
        let id = UUID()
        let directory = root.appendingPathComponent(id.uuidString, isDirectory: true)
        let forbidden = CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "/\\:"))
        let safeName = item.name.components(separatedBy: forbidden).joined(separator: "_")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let name = safeName.isEmpty || safeName.hasPrefix(".") || safeName.utf8.count > 240 ? "Export" : safeName
        let ext = UTType(item.type)?.preferredFilenameExtension
        let filename = URL(fileURLWithPath: name).pathExtension.isEmpty && ext != nil
            ? name + "." + (ext ?? "") : name
        let url = directory.appendingPathComponent(filename)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                    attributes: [.protectionKey: FileProtectionType.complete])
            try bytes.write(to: url, options: [.atomic, .completeFileProtection])
            return ArchiveExport(id: id, url: url, directory: directory)
        } catch {
            try? FileManager.default.removeItem(at: directory)
            throw ArchiveError.fileWrite
        }
    }

    func cleanup() {
        try? FileManager.default.removeItem(at: directory)
    }
}

struct ExportPicker: UIViewControllerRepresentable {
    let url: URL
    let done: () -> Void

    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIDocumentPickerViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(done: done) }

    final class Coordinator: NSObject, UIDocumentPickerDelegate {
        let done: () -> Void
        init(done: @escaping () -> Void) { self.done = done }

        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { done() }
        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { done() }
    }
}
