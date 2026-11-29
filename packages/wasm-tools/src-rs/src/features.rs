//! Parsing of the wasm-tools `--features` flag.

use anyhow::{bail, Result};
use bitflags::Flags;
use wasmparser::WasmFeatures;

const GROUPS: &[(&str, WasmFeatures)] = &[
    ("mvp", WasmFeatures::MVP),
    ("wasm1", WasmFeatures::WASM1),
    ("wasm2", WasmFeatures::WASM2),
    ("wasm3", WasmFeatures::WASM3),
    ("lime1", WasmFeatures::LIME1),
];

fn flag_name(name: &str) -> String {
    name.to_lowercase().replace('_', "-")
}

fn names() -> Vec<String> {
    WasmFeatures::FLAGS
        .iter()
        .map(|flag| flag_name(flag.name()))
        .chain(GROUPS.iter().map(|(name, _)| name.to_string()))
        .chain(["all".to_string()])
        .collect()
}

/// Applies a comma separated feature list (`-simd,+gc`, `all`, `wasm2`, ...) to `base`.
pub fn apply(arg: &str, base: WasmFeatures) -> Result<WasmFeatures> {
    let mut features = base;
    'parts: for part in arg.split(',').map(str::trim).filter(|s| !s.is_empty()) {
        let (enable, part) = match part.strip_prefix('-') {
            Some(part) => (false, part),
            None => (true, part),
        };
        if part == "all" {
            if enable {
                features |= WasmFeatures::all();
            } else {
                features &= !WasmFeatures::all();
            }
            continue;
        }
        if let Some((_, group)) = GROUPS.iter().find(|(name, _)| *name == part) {
            if !enable {
                bail!("cannot disable `{part}`, it can only be enabled");
            }
            features = *group;
            continue;
        }
        for flag in WasmFeatures::FLAGS {
            if flag_name(flag.name()) == part {
                if enable {
                    features |= *flag.value();
                } else {
                    features &= !*flag.value();
                }
                continue 'parts;
            }
        }
        bail!(
            "unknown feature `{part}`\nValid features: {}",
            names().join(", ")
        );
    }
    Ok(features)
}
