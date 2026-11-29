use std::collections::BTreeMap;
use std::mem;
use std::path::Path;

use anyhow::{anyhow, bail, Context};
use wasm_encoder::{ComponentSectionId, Encode, RawSection, Section};
use wasmparser::{Parser, Payload, Validator, WasmFeatures};
use wit_component::{
    embed_component_metadata, ComponentEncoder, DecodedWasm, StringEncoding, WitPrinter,
};
use wit_parser::{LiftLowerAbi, ManglingAndAbi, PackageId, Resolve, WorldId, WorldItem, WorldKey};

mod compose;
mod features;
mod wizer;

wit_bindgen::generate!({
    world: "wasm-tools-wasm",
    path: "wit/wasm-tools.wit",
});

use exports::wasm_tools::wasm::tools as api;

type Result<T> = anyhow::Result<T>;

fn message(error: anyhow::Error) -> String {
    format!("{error:#}")
}

/// Accepts a WebAssembly binary or the text format.
fn to_binary(bytes: &[u8]) -> Result<Vec<u8>> {
    Ok(wat::parse_bytes(bytes)?.into_owned())
}

fn parse_features(features: &Option<String>, base: WasmFeatures) -> Result<WasmFeatures> {
    match features {
        Some(features) => features::apply(features, base),
        None => Ok(base),
    }
}

fn validate_wasm(bytes: &[u8], features: WasmFeatures, validate_custom: bool) -> Result<()> {
    let mut validator = Validator::new_with_features(features);
    let mut custom = validate_custom.then(wasmparser::CustomSectionValidator::new);
    let mut functions = Vec::new();
    let mut parser = Parser::new(0);
    parser.set_features(features);
    for payload in parser.parse_all(bytes) {
        let payload = payload?;
        match validator.payload(&payload)? {
            wasmparser::ValidPayload::Func(func, body) => {
                let module = custom.as_ref().map(|c| c.current_module_id());
                functions.push((func, body, module));
            }
            wasmparser::ValidPayload::Ok
            | wasmparser::ValidPayload::Parser(_)
            | wasmparser::ValidPayload::End(_) => {}
        }
        if let Some(custom) = &mut custom {
            custom.payload(&payload, &validator)?;
        }
    }
    let mut allocations = wasmparser::FuncValidatorAllocations::default();
    for (func, body, module) in functions {
        let index = func.index;
        let mut validator = func.into_validator(mem::take(&mut allocations));
        validator
            .validate(&body)
            .with_context(|| format!("func {} failed to validate", validator.index()))?;
        if let (Some(custom), Some(module)) = (&custom, module) {
            custom.code_section_entry(module, index, &body)?;
        }
        allocations = validator.into_allocations();
    }
    Ok(())
}

fn strip_wasm(input: &[u8], all: bool, delete: &[String]) -> Result<Vec<u8>> {
    let to_delete = delete
        .iter()
        .map(|pattern| regex_lite::Regex::new(pattern).map_err(|e| anyhow!("{e}")))
        .collect::<Result<Vec<_>>>()?;
    let strip_custom_section = |name: &str| {
        if all {
            return true;
        }
        if !to_delete.is_empty() {
            return to_delete.iter().any(|regex| regex.is_match(name));
        }
        name != "name" && !name.starts_with("component-type:") && name != "dylink.0"
    };

    let mut output = Vec::new();
    let mut stack = Vec::new();
    for payload in Parser::new(0).parse_all(input) {
        let payload = payload?;
        match payload {
            Payload::Version { encoding, .. } => {
                output.extend_from_slice(match encoding {
                    wasmparser::Encoding::Component => &wasm_encoder::Component::HEADER,
                    wasmparser::Encoding::Module => &wasm_encoder::Module::HEADER,
                });
            }
            Payload::ModuleSection { .. } | Payload::ComponentSection { .. } => {
                stack.push(mem::take(&mut output));
                continue;
            }
            Payload::End { .. } => {
                let mut parent = match stack.pop() {
                    Some(parent) => parent,
                    None => break,
                };
                if output.starts_with(&wasm_encoder::Component::HEADER) {
                    parent.push(ComponentSectionId::Component as u8);
                } else {
                    parent.push(ComponentSectionId::CoreModule as u8);
                }
                output.encode(&mut parent);
                output = parent;
            }
            _ => {}
        }
        if let Payload::CustomSection(custom) = &payload {
            if strip_custom_section(custom.name()) {
                continue;
            }
        }
        if let Some((id, range)) = payload.as_section() {
            RawSection {
                id,
                data: &input[range.start as usize..range.end as usize],
            }
            .append_to(&mut output);
        }
    }
    Ok(output)
}

