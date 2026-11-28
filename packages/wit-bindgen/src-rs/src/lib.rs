use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

use anyhow::{anyhow, bail, Context};
use wasmparser::{Parser, Payload};
use wit_bindgen_core::wit_parser as bindgen_parser;
use wit_bindgen_core::Files;
use wit_component as wcomp;
use wit_parser::{PackageId, Resolve};

mod options;

wit_bindgen::generate!({
    world: "wit-bindgen-wasm",
    path: "wit/wit-bindgen.wit",
});

fn bytes_to_latin1_string(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| b as char).collect()
}

type SourceFiles = BTreeMap<String, String>;
type SourceGroups = BTreeMap<PathBuf, SourceFiles>;

fn group_sources(
    content: &str,
    source_path: Option<&str>,
    source_files_json: Option<&str>,
) -> anyhow::Result<(PathBuf, SourceGroups)> {
    let mut files: SourceFiles = match source_files_json {
        Some(json) => serde_json::from_str(json).context("Invalid source files payload")?,
        None => BTreeMap::new(),
    };
    let source_path = source_path.filter(|path| !path.trim().is_empty());
    let primary = if let Some(path) = source_path {
        path.replace('\\', "/")
    } else if files.is_empty() {
        "inline.wit".to_string()
    } else {
        let matches: Vec<_> = files
            .iter()
            .filter(|(_, value)| value.as_str() == content)
            .map(|(path, _)| path.clone())
            .collect();
        if matches.len() != 1 {
            bail!("Specify sourcePath to identify the primary WIT file");
        }
        matches[0].replace('\\', "/")
    };
    let mut normalized = BTreeMap::new();
    for (path, text) in std::mem::take(&mut files) {
        let path = path.replace('\\', "/");
        if normalized.insert(path.clone(), text).is_some() {
            bail!("Duplicate WIT source path: {path}");
        }
    }
    normalized.insert(primary.clone(), content.to_string());
    let mut groups: SourceGroups = BTreeMap::new();
    for (path, text) in normalized {
        let directory = Path::new(&path)
            .parent()
            .unwrap_or(Path::new(""))
            .to_path_buf();
        groups.entry(directory).or_default().insert(path, text);
    }
    Ok((
        Path::new(&primary)
            .parent()
            .unwrap_or(Path::new(""))
            .to_path_buf(),
        groups,
    ))
}

// The two upstream generators use different parser versions. Keep their adapters
// identical while sharing the directory grouping and primary-source rules.
macro_rules! resolve_sources {
    ($parser:ident, $content:expr, $path:expr, $files:expr, $features:expr, $all:expr) => {{
        let (primary, mut groups) = group_sources($content, $path, $files)?;
        let mut parse = |files: SourceFiles| -> anyhow::Result<$parser::UnresolvedPackageGroup> {
            let mut map = $parser::SourceMap::default();
            for (path, content) in files {
                map.push_str(&path, content);
            }
            map.parse()
                .map_err(|(map, error)| anyhow!("{}", error.render(&map)))
        };
        let main = parse(
            groups
                .remove(&primary)
                .context("Primary WIT package not found")?,
        )?;
        let dependencies = groups
            .into_values()
            .map(&mut parse)
            .collect::<anyhow::Result<Vec<_>>>()?;
        let mut resolve = $parser::Resolve::default();
        resolve.features.extend($features.iter().cloned());
        resolve.all_features = $all;
        let package = resolve
            .push_groups(main, dependencies)
            .map_err(|error| anyhow!("{}", resolve.render_error(&error.into())))?;
        Ok::<_, anyhow::Error>((resolve, package))
    }};
}

fn load_resolve(
    content: &str,
    source_path: Option<&str>,
    source_files_json: Option<&str>,
    features: &[String],
    all_features: bool,
) -> anyhow::Result<(Resolve, PackageId)> {
    resolve_sources!(
        wit_parser,
        content,
        source_path,
        source_files_json,
        features,
        all_features
    )
}

struct WitBindgenComponent;
export!(WitBindgenComponent);

