use std::convert::TryFrom;
use wasmi::{Instance, Store, Val};

const WASM_PAGE_SIZE: u64 = 65_536;

/// The maximum number of data segments that we will emit. Most
/// engines support more than this, but we want to leave some
/// headroom.
const MAX_DATA_SEGMENTS: usize = 10_000;

/// A "snapshot" of Wasm state from its default value after having been initialized.
pub struct Snapshot {
    /// Maps global index to its initialized value.
    pub globals: Vec<Val>,

    /// A new minimum size for each memory (in units of pages).
    pub memory_mins: Vec<u64>,

    /// Segments of non-zero memory.
    pub data_segments: Vec<DataSegment>,
}

/// A data segment initializer for a memory.
pub struct DataSegment {
    /// The index of this data segment's memory.
    pub memory_index: u32,

    /// The offset within the memory that `data` should be copied to.
    pub offset: u32,

    /// This segment's initialized memory.
    pub data: Vec<u8>,
}

#[derive(Clone, Copy)]
struct Range {
    memory_index: u32,
    offset: u32,
    len: u32,
}

impl Range {
    /// What is the gap between two consecutive ranges?
    fn gap(&self, other: &Self) -> u32 {
        debug_assert_eq!(self.memory_index, other.memory_index);
        debug_assert!(self.offset + self.len <= other.offset);
        other.offset - (self.offset + self.len)
    }

    fn merge(&self, other: &Self) -> Range {
        let gap = self.gap(other);
        Range {
            offset: self.offset,
            len: self.len + gap + other.len,
            ..*self
        }
    }
}

/// Snapshot the given instance's globals and memories from the Wasm defaults.
pub fn snapshot<T>(store: &mut Store<T>, instance: &Instance) -> Snapshot {
    log::debug!("Snapshotting the initialized state");

    let globals = snapshot_globals(store, instance);
    let (memory_mins, data_segments) = snapshot_memories(store, instance);

    Snapshot {
        globals,
        memory_mins,
        data_segments,
    }
}

fn snapshot_globals<T>(store: &mut Store<T>, instance: &Instance) -> Vec<Val> {
    let mut globals = vec![];
    while let Some(global) = instance.get_global(&mut *store, &format!("__wizer_global_{}", globals.len())) {
        globals.push(global.get(&*store));
    }
    globals
}

/// Find the initialized minimum page size of each memory, as well as all
/// regions of non-zero memory.
fn snapshot_memories<T>(store: &mut Store<T>, instance: &Instance) -> (Vec<u64>, Vec<DataSegment>) {
    let mut memory_mins = vec![];
    let mut ranges = vec![];
    let mut memories = vec![];
    while let Some(memory) = instance.get_memory(&mut *store, &format!("__wizer_memory_{}", memories.len())) {
        let memory_index = memories.len() as u32;
        let num_wasm_pages = memory.size(&*store);
        memory_mins.push(num_wasm_pages);
        let data = memory.data(&*store);

        for i in 0..num_wasm_pages {
            let page_end = ((i + 1) * WASM_PAGE_SIZE) as usize;
            let mut start = (i * WASM_PAGE_SIZE) as usize;
            while start < page_end {
                let Some(nonzero) = data[start..page_end].iter().position(|byte| *byte != 0) else {
                    break;
                };
                start += nonzero;
                let end = data[start..page_end]
                    .iter()
                    .position(|byte| *byte == 0)
                    .map_or(page_end, |zero| start + zero);
                ranges.push(Range {
                    memory_index,
                    offset: u32::try_from(start).unwrap(),
                    len: u32::try_from(end - start).unwrap(),
                });
                start = end;
            }
        }
        memories.push(memory);
    }

    if ranges.is_empty() {
        return (memory_mins, vec![]);
    }

    // Merge contiguous segments (split at Wasm page boundaries) or segments
    // within four bytes of each other: the minimum overhead of a new active
    // data segment.
    const MIN_ACTIVE_SEGMENT_OVERHEAD: u32 = 4;
    let mut merged = Vec::with_capacity(ranges.len());
    merged.push(ranges[0]);
    for b in &ranges[1..] {
        let a = merged.last_mut().unwrap();
        if a.memory_index != b.memory_index || a.gap(b) > MIN_ACTIVE_SEGMENT_OVERHEAD {
            merged.push(*b);
            continue;
        }
        *a = a.merge(b);
    }

    remove_excess_segments(&mut merged);

    let segments = merged
        .into_iter()
        .map(|range| {
            let data = memories[range.memory_index as usize].data(&*store);
            let start = range.offset as usize;
            DataSegment {
                memory_index: range.memory_index,
                offset: range.offset,
                data: data[start..start + range.len as usize].to_vec(),
            }
        })
        .collect();
    (memory_mins, segments)
}

/// Engines apply a limit on how many segments a module may contain, so merge
/// segments with the smallest gaps until the number fits.
fn remove_excess_segments(merged: &mut Vec<Range>) {
    if merged.len() < MAX_DATA_SEGMENTS {
        return;
    }

    let excess = merged.len() - MAX_DATA_SEGMENTS;

    #[derive(Clone, Copy)]
    struct GapIndex {
        gap: u32,
        index: u32,
    }

    let mut smallest_gaps = Vec::with_capacity(merged.len() - 1);
    for (index, w) in merged.windows(2).enumerate() {
        if w[0].memory_index != w[1].memory_index {
            continue;
        }
        smallest_gaps.push(GapIndex {
            gap: w[0].gap(&w[1]),
            index: u32::try_from(index).unwrap(),
        });
    }
    smallest_gaps.sort_unstable_by_key(|g| g.gap);
    smallest_gaps.truncate(excess);

    // Merge in reverse index order so earlier indices stay valid.
    smallest_gaps.sort_unstable_by(|a, b| a.index.cmp(&b.index).reverse());
    for GapIndex { index, .. } in smallest_gaps {
        let index = usize::try_from(index).unwrap();
        merged[index] = merged[index].merge(&merged[index + 1]);
        merged.swap_remove(index + 1);
    }

    merged.sort_by_key(|s| (s.memory_index, s.offset));
}