fn resolve_with_features(features: &[String], all_features: bool) -> Resolve {
    let mut resolve = Resolve::default();
    resolve.all_features = all_features;
    for feature in features {
        for part in feature.split_whitespace() {
            for part in part.split(',').filter(|s| !s.is_empty()) {
                resolve.features.insert(part.to_string());
            }
        }
    }
    resolve
}

fn load_sources(sources: &api::WitSources) -> Result<(Resolve, PackageId)> {
    let mut groups: BTreeMap<String, Vec<(String, &str)>> = BTreeMap::new();
    for (path, text) in &sources.files {
        let path = path.replace('\\', "/");
        let directory = Path::new(&path)
            .parent()
            .map(|p| p.to_string_lossy().trim_matches('/').to_string())
            .unwrap_or_default();
        groups.entry(directory).or_default().push((path, text));
    }
    let main = sources
        .main
        .as_deref()
        .unwrap_or("")
        .trim_matches('/')
        .to_string();
    let parse = |files: Vec<(String, &str)>| {
        let mut map = wit_parser::SourceMap::default();
        for (path, text) in files {
            map.push_str(&path, text);
        }
        map.parse()
            .map_err(|(map, error)| anyhow!("{}", error.render(&map)))
    };
    let main_group = parse(
        groups
            .remove(&main)
            .with_context(|| format!("no WIT files found in `{main}`"))?,
    )?;
    let dependencies = groups
        .into_values()
        .map(parse)
        .collect::<Result<Vec<_>>>()?;
    let mut resolve = resolve_with_features(&sources.features, sources.all_features);
    let package = resolve
        .push_groups(main_group, dependencies)
        .map_err(|error| anyhow!("{}", resolve.render_error(&error.into())))?;
    Ok((resolve, package))
}

fn string_encoding(encoding: &Option<String>) -> Result<StringEncoding> {
    match encoding.as_deref() {
        None => Ok(StringEncoding::UTF8),
        Some(encoding) => encoding.parse(),
    }
}

fn embed(
    sources: &api::WitSources,
    wasm: Option<&[u8]>,
    options: &api::EmbedOptions,
) -> Result<Vec<u8>> {
    let (mut resolve, package) = load_sources(sources)?;
    let world = resolve.select_world(&[package], options.world.as_deref())?;
    let encoding = string_encoding(&options.encoding)?;
    if options.emit_canonical_names {
        resolve.merge_world_imports_based_on_semver(world)?;
    }
    if options.only_custom {
        return wit_component::metadata::encode(
            &resolve,
            world,
            encoding,
            None,
            options.emit_canonical_names,
        );
    }
    let mut module = match &options.dummy {
        Some(dummy) => {
            let mangling = match dummy.mangling {
                api::Mangling::Standard32 => {
                    if !matches!(dummy.abi, api::DummyAbi::Sync) {
                        bail!("non-legacy mangling not yet supported when generating async dummy modules");
                    }
                    ManglingAndAbi::Standard32
                }
                api::Mangling::Legacy => ManglingAndAbi::Legacy(match dummy.abi {
                    api::DummyAbi::Sync => LiftLowerAbi::Sync,
                    api::DummyAbi::AsyncCallback => LiftLowerAbi::AsyncCallback,
                    api::DummyAbi::AsyncStackful => LiftLowerAbi::AsyncStackful,
                }),
            };
            wit_component::dummy_module(&resolve, world, mangling)
        }
        None => to_binary(
            wasm.context("a core module is required unless `dummy` or `onlyCustom` is set")?,
        )?,
    };
    embed_component_metadata(
        &mut module,
        &resolve,
        world,
        encoding,
        options.emit_canonical_names,
    )?;
    Ok(module)
}

fn decode_input(sources: Option<&api::WitSources>, wasm: Option<&[u8]>) -> Result<DecodedWasm> {
    if let Some(sources) = sources {
        let (resolve, package) = load_sources(sources)?;
        return Ok(DecodedWasm::WitPackage(resolve, package));
    }
    let wasm = to_binary(wasm.context("either WIT sources or a WebAssembly binary is required")?)?;
    if Parser::is_component(&wasm) {
        return wit_component::decode(&wasm);
    }
    let (found, bindgen) = wit_component::metadata::decode(&wasm)?;
    if found.is_none() {
        bail!(
            "input is a core wasm module with no `component-type*` custom sections meaning that \
             there is not WIT information; is the information not embedded or is this supposed \
             to be a component?"
        )
    }
    Ok(DecodedWasm::Component(bindgen.resolve, bindgen.world))
}

fn select(
    decoded: &mut DecodedWasm,
    world: Option<&str>,
    operation: &str,
) -> Result<(Resolve, WorldId)> {
    match (&mut *decoded, world) {
        (DecodedWasm::Component(resolve, id), None) => Ok((mem::take(resolve), *id)),
        (DecodedWasm::Component(..), Some(_)) => bail!(
            "`{operation}` with an explicit world is not compatible with a component input"
        ),
        (DecodedWasm::WitPackage(resolve, package), world) => {
            let id = resolve.select_world(&[*package], world)?;
            Ok((mem::take(resolve), id))
        }
    }
}

