use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::fmt::Display;
use std::str::FromStr;
use wit_bindgen_core::WorldGenerator;

fn deserialize_options<T: for<'de> Deserialize<'de>>(json: &str, language: &str) -> Result<T> {
    serde_json::from_str(json).with_context(|| format!("invalid {language} generator options"))
}

fn parse_value<T>(field: &str, value: &str) -> Result<T>
where
    T: FromStr,
    T::Err: Display,
{
    value
        .parse()
        .map_err(|error| anyhow!("invalid {field} `{value}`: {error}"))
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct COptions {
    no_helpers: bool,
    string_encoding: Option<String>,
    no_sig_flattening: bool,
    no_object_file: bool,
    rename: BTreeMap<String, String>,
    rename_world: Option<String>,
    type_section_suffix: Option<String>,
    autodrop_borrows: bool,
    sync: Vec<String>,
    generate_async_helpers: bool,
    generate_threading_helpers: bool,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct RustOptions {
    std_feature: bool,
    raw_strings: bool,
    skip: Vec<String>,
    stubs: bool,
    export_prefix: Option<String>,
    ownership: Option<String>,
    runtime_path: Option<String>,
    map_type: Option<String>,
    bitflags_path: Option<String>,
    additional_derive_attributes: Vec<String>,
    additional_derive_ignore: Vec<String>,
    additional_type_attributes: BTreeMap<String, String>,
    additional_member_attributes: BTreeMap<String, String>,
    with: BTreeMap<String, String>,
    generate_all: bool,
    type_section_suffix: Option<String>,
    disable_run_ctors_once_workaround: bool,
    default_bindings_module: Option<String>,
    export_macro_name: Option<String>,
    pub_export_macro: bool,
    generate_unused_types: bool,
    disable_custom_section_link_helpers: bool,
    sync: Vec<String>,
    chainable_methods: Vec<String>,
    merge_structurally_equal_types: Option<bool>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct CppOptions {
    split_interfaces: bool,
    export_prefix: Option<String>,
    internal_prefix: Option<String>,
    api_style: Option<String>,
    ownership: Option<String>,
    with: BTreeMap<String, String>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct CsharpOptions {
    string_encoding: Option<String>,
    generate_stub: bool,
    runtime: Option<String>,
    internal: bool,
    skip_support_files: bool,
    with_wit_results: bool,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct GoOptions {
    generate_stubs: bool,
    pkg_name: Option<String>,
    print_remote_pkg_version: bool,
    include_versions: bool,
    quiet: bool,
    sync: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct MoonbitOptions {
    derive_debug: bool,
    derive_show: bool,
    derive_eq: bool,
    derive_error: bool,
    ignore_stub: bool,
    ignore_module_file: bool,
    #[serde(default = "default_gen_dir")]
    gen_dir: String,
    project_name: Option<String>,
    sync: Vec<String>,
}

fn default_gen_dir() -> String {
    "gen".to_owned()
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct MarkdownOptions {}

/// Parse flat camelCase JSON options and construct the selected wit-bindgen generator.
pub fn generator(language: &str, json: &str) -> Result<Box<dyn WorldGenerator>> {
    match language.to_ascii_lowercase().as_str() {
        "c" => {
            let options: COptions = deserialize_options(json, "C")?;
            let mut native = wit_bindgen_c::Opts::default();
            native.no_helpers = options.no_helpers;
            if let Some(encoding) = options.string_encoding {
                native.string_encoding =
                    parse_value("stringEncoding", &encoding).context("invalid C string encoding")?;
            }
            native.no_sig_flattening = options.no_sig_flattening;
            native.no_object_file = options.no_object_file;
            native.rename = options.rename.into_iter().collect();
            native.rename_world = options.rename_world;
            native.type_section_suffix = options.type_section_suffix;
            native.autodrop_borrows = if options.autodrop_borrows {
                wit_bindgen_c::Enabled::Yes
            } else {
                wit_bindgen_c::Enabled::No
            };
            for sync in options.sync {
                native.async_.push(&sync);
            }
            native.generate_async_helpers = options.generate_async_helpers;
            native.generate_threading_helpers = options.generate_threading_helpers;
            Ok(native.build())
        }
        "rust" => {
            let options: RustOptions = deserialize_options(json, "Rust")?;
            let mut native = wit_bindgen_rust::Opts::default();
            native.std_feature = options.std_feature;
            native.raw_strings = options.raw_strings;
            native.skip = options.skip;
            native.stubs = options.stubs;
            native.export_prefix = options.export_prefix;
            if let Some(ownership) = options.ownership {
                native.ownership = parse_value("ownership", &ownership)?;
            }
            native.runtime_path = options.runtime_path;
            native.map_type = options.map_type;
            native.bitflags_path = options.bitflags_path;
            native.additional_derive_attributes = options.additional_derive_attributes;
            native.additional_derive_ignore = options.additional_derive_ignore;
            native.additional_type_attributes =
                options.additional_type_attributes.into_iter().collect();
            native.additional_member_attributes =
                options.additional_member_attributes.into_iter().collect();
            native.with = options
                .with
                .into_iter()
                .map(|(key, value)| {
                    let option = if value == "generate" {
                        wit_bindgen_rust::WithOption::Generate
                    } else {
                        wit_bindgen_rust::WithOption::Path(value)
                    };
                    (key, option)
                })
                .collect();
            native.generate_all = options.generate_all;
            native.type_section_suffix = options.type_section_suffix;
            native.disable_run_ctors_once_workaround =
                options.disable_run_ctors_once_workaround;
            native.default_bindings_module = options.default_bindings_module;
            native.export_macro_name = options.export_macro_name;
            native.pub_export_macro = options.pub_export_macro;
            native.generate_unused_types = options.generate_unused_types;
            native.disable_custom_section_link_helpers =
                options.disable_custom_section_link_helpers;
            for sync in options.sync {
                native.async_.push(&sync);
            }
            for method in options.chainable_methods {
                native.chainable_methods.push(&method);
            }
            native.merge_structurally_equal_types =
                options.merge_structurally_equal_types.map(Some);
            Ok(Box::new(native.build()))
        }
        "cpp" | "c++" => {
            let options: CppOptions = deserialize_options(json, "C++")?;
            let mut native = wit_bindgen_cpp::Opts::default();
            native.split_interfaces = options.split_interfaces;
            native.export_prefix = options.export_prefix;
            native.internal_prefix = options.internal_prefix;
            if let Some(api_style) = options.api_style {
                native.api_style = parse_value("apiStyle", &api_style)?;
            }
            if let Some(ownership) = options.ownership {
                native.ownership = parse_value("ownership", &ownership)?;
            }
            native.with = options.with.into_iter().collect();
            Ok(native.build(None))
        }
        "csharp" | "c#" => {
            let options: CsharpOptions = deserialize_options(json, "C#")?;
            let mut native = wit_bindgen_csharp::Opts::default();
            if let Some(encoding) = options.string_encoding {
                native.string_encoding =
                    parse_value("stringEncoding", &encoding).context("invalid C# string encoding")?;
            }
            native.generate_stub = options.generate_stub;
            if let Some(runtime) = options.runtime {
                native.runtime = match runtime.as_str() {
                    "native-aot" => wit_bindgen_csharp::CSharpRuntime::NativeAOT,
                    "mono" => wit_bindgen_csharp::CSharpRuntime::Mono,
                    _ => return Err(anyhow!("invalid runtime `{runtime}`: expected `native-aot` or `mono`")),
                };
            }
            native.internal = options.internal;
            native.skip_support_files = options.skip_support_files;
            native.with_wit_results = options.with_wit_results;
            Ok(native.build())
        }
        "go" => {
            let options: GoOptions = deserialize_options(json, "Go")?;
            let mut native = wit_bindgen_go::Opts::default();
            native.format = wit_bindgen_go::Format::False;
            native.generate_stubs = options.generate_stubs;
            native.pkg_name = options.pkg_name;
            native.print_remote_pkg_version = options.print_remote_pkg_version;
            native.include_versions = options.include_versions;
            native.quiet = options.quiet;
            for sync in options.sync {
                native.async_.push(&sync);
            }
            Ok(native.build())
        }
        "moonbit" => {
            let options: MoonbitOptions = deserialize_options(json, "MoonBit")?;
            let mut native = wit_bindgen_moonbit::Opts::default();
            native.derive.derive_debug = options.derive_debug;
            native.derive.derive_show = options.derive_show;
            native.derive.derive_eq = options.derive_eq;
            native.derive.derive_error = options.derive_error;
            native.ignore_stub = options.ignore_stub;
            native.ignore_module_file = options.ignore_module_file;
            native.gen_dir = options.gen_dir;
            native.project_name = options.project_name;
            for sync in options.sync {
                native.async_.push(&sync);
            }
            Ok(native.build())
        }
        "markdown" | "md" => {
            let _: MarkdownOptions = deserialize_options(json, "Markdown")?;
            Ok(wit_bindgen_markdown::Opts::default().build())
        }
        _ => Err(anyhow!(
            "unsupported wit-bindgen language `{language}`; expected c, rust, cpp, csharp, go, moonbit, or markdown"
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::generator;

    #[test]
    fn rejects_unknown_options() {
        assert!(generator("go", r#"{"format":true}"#).is_err());
    }

    #[test]
    fn rejects_invalid_enum_values() {
        assert!(generator("rust", r#"{"ownership":"not-an-ownership"}"#).is_err());
        assert!(generator("cpp", r#"{"apiStyle":"unknown"}"#).is_err());
        assert!(generator("csharp", r#"{"runtime":"unknown"}"#).is_err());
    }
}
