use std::fs;

fn main() {
    println!("cargo:rerun-if-changed=Cargo.lock");
    let lock: toml::Value =
        toml::from_str(&fs::read_to_string("Cargo.lock").expect("Cargo.lock must be readable"))
            .expect("Cargo.lock must be valid TOML");
    let packages = lock["package"]
        .as_array()
        .expect("Cargo.lock must contain packages");
    let wat = packages
        .iter()
        .find(|package| package["name"].as_str() == Some("wat"))
        .and_then(|package| package["version"].as_str())
        .expect("Cargo.lock must contain wat's version");
    // the `wat` crate is versioned in lock step with the wasm-tools CLI
    let version = wat;
    println!("cargo:rustc-env=WASM_TOOLS_VERSION={version}");
}
