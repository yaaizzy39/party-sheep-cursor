fn main() {
    // Tauri does not notice by itself that the icon in the program has changed.
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build()
}
