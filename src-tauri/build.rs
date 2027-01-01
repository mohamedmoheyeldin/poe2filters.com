fn main() {
    // The window is built from ui/ first. "npm run dev" and "npm run build" do that by themselves;
    // a plain "cargo build" or "cargo test" needs it done once.
    println!("cargo:rerun-if-changed=../ui/dist");
    assert!(std::path::Path::new("../ui/dist/index.html").exists(), "The app's window isn't built yet. Run this in the repository's folder first: node scripts/build-app-ui.ts");
    tauri_build::build()
}