impl exports::wit_bindgen::wasm::wit_validator::Guest for WitBindgenComponent {
    fn validate_wit_syntax(
        content: String,
        source_path: Option<String>,
        source_files_json: Option<String>,
        features: Vec<String>,
        all_features: bool,
    ) -> bool {
        !content.trim().is_empty()
            && load_resolve(
                &content,
                source_path.as_deref(),
                source_files_json.as_deref(),
                &features,
                all_features,
            )
            .is_ok()
    }

    fn validate_wit_syntax_detailed(
        content: String,
        source_path: Option<String>,
        source_files_json: Option<String>,
        features: Vec<String>,
        all_features: bool,
    ) -> String {
        if content.trim().is_empty() {
            return serde_json::json!({
                "valid": false,
                "error": "Empty or whitespace-only content is not valid WIT",
                "errorType": "validation"
            })
            .to_string();
        }
        match load_resolve(
            &content,
            source_path.as_deref(),
            source_files_json.as_deref(),
            &features,
            all_features,
        ) {
            Ok(_) => serde_json::json!({ "valid": true }).to_string(),
            Err(error) => {
                let message = format!("{error:#}");
                let dependency = [
                    "package not found",
                    "interface not found",
                    "failed to find package",
                    "dependency",
                    "cycle",
                ]
                .iter()
                .any(|needle| message.contains(needle));
                serde_json::json!({
                    "valid": false,
                    "error": message,
                    "errorType": if dependency { "dependency" } else { "parsing" }
                })
                .to_string()
            }
        }
    }

    fn extract_interfaces(content: String) -> String {
        match load_resolve(&content, None, None, &[], false) {
            Ok((resolve, package)) => resolve.packages[package]
                .interfaces
                .keys()
                .cloned()
                .collect::<Vec<_>>()
                .join(", "),
            Err(_) => String::new(),
        }
    }

    fn has_world_definition(content: String) -> bool {
        match load_resolve(&content, None, None, &[], false) {
            Ok((resolve, package)) => !resolve.packages[package].worlds.is_empty(),
            Err(_) => content.contains("world "),
        }
    }

    fn version() -> String {
        env!("WIT_BINDGEN_CORE_VERSION").to_string()
    }

    fn get_wit_bindgen_version() -> String {
        Self::version()
    }

    fn generate_bindings(
        content: String,
        language: String,
        world_name: Option<String>,
        source_path: Option<String>,
        source_files_json: Option<String>,
        features: Vec<String>,
        all_features: bool,
        options_json: String,
    ) -> Result<String, String> {
        generate_bindings_impl(
            &content,
            &language,
            world_name.as_deref(),
            source_path.as_deref(),
            source_files_json.as_deref(),
            &features,
            all_features,
            &options_json,
        )
        .map_err(|error| format!("{language} binding generation failed: {error:#}"))
    }

    fn extract_wit_from_component(bytes: Vec<u8>) -> String {
        match extract_wit_from_component_impl(&bytes) {
            Ok(content) => content,
            Err(error) => {
                eprintln!("WIT extraction failed: {error}");
                String::new()
            }
        }
    }

    fn extract_core_wasm_from_component(bytes: Vec<u8>) -> String {
        match extract_core_wasm_impl(&bytes).and_then(|files| Ok(serde_json::to_string(&files)?)) {
            Ok(files) => files,
            Err(error) => {
                eprintln!("Core wasm extraction failed: {error}");
                "{}".to_string()
            }
        }
    }

    fn is_wit_file_extension(filename: String) -> bool {
        filename.to_lowercase().ends_with(".wit")
    }
}

fn generate_bindings_impl(
    content: &str,
    language: &str,
    world_name: Option<&str>,
    source_path: Option<&str>,
    source_files_json: Option<&str>,
    features: &[String],
    all_features: bool,
    options_json: &str,
) -> anyhow::Result<String> {
    let mut generator = options::generator(language, options_json)?;
    let (mut resolve, package) = resolve_sources!(
        bindgen_parser,
        content,
        source_path,
        source_files_json,
        features,
        all_features
    )?;
    let world = resolve
        .select_world(&[package], world_name)
        .map_err(|error| anyhow!("{}", resolve.render_error(&error.into())))?;
    let mut files = Files::default();
    generator
        .generate(&mut resolve, world, &mut files)
        .map_err(|error| anyhow!("{}", resolve.render_error(&error)))?;
    let files: BTreeMap<_, _> = files
        .iter()
        .map(|(name, bytes)| (name.to_string(), bytes_to_latin1_string(bytes)))
        .collect();
    Ok(serde_json::to_string(&files)?)
}