fn transform(decoded: &mut DecodedWasm, operation: &api::WitTransform) -> Result<()> {
    match operation {
        api::WitTransform::Importize(name) => importize(decoded, None, name)?,
        api::WitTransform::ImportizeWorld((world, name)) => importize(decoded, Some(world), name)?,
        api::WitTransform::Exportize((name, imports)) => exportize(decoded, None, name, imports)?,
        api::WitTransform::ExportizeWorld((world, name, imports)) => {
            exportize(decoded, Some(world), name, imports)?
        }
        api::WitTransform::MergeWorldImportsBasedOnSemver(world) => {
            if matches!(decoded, DecodedWasm::Component(..)) {
                bail!("merging world imports based on semver is not compatible with a component input");
            }
            let (mut resolve, id) = select(decoded, Some(world), "merge-world-imports-based-on-semver")?;
            resolve
                .merge_world_imports_based_on_semver(id)
                .context("failed to merge world imports based on semver")?;
            *decoded = DecodedWasm::Component(resolve, id);
        }
        api::WitTransform::GenerateNominalTypeIds(world) => {
            let (mut resolve, package) = match decoded {
                DecodedWasm::Component(resolve, id) => {
                    let package = resolve.worlds[*id].package.unwrap();
                    (mem::take(resolve), package)
                }
                DecodedWasm::WitPackage(resolve, package) => (mem::take(resolve), *package),
            };
            let id = resolve.select_world(&[package], Some(world))?;
            resolve.generate_nominal_type_ids(id);
            *decoded = DecodedWasm::Component(resolve, id);
        }
    }
    Ok(())
}

fn importize(decoded: &mut DecodedWasm, world: Option<&str>, name: &Option<String>) -> Result<()> {
    let (mut resolve, id) = select(decoded, world, "importize")?;
    resolve
        .importize(id, name.clone())
        .context("failed to move world exports to imports")?;
    *decoded = DecodedWasm::Component(resolve, id);
    Ok(())
}

fn exportize(
    decoded: &mut DecodedWasm,
    world: Option<&str>,
    name: &Option<String>,
    imports: &[String],
) -> Result<()> {
    let (mut resolve, id) = select(decoded, world, "exportize")?;
    let matching: Vec<WorldKey> = resolve.worlds[id]
        .imports
        .keys()
        .filter(|key| match key {
            WorldKey::Name(n) => imports.iter().any(|f| f == n),
            WorldKey::Interface(iface) => resolve.interfaces[*iface]
                .name
                .as_ref()
                .is_some_and(|n| imports.iter().any(|f| f == n)),
        })
        .cloned()
        .collect();
    let filter = |key: &WorldKey, _: &WorldItem| matching.contains(key);
    let filter: Option<&dyn Fn(&WorldKey, &WorldItem) -> bool> =
        if imports.is_empty() { None } else { Some(&filter) };
    resolve
        .exportize(id, name.clone(), filter)
        .context("failed to move world imports to exports")?;
    *decoded = DecodedWasm::Component(resolve, id);
    Ok(())
}

fn decoded_with(
    sources: Option<&api::WitSources>,
    wasm: Option<&[u8]>,
    options: &api::WitOptions,
) -> Result<DecodedWasm> {
    let mut decoded = decode_input(sources, wasm)?;
    if let Some(operation) = &options.transform {
        transform(&mut decoded, operation)?;
    }
    Ok(decoded)
}

fn print_wit(decoded: &DecodedWasm, no_docs: bool) -> Result<String> {
    let resolve = decoded.resolve();
    let main = decoded.package();
    let others = resolve
        .packages
        .iter()
        .map(|(id, _)| id)
        .filter(|id| *id != main)
        .collect::<Vec<_>>();
    let mut printer = WitPrinter::default();
    printer.emit_docs(!no_docs);
    printer.print(resolve, main, &others)?;
    Ok(printer.output.to_string())
}

fn encode_wit(decoded: &DecodedWasm, options: &api::WitOptions) -> Result<Vec<u8>> {
    let bytes = wit_component::encode(
        decoded.resolve(),
        decoded.package(),
        options.emit_canonical_names,
    )?;
    if options.validate {
        Validator::new_with_features(WasmFeatures::all()).validate_all(&bytes)?;
    }
    Ok(bytes)
}

