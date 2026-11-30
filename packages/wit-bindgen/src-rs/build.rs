use std::fs;

fn main() {
    println!("cargo:rerun-if-changed=Cargo.lock");
    let lock: toml::Value =
        toml::from_str(&fs::read_to_string("Cargo.lock").expect("Cargo.lock must be readable"))
            .expect("Cargo.lock must be valid TOML");
    let version = lock["package"]
        .as_array()
        .expect("Cargo.lock must contain packages")
        .iter()
        .find(|package| package["name"].as_str() == Some("wit-bindgen-core"))
        .and_then(|package| package["version"].as_str())
        .expect("Cargo.lock must contain wit-bindgen-core's version");
    println!("cargo:rustc-env=WIT_BINDGEN_CORE_VERSION={version}");
}
