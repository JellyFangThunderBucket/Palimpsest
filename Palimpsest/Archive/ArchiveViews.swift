import ImageIO
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

private let recoveryWarning = """
Version 0.1 has no encrypted backup or recovery. Uninstalling, losing the device, changing Face ID enrollment, resetting security settings, or changing the signing identity can make the Archive inaccessible. Use disposable test data only.
"""

struct ArchiveView: View {
    @ObservedObject var store: ArchiveStore
    @State private var confirmsSetup = false

    var body: some View {
        Group {
            if store.unlocked {
                UnlockedArchiveView(store: store).id(store.session)
            } else {
                Form {
                    Text("The Archive is locked.")
                    if store.authenticating {
                        ProgressView("Authenticating")
                    } else if store.canInitialize {
                        Button("Set Up Archive with Face ID") { confirmsSetup = true }
                    } else {
                        Button("Unlock with Face ID") { Task { await store.unlock(initialize: false) } }
                    }
                    if let message = store.message { Text(message) }
                }
            }
        }
        .navigationTitle("Archive")
        .alert("Set up the Archive?", isPresented: $confirmsSetup) {
            Button("Cancel", role: .cancel) {}
            Button("Continue with Face ID") { Task { await store.unlock(initialize: true) } }
        } message: {
            Text(recoveryWarning)
        }
        .onAppear { store.refreshInitializationState() }
        .onDisappear { store.lock() }
    }
}

private struct UnlockedArchiveView: View {
    @ObservedObject var store: ArchiveStore
    @State private var acceptsRecoveryRisk = false
    @State private var showFiles = false
    @State private var photo: PhotosPickerItem?
    @State private var importTask: Task<Void, Never>?
    @State private var selected: ArchiveItem?
    @State private var preview: Preview?
    @State private var export: ArchiveExport?
    @State private var confirmExport = false
    @State private var confirmDelete = false

    private enum Preview {
        case image(CGImage)
        case text(String)
    }