fn component_new(wasm: &[u8], options: &api::NewOptions) -> Result<Vec<u8>> {
    let wasm = to_binary(wasm)?;
    let mut encoder = ComponentEncoder::default();
    encoder
        .validate(options.validate)
        .reject_legacy_names(options.reject_legacy_names)
        .debug_names(options.debug_names)
        .shim_return_call_ref(options.return_call_ref)
        .merge_imports_based_on_semver(options.merge_imports_based_on_semver)
        .realloc_via_memory_grow(options.realloc_via_memory_grow)
        .emit_canonical_names(options.emit_canonical_names);
    for adapter in &options.adapters {
        encoder.adapter(&adapter.name, &to_binary(&adapter.wasm)?)?;
    }
    encoder.module(&wasm)?;
    encoder
        .import_name_map(options.import_names.iter().cloned().collect())
        .encode()
        .context("failed to encode a component from module")
}

struct WasmToolsComponent;
export!(WasmToolsComponent);

impl api::Guest for WasmToolsComponent {
    fn version() -> String {
        env!("WASM_TOOLS_VERSION").to_string()
    }

    fn parse(text: String, path: Option<String>) -> std::result::Result<Vec<u8>, String> {
        wat::Parser::new()
            .parse_bytes(path.as_deref().map(Path::new), text.as_bytes())
            .map(|bytes| bytes.into_owned())
            .map_err(|error| message(error.into()))
    }

    fn print(wasm: Vec<u8>, options: api::PrintOptions) -> std::result::Result<String, String> {
        (|| {
            let wasm = to_binary(&wasm)?;
            let mut config = wasmprinter::Config::new();
            config.features(parse_features(&options.features, WasmFeatures::all())?);
            config.print_offsets(options.print_offsets);
            config.print_skeleton(options.skeleton);
            config.name_unnamed(options.name_unnamed);
            config.fold_instructions(options.fold_instructions);
            config.print_operand_stack(options.print_operand_stack);
            if let Some(indent) = &options.indent_text {
                config.indent_text(indent);
            }
            let mut output = String::new();
            config.print(&wasm, &mut wasmprinter::PrintFmtWrite(&mut output))?;
            Ok(output)
        })()
        .map_err(message)
    }

    fn validate(
        wasm: Vec<u8>,
        features: Option<String>,
        validate_custom: bool,
    ) -> std::result::Result<(), String> {
        (|| {
            let wasm = to_binary(&wasm)?;
            validate_wasm(
                &wasm,
                parse_features(&features, WasmFeatures::default())?,
                validate_custom,
            )
        })()
        .map_err(message)
    }

    fn wizer(
        wasm: Vec<u8>,
        options: api::WizerOptions,
    ) -> std::result::Result<Vec<u8>, String> {
        (|| {
            wizer::Options {
                init_func: options.init_func.unwrap_or_else(|| "wizer.initialize".into()),
                func_renames: options.renames,
                allow_wasi: options.allow_wasi,
                inherit_stdio: options.inherit_stdio,
                inherit_env: options.inherit_env,
                keep_init_func: options.keep_init_func,
                wasm_multi_memory: options.wasm_multi_memory,
                wasm_multi_value: options.wasm_multi_value,
                wasm_bulk_memory: options.wasm_bulk_memory,
                wasm_simd: options.wasm_simd,
                wasm_reference_types: options.wasm_reference_types,
            }
            .run(&wasm)
        })()
        .map_err(message)
    }

    fn strip(
        wasm: Vec<u8>,
        all: bool,
        delete: Vec<String>,
    ) -> std::result::Result<Vec<u8>, String> {
        (|| strip_wasm(&to_binary(&wasm)?, all, &delete))().map_err(message)
    }

    fn component_new(
        wasm: Vec<u8>,
        options: api::NewOptions,
    ) -> std::result::Result<Vec<u8>, String> {
        component_new(&wasm, &options).map_err(message)
    }

    fn component_embed(
        sources: api::WitSources,
        wasm: Option<Vec<u8>>,
        options: api::EmbedOptions,
    ) -> std::result::Result<Vec<u8>, String> {
        embed(&sources, wasm.as_deref(), &options).map_err(message)
    }

    fn component_wit(
        sources: Option<api::WitSources>,
        wasm: Option<Vec<u8>>,
        options: api::WitOptions,
    ) -> std::result::Result<String, String> {
        (|| {
            print_wit(
                &decoded_with(sources.as_ref(), wasm.as_deref(), &options)?,
                options.no_docs,
            )
        })()
        .map_err(message)
    }

    fn component_wit_encode(
        sources: Option<api::WitSources>,
        wasm: Option<Vec<u8>>,
        options: api::WitOptions,
    ) -> std::result::Result<Vec<u8>, String> {
        (|| {
            encode_wit(
                &decoded_with(sources.as_ref(), wasm.as_deref(), &options)?,
                &options,
            )
        })()
        .map_err(message)
    }

    fn compose(
        root: Vec<u8>,
        definitions: Vec<api::Definition>,
        options: api::ComposeOptions,
    ) -> std::result::Result<Vec<u8>, String> {
        compose::compose(&root, definitions, &options).map_err(message)
    }
}
