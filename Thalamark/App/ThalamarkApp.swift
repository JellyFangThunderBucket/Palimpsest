import SwiftUI

@main
struct ThalamarkApp: App {
    var body: some Scene {
        WindowGroup {
            NavigationStack {
                List {
                    Section("Set up Safari") {
                        Text("In Settings → Apps → Safari → Extensions, enable Thalamark.")
                        Text("Open a webpage in Safari. In the page menu, choose Thalamark and allow access on sites you want to annotate.")
                        Text("Choose Thalamark from the page menu to show or hide the activity bar.")
                    }
                    Section("About") {
                        Text("Thalamark adds highlights and notes to webpages.")
                        Text("The name combines thalamos, Greek for inner chamber, with mark, an annotation or inscription.")
                    }
                }
                .navigationTitle("Thalamark")
            }
        }
    }
}
