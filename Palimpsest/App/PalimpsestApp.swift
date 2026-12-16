import SwiftUI
import UIKit

@main
struct PalimpsestApp: App {
    var body: some Scene {
        WindowGroup { HomeView() }
    }
}

private struct HomeView: View {
    @Environment(\.scenePhase) private var phase
    @StateObject private var archive = ArchiveStore()

    var body: some View {
        NavigationStack {
            Form {
                Section("Safari Setup") {
                    Text("Enable Scriptorium in Settings → Apps → Safari → Extensions, or from Safari’s extension menu. Grant persistent website access for the sites you annotate.")
                    Text("Choose Scriptorium in Safari’s extension menu to show or hide the Palimpsest activity bar. Use Settings in the bar to enable annotations for a site or to configure your Archive name.")
                }
                Section("Archive") {
                    Text("In Safari, open Search in the Palimpsest activity bar and type your exact Archive name. The default is Private Archive. Select the protected file to set up or unlock your Archive in Safari.")
                    NavigationLink("Legacy Archive Migration") { LegacyArchiveView(store: archive) }
                }
            }
            .navigationTitle("Palimpsest")
        }
        .overlay {
            if phase != .active {
                Rectangle().fill(.background).ignoresSafeArea()
                    .accessibilityHidden(true)
            }
        }
        .onChange(of: phase) { _, newPhase in
            if newPhase == .background {
                archive.lock()
                ArchiveExport.clearAbandonedCopies()
            } else if newPhase == .active {
                archive.refreshLegacyStatus()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.protectedDataWillBecomeUnavailableNotification)) { _ in
            archive.lock()
            ArchiveExport.clearAbandonedCopies()
        }
        .task { ArchiveExport.clearAbandonedCopies() }
    }
}