fn extract_wit_from_component_impl(bytes: &[u8]) -> anyhow::Result<String> {
    let decoded = wcomp::decode(bytes).context("failed to decode component metadata to WIT")?;
    let mut printer = wcomp::WitPrinter::new(wcomp::OutputToString::default());
    let _ = printer.emit_docs(true);
    let resolve = decoded.resolve();
    let main = decoded.package();
    let mut visited = std::collections::HashSet::from([main]);
    let mut queue = std::collections::VecDeque::from([main]);
    while let Some(package) = queue.pop_front() {
        for dependency in resolve.package_direct_deps(package) {
            if visited.insert(dependency) {
                queue.push_back(dependency);
            }
        }
    }
    let nested: Vec<_> = resolve
        .topological_packages()
        .into_iter()
        .filter(|package| *package != main && visited.contains(package))
        .collect();
    printer
        .print(resolve, main, &nested)
        .context("failed to render WIT text from decoded component")?;
    Ok(printer.output.into())
}

fn extract_core_wasm_impl(bytes: &[u8]) -> anyhow::Result<HashMap<String, String>> {
    let mut files = HashMap::new();
    let mut index = 0;
    for payload in Parser::new(0).parse_all(bytes) {
        if let Payload::ModuleSection {
            unchecked_range, ..
        } = payload?
        {
            let start = usize::try_from(unchecked_range.start)
                .context("core module start offset exceeds addressable memory")?;
            let end = usize::try_from(unchecked_range.end)
                .context("core module end offset exceeds addressable memory")?;
            files.insert(
                format!("core{index}.wasm"),
                bytes_to_latin1_string(&bytes[start..end]),
            );
            index += 1;
        }
    }
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::exports::wit_bindgen::wasm::wit_validator::Guest;

    const WIT: &str = "package local:demo; world app { export run: func(); }";

    #[test]
    fn validates_content_and_rejects_invalid_types() {
        assert!(WitBindgenComponent::validate_wit_syntax(
            WIT.into(),
            None,
            None,
            vec![],
            false
        ));
        for text in [
            "",
            "  ",
            "not wit",
            "package local:demo; world app { export run: func() -> unknown; }",
        ] {
            assert!(!WitBindgenComponent::validate_wit_syntax(
                text.into(),
                None,
                None,
                vec![],
                false
            ));
        }
        assert!(WitBindgenComponent::validate_wit_syntax(
            "package foo:foo; interface i { a: func() -> list<u8, 4>; } world app { export i; }"
                .into(),
            None,
            None,
            vec![],
            false
        ));
    }

    #[test]
    fn resolves_split_files_and_separate_packages() {
        let content = "package local:demo; world app { import dep:logger/log; export extra; }";
        let files = serde_json::json!({
            "/main/a.wit": content,
            "/main/b.wit": "interface extra { run: func(); }",
            "/deps/logger/a.wit": "package dep:logger; interface log { write: func(message: string); }"
        }).to_string();
        assert!(load_resolve(content, Some("/main/a.wit"), Some(&files), &[], false).is_ok());
        let generated = generate_bindings_impl(
            content,
            "c",
            Some("app"),
            Some("/main/a.wit"),
            Some(&files),
            &[],
            false,
            "{}",
        )
        .unwrap();
        assert!(generated.contains("app.h"));
    }

    #[test]
    fn generation_errors_are_results_not_files() {
        assert!(WitBindgenComponent::generate_bindings(
            "invalid".into(),
            "c".into(),
            None,
            None,
            None,
            vec![],
            false,
            "{}".into()
        )
        .is_err());
        assert!(generate_bindings_impl(WIT, "cobol", None, None, None, &[], false, "{}").is_err());
    }
}
