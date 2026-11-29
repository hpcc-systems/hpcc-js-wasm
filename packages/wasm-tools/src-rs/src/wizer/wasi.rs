//! A minimal WASI preview1 host for running initializers under `wasmi`.

use anyhow::Result;
use std::io::Write;
use wasmi::{Caller, Error, Linker, Module, Val};

const ESUCCESS: i32 = 0;
const EBADF: i32 = 8;
const EINVAL: i32 = 28;
const ENOSYS: i32 = 52;

pub struct State {
    inherit_stdio: bool,
    clock_ns: u64,
    random: u64,
}

impl State {
    pub fn new(opts: &super::Options) -> Self {
        State {
            inherit_stdio: opts.inherit_stdio,
            clock_ns: 0,
            random: 0x9E37_79B9_7F4A_7C15,
        }
    }

    fn next_random(&mut self) -> u8 {
        // xorshift64*, deterministic so repeated runs produce identical output.
        self.random ^= self.random >> 12;
        self.random ^= self.random << 25;
        self.random ^= self.random >> 27;
        (self.random.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 56) as u8
    }
}

pub fn define_imports(linker: &mut Linker<State>, module: &Module, allow_wasi: bool) -> Result<()> {
    for import in module.imports() {
        let (module_name, name) = (import.module().to_string(), import.name().to_string());
        let wasmi::ExternType::Func(ty) = import.ty() else {
            anyhow::bail!(
                "Error: attempted to import unknown item: '{}' '{}'",
                module_name,
                name
            );
        };
        if module_name == "wasi_snapshot_preview1" && allow_wasi {
            let n = name.clone();
            linker.func_new(&module_name, &name, ty.clone(), move |caller, params, results| {
                wasi_call(&n, caller, params, results)
            })?;
        } else {
            let label = format!("'{}' '{}'", module_name, name);
            linker.func_new(&module_name, &name, ty.clone(), move |_, _, _| {
                Err(Error::new(format!(
                    "Error: attempted to call an unknown imported function: {}\n\
                     \n\
                     You cannot call arbitrary imported functions during Wizer initialization.",
                    label
                )))
            })?;
        }
    }
    Ok(())
}

fn memory(caller: &mut Caller<'_, State>) -> Result<wasmi::Memory, Error> {
    caller
        .get_export("memory")
        .and_then(|e| e.into_memory())
        .ok_or_else(|| Error::new("WASI call requires an exported `memory`"))
}

fn rd_u32(caller: &Caller<'_, State>, mem: &wasmi::Memory, addr: u32) -> Result<u32, Error> {
    let mut b = [0u8; 4];
    mem.read(caller, addr as usize, &mut b)
        .map_err(|e| Error::new(e.to_string()))?;
    Ok(u32::from_le_bytes(b))
}

fn wr(caller: &mut Caller<'_, State>, mem: &wasmi::Memory, addr: u32, bytes: &[u8]) -> Result<(), Error> {
    mem.write(caller, addr as usize, bytes)
        .map_err(|e| Error::new(e.to_string()))
}

fn wasi_call(name: &str, mut caller: Caller<'_, State>, params: &[Val], results: &mut [Val]) -> Result<(), Error> {
    let p = |i: usize| -> u32 {
        match &params[i] {
            Val::I32(v) => *v as u32,
            Val::I64(v) => *v as u32,
            _ => 0,
        }
    };
    let mut errno = ESUCCESS;
    match name {
        "proc_exit" => return Err(Error::i32_exit(p(0) as i32)),
        "args_sizes_get" | "environ_sizes_get" => {
            let mem = memory(&mut caller)?;
            wr(&mut caller, &mem, p(0), &0u32.to_le_bytes())?;
            wr(&mut caller, &mem, p(1), &0u32.to_le_bytes())?;
        }
        "args_get" | "environ_get" => {}
        "clock_res_get" => {
            let mem = memory(&mut caller)?;
            wr(&mut caller, &mem, p(1), &1_000u64.to_le_bytes())?;
        }
        "clock_time_get" => {
            // Time is virtual and monotonic to keep initialization deterministic.
            let mem = memory(&mut caller)?;
            caller.data_mut().clock_ns += 1_000;
            let t = caller.data().clock_ns;
            wr(&mut caller, &mem, p(2) as u32, &t.to_le_bytes())?;
        }
        "random_get" => {
            let mem = memory(&mut caller)?;
            let buf: Vec<u8> = (0..p(1)).map(|_| caller.data_mut().next_random()).collect();
            wr(&mut caller, &mem, p(0), &buf)?;
        }
        "sched_yield" => {}
        "fd_write" => {
            let fd = p(0);
            let mem = memory(&mut caller)?;
            let (iovs, n, out) = (p(1), p(2), p(3));
            let mut written = 0u32;
            if fd != 1 && fd != 2 {
                errno = EBADF;
            } else {
                for i in 0..n {
                    let ptr = rd_u32(&caller, &mem, iovs + i * 8)?;
                    let len = rd_u32(&caller, &mem, iovs + i * 8 + 4)?;
                    let mut buf = vec![0u8; len as usize];
                    mem.read(&caller, ptr as usize, &mut buf)
                        .map_err(|e| Error::new(e.to_string()))?;
                    if caller.data().inherit_stdio {
                        let _ = if fd == 1 {
                            std::io::stdout().write_all(&buf)
                        } else {
                            std::io::stderr().write_all(&buf)
                        };
                    }
                    written += len;
                }
                wr(&mut caller, &mem, out, &written.to_le_bytes())?;
            }
        }
        "fd_read" | "fd_pread" => {
            // Stdin is always at EOF.
            if p(0) == 0 {
                let mem = memory(&mut caller)?;
                let out = if name == "fd_read" { p(3) } else { p(4) };
                wr(&mut caller, &mem, out, &0u32.to_le_bytes())?;
            } else {
                errno = EBADF;
            }
        }
        "fd_fdstat_get" => {
            if p(0) <= 2 {
                let mem = memory(&mut caller)?;
                let mut stat = [0u8; 24];
                stat[0] = 2; // character device
                wr(&mut caller, &mem, p(1), &stat)?;
            } else {
                errno = EBADF;
            }
        }
        "fd_prestat_get" | "fd_prestat_dir_name" | "fd_close" | "fd_seek" | "fd_tell"
        | "fd_filestat_get" | "fd_sync" | "fd_datasync" | "fd_advise" | "fd_allocate"
        | "fd_fdstat_set_flags" | "fd_fdstat_set_rights" | "fd_filestat_set_size"
        | "fd_filestat_set_times" | "fd_pwrite" | "fd_readdir" | "fd_renumber" => errno = EBADF,
        "poll_oneoff" => errno = EINVAL,
        _ => errno = ENOSYS,
    }
    if let Some(r) = results.first_mut() {
        *r = Val::I32(errno);
    }
    Ok(())
}
