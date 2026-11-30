//! Wasm pre-initialization, forked from Wizer 10.0.0
//! (<https://github.com/bytecodealliance/wizer>, Apache-2.0 WITH LLVM-exception).
//!
//! The parse / instrument / snapshot / rewrite passes are Wizer's own.  The
//! Wasmtime executor was replaced with the pure-Rust `wasmi` interpreter and a
//! small WASI preview1 host so that this can run inside a Wasm component.

mod info;
mod instrument;
mod parse;
mod rewrite;
mod snapshot;
mod stack_ext;
mod translate;
mod wasi;

use anyhow::{Context, Result};
use std::collections::{HashMap, HashSet};
use wasmparser::WasmFeatures;

pub struct Options {
    pub init_func: String,
    pub func_renames: Vec<String>,
    pub allow_wasi: bool,
    pub inherit_stdio: bool,
    /// Accepted for compatibility; the guest never sees host environment variables.
    #[allow(dead_code)]
    pub inherit_env: bool,
    pub keep_init_func: bool,
    pub wasm_multi_memory: bool,
    pub wasm_multi_value: bool,
    pub wasm_bulk_memory: bool,
    pub wasm_simd: bool,
    pub wasm_reference_types: bool,
}

pub(crate) type Wizer = Options;

pub(crate) struct FuncRenames {
    pub(crate) rename_src_to_dst: HashMap<String, String>,
    pub(crate) rename_dsts: HashSet<String>,
}

impl FuncRenames {
    fn parse(renames: &[String]) -> Result<FuncRenames> {
        let mut ret = FuncRenames {
            rename_src_to_dst: HashMap::new(),
            rename_dsts: HashSet::new(),
        };
        for spec in renames {
            let equal = spec
                .trim()
                .find('=')
                .ok_or_else(|| anyhow::anyhow!("Invalid function rename part: {}", spec))?;
            let dst = spec[..equal].to_owned();
            let src = spec[equal + 1..].to_owned();
            if ret.rename_dsts.contains(&dst) {
                anyhow::bail!("Duplicated function rename dst {}", dst);
            }
            if ret.rename_src_to_dst.contains_key(&src) {
                anyhow::bail!("Duplicated function rename src {}", src);
            }
            ret.rename_dsts.insert(dst.clone());
            ret.rename_src_to_dst.insert(src, dst);
        }
        Ok(ret)
    }
}

impl Options {
    fn wasm_features(&self) -> WasmFeatures {
        let mut features = WasmFeatures::WASM2;
        features.set(WasmFeatures::MULTI_MEMORY, self.wasm_multi_memory);
        features.set(WasmFeatures::MULTI_VALUE, self.wasm_multi_value);
        features.set(WasmFeatures::BULK_MEMORY, self.wasm_bulk_memory);
        features.set(WasmFeatures::SIMD, self.wasm_simd);
        features.set(WasmFeatures::REFERENCE_TYPES, self.wasm_reference_types);
        features.set(WasmFeatures::TAIL_CALL, true);
        features.set(WasmFeatures::EXTENDED_CONST, true);
        features
    }

    fn wasm_validate(&self, wasm: &[u8]) -> Result<()> {
        let mut validator = wasmparser::Validator::new_with_features(self.wasm_features());
        validator.validate_all(wasm)?;

        // Reject instructions that manipulate state we don't snapshot.
        for payload in wasmparser::Parser::new(0).parse_all(wasm) {
            if let wasmparser::Payload::CodeSectionEntry(code) = payload? {
                let mut ops = code.get_operators_reader()?;
                while !ops.eof() {
                    use wasmparser::Operator::*;
                    let what = match ops.read()? {
                        TableCopy { .. } => "`table.copy`",
                        TableInit { .. } => "`table.init`",
                        ElemDrop { .. } => "`elem.drop`",
                        DataDrop { .. } => "`data.drop`",
                        TableSet { .. } => "`table.set`",
                        TableGet { .. } => "`table.get`",
                        RefNull { .. } => "`ref.null`",
                        RefIsNull => "`ref.is_null`",
                        TypedSelect { .. } => "typed `select`",
                        RefFunc { .. } => "`ref.func`",
                        TableSize { .. } => "`table.size`",
                        TableGrow { .. } => "`table.grow`",
                        TableFill { .. } => "`table.fill`",
                        _ => continue,
                    };
                    anyhow::bail!("unsupported {} instruction", what);
                }
            }
        }
        Ok(())
    }

    fn validate_init_func(&self, module: &wasmi::Module) -> Result<()> {
        for export in module.exports() {
            if export.name() != self.init_func {
                continue;
            }
            return match export.ty() {
                wasmi::ExternType::Func(ty) => {
                    if !ty.params().is_empty() || !ty.results().is_empty() {
                        anyhow::bail!(
                            "the Wasm module's `{}` function export does not have type `[] -> []`",
                            self.init_func
                        );
                    }
                    Ok(())
                }
                _ => anyhow::bail!(
                    "the Wasm module's `{}` export is not a function",
                    self.init_func
                ),
            };
        }
        anyhow::bail!(
            "the Wasm module does not have a `{}` export",
            self.init_func
        )
    }

    fn initialize(
        &self,
        engine: &wasmi::Engine,
        store: &mut wasmi::Store<wasi::State>,
        module: &wasmi::Module,
    ) -> Result<(wasmi::Instance, bool)> {
        let mut linker = wasmi::Linker::new(engine);
        wasi::define_imports(&mut linker, module, self.allow_wasi)?;

        let instance = linker
            .instantiate_and_start(&mut *store, module)
            .context("failed to instantiate the Wasm module")?;

        let mut has_wasi_initialize = false;
        if let Ok(f) = instance.get_typed_func::<(), ()>(&*store, "_initialize") {
            has_wasi_initialize = true;
            f.call(&mut *store, ())
                .context("calling the Reactor initialization function")?;
            if self.init_func == "_initialize" {
                return Ok((instance, has_wasi_initialize));
            }
        }

        let init_func = instance
            .get_typed_func::<(), ()>(&*store, &self.init_func)
            .expect("checked by `validate_init_func`");
        init_func
            .call(&mut *store, ())
            .with_context(|| format!("the `{}` function trapped", self.init_func))?;

        Ok((instance, has_wasi_initialize))
    }

    /// Initialize the given Wasm, snapshot it, and return the pre-initialized module.
    pub fn run(&self, wasm: &[u8]) -> Result<Vec<u8>> {
        let renames = FuncRenames::parse(&self.func_renames)?;
        self.wasm_validate(wasm)?;

        let mut cx = parse::parse(wasm)?;
        let instrumented = instrument::instrument(&cx);

        let mut config = wasmi::Config::default();
        config.wasm_multi_memory(self.wasm_multi_memory);
        config.wasm_multi_value(self.wasm_multi_value);
        config.wasm_bulk_memory(self.wasm_bulk_memory);
        config.wasm_simd(self.wasm_simd);
        config.wasm_reference_types(self.wasm_reference_types);
        config.wasm_tail_call(true);
        config.wasm_extended_const(true);
        let engine = wasmi::Engine::new(&config);
        let mut store = wasmi::Store::new(&engine, wasi::State::new(self));
        let module = wasmi::Module::new(&engine, &instrumented)
            .context("failed to compile the Wasm module")?;
        self.validate_init_func(&module)?;

        let (instance, has_wasi_initialize) = self.initialize(&engine, &mut store, &module)?;
        let snapshot = snapshot::snapshot(&mut store, &instance);
        Ok(self.rewrite(&mut cx, &snapshot, &renames, has_wasi_initialize))
    }
}
