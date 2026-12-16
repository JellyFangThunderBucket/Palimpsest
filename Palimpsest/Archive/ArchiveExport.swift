import Foundation
import SwiftUI
import UIKit

struct ArchiveExport: Identifiable {
    let id: UUID
    let url: URL
    let directory: URL

    private static let root = URL.cachesDirectory.appendingPathComponent("ArchiveExports", isDirectory: true)

    static func clearAbandonedCopies() {
        try? FileManager.default.removeItem(at: root)
    }

    static func prepareTransfer(bytes: Data) throws -> ArchiveExport {
        let id = UUID()
        let directory = root.appendingPathComponent(id.uuidString, isDirectory: true)
        let url = directory.appendingPathComponent("Palimpsest-" + String(id.uuidString.prefix(8)) + ".palimpsest-transfer")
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