    var body: some View {
        Form {
            if let message = store.message { Text(message) }
            if let selected {
                detail(selected)
            } else {
                Section("Import") {
                    if acceptsRecoveryRisk {
                        Button("Import from Files") {
                            store.touch()
                            showFiles = true
                        }
                        .disabled(importTask != nil)
                        PhotosPicker(selection: $photo, matching: .any(of: [.images, .videos]),
                                     preferredItemEncoding: .current) {
                            Text("Import from Photos")
                        }
                        .disabled(importTask != nil)
                        Text("Photos supplies a file representation. Palimpsest requests the current encoding and preserves the supplied bytes. Photos may provide a representation that differs from the original asset.")
                        Text("Maximum file size is 25 MiB.")
                        if importTask != nil { ProgressView("Importing") }
                    } else {
                        Text(recoveryWarning)
                        Button("Use Disposable Test Data") {
                            store.touch()
                            acceptsRecoveryRisk = true
                        }
                    }
                }
                Section("Files") {
                    if store.items.isEmpty { Text("No files imported.") }
                    ForEach(store.items) { item in
                        Button { select(item) } label: { Text(verbatim: item.name) }
                    }
                }
            }
        }
        .simultaneousGesture(TapGesture().onEnded { store.touch() })
        .simultaneousGesture(DragGesture(minimumDistance: 12).onChanged { _ in store.touch() })
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Lock") { store.lock() }
            }
        }
        .fileImporter(isPresented: $showFiles, allowedContentTypes: [.item]) { result in
            do {
                let url = try result.get()
                startImport { try ArchiveImport.fromFiles(url) }
            } catch {
                store.message = ArchiveError.fileRead.localizedDescription
            }
        }
        .onChange(of: photo) { _, item in
            guard let item else { return }
            startImport {
                guard let result = try await item.loadTransferable(type: PhotoImport.self) else {
                    throw ArchiveError.unsupportedFile
                }
                switch result {
                case .file(let input): return input
                case .oversized: throw ArchiveError.tooLarge
                }
            }
        }
        .sheet(item: $export, onDismiss: ArchiveExport.clearAbandonedCopies) { copy in
            ExportPicker(url: copy.url) { finishExport() }
        }
        .onDisappear {
            importTask?.cancel()
            importTask = nil
            export?.cleanup()
            export = nil
            preview = nil
            selected = nil
        }
    }

    private func detail(_ item: ArchiveItem) -> some View {
        Section {
            Button("Back to Files") {
                store.touch()
                preview = nil
                selected = nil
            }
            Text(verbatim: item.name)
            Text(ByteCountFormatter.string(fromByteCount: Int64(item.byteCount), countStyle: .file))
            switch preview {
            case .image(let image):
                Image(decorative: image, scale: 1).resizable().scaledToFit()
            case .text(let text):
                Text(verbatim: text).textSelection(.enabled)
            case nil:
                Text("Preview unavailable for this file.")
            }
            Button("Export File") {
                store.touch()
                confirmExport = true
            }
            Button("Delete File", role: .destructive) {
                store.touch()
                confirmDelete = true
            }
        }
        .alert("Export a plaintext copy?", isPresented: $confirmExport) {
            Button("Cancel", role: .cancel) {}
            Button("Choose Destination") {
                do { export = try ArchiveExport.prepare(item: item, bytes: store.read(item)) }
                catch { show(error, default: .fileWrite) }
            }
        } message: {
            Text("The destination receives an unencrypted copy. Choose a location you trust.")
        }
        .confirmationDialog("Delete this file from the Archive?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete File", role: .destructive) {
                do {
                    try store.delete(item)
                    preview = nil
                    selected = nil
                } catch { show(error, default: .fileWrite) }
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    private func select(_ item: ArchiveItem) {
        store.message = nil
        do {
            // Generic file details need no plaintext. Read their bytes only on export.
            if let type = UTType(item.type), type.conforms(to: .image) || type.conforms(to: .plainText) {
                let bytes = try store.read(item)
                if type.conforms(to: .image),
                   let source = CGImageSourceCreateWithData(bytes as CFData, nil),
                   let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                       kCGImageSourceCreateThumbnailFromImageAlways: true,
                       kCGImageSourceCreateThumbnailWithTransform: true,
                       kCGImageSourceThumbnailMaxPixelSize: 1800
                   ] as CFDictionary) {
                    preview = .image(image)
                } else if type.conforms(to: .plainText) {
                    let snippet = bytes.prefix(128 * 1024)
                    let text = if snippet.starts(with: [0xFF, 0xFE]) || snippet.starts(with: [0xFE, 0xFF]) {
                        String(data: snippet, encoding: .utf16)
                    } else if bytes.count > snippet.count {
                        String(decoding: snippet, as: UTF8.self)
                    } else {
                        String(data: snippet, encoding: .utf8)
                    }
                    if let text {
                        preview = .text(text + (bytes.count > snippet.count ? "\n\n[Preview truncated]" : ""))
                    }
                }
            } else {
                store.touch()
            }
            selected = item
        } catch { show(error, default: .fileRead) }
    }

    private func startImport(_ load: @escaping @Sendable () async throws -> ArchiveImport) {
        guard importTask == nil else { return }
        store.touch()
        guard store.unlocked else { return }
        let session = store.session
        store.message = nil
        importTask = Task {
            defer {
                importTask = nil
                photo = nil
            }
            do {
                let input = try await load()
                try Task.checkCancellation()
                try store.insert(input, session: session)
            } catch {
                if store.session == session, !Task.isCancelled { show(error, default: .fileRead) }
            }
        }
    }

    private func finishExport() {
        export?.cleanup()
        export = nil
    }

    private func show(_ error: Error, default fallback: ArchiveError) {
        let underlying = (error as NSError).userInfo[NSUnderlyingErrorKey] as? ArchiveError
        store.message = (error as? ArchiveError ?? underlying ?? fallback).localizedDescription
    }
}
