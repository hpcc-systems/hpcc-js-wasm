//! `wasm-tools compose`, limited to definition components.
//!
//! The upstream `ComponentComposer` reads every component from the file
//! system, which is unavailable here.  This follows its algorithm for the
//! `--definitions` use case: every instance import of the root component is
//! satisfied by the first definition exporting an instance with that name and
//! all other imports stay imports of the composed component.

use anyhow::{bail, Context, Result};
use wasm_compose::graph::{Component, CompositionGraph, EncodeOptions};
use wasmparser::{ComponentExternalKind, Validator, WasmFeatures};

use crate::exports::wasm_tools::wasm::tools::{ComposeOptions, Definition};

pub fn compose(root: &[u8], definitions: Vec<Definition>, options: &ComposeOptions) -> Result<Vec<u8>> {
    let mut validator = Validator::new_with_features(WasmFeatures::all());
    let mut graph = CompositionGraph::new();
    let root_id = graph.add_component(Component::from_bytes(&mut validator, "root", root.to_vec())?)?;

    let mut defined = Vec::new();
    for definition in &definitions {
        let component = Component::from_bytes(&mut validator, definition.name.as_str(), definition.wasm.clone())?;
        defined.push((definition.name.as_str(), graph.add_component(component)?, None));
    }

    let root_instance = graph.instantiate(root_id)?;
    let imports: Vec<_> = graph
        .get_component(root_id)
        .unwrap()
        .imports()
        .map(|(index, name, _)| (index, name.to_string()))
        .collect();
    if imports.is_empty() {
        bail!("component `root` does not import any instances");
    }

    let mut instances = 1;
    for (import, name) in imports {
        let found = defined.iter().position(|(_, id, _)| {
            matches!(
                graph.get_component(*id).unwrap().export_by_name(&name),
                Some((_, ComponentExternalKind::Instance, _))
            )
        });
        let Some(position) = found else {
            if options.disallow_imports {
                bail!(
                    "a dependency named `{name}` could not be found and instance imports are not allowed"
                );
            }
            continue;
        };
        let (definition, component, instance) = &mut defined[position];
        let export = graph.get_component(*component).unwrap().export_by_name(&name).unwrap().0;
        let instance = match instance {
            Some(instance) => *instance,
            None => {
                instances += 1;
                *instance.insert(graph.instantiate(*component)?)
            }
        };
        graph
            .connect(instance, Some(export), root_instance, import)
            .with_context(|| {
                format!("failed to connect instance `root` to definition component `{definition}`")
            })?;
    }

    if instances == 1 {
        bail!("no dependencies of component `root` were found");
    }

    let bytes = graph.encode(EncodeOptions {
        define_components: !options.import_components,
        export: Some(root_instance),
        validate: false,
    })?;
    if !options.skip_validation {
        Validator::new_with_features(WasmFeatures::all())
            .validate_all(&bytes)
            .context("failed to validate output component")?;
    }
    Ok(bytes)
}
