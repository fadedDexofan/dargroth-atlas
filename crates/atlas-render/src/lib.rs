#![forbid(unsafe_code)]

mod layout;
mod mesh;
mod scene;
mod surface;
mod tree;

pub use layout::Layout;
pub use mesh::Mesh;
pub use scene::{Ray, Scene, View};
pub use surface::{Camera, Frame, Triangle};
pub use tree::Tree;

#[derive(Debug, PartialEq, Eq)]
pub enum RenderError {
    Buffer,
    Coordinate,
    Face,
    Viewport,
    Capacity,
}

use RenderError::{Buffer, Capacity, Coordinate, Face, Viewport};

type Result<T> = std::result::Result<T, RenderError>;

fn records<T, const N: usize>(slice: &[T]) -> Result<&[[T; N]]> {
    match slice.as_chunks() {
        (rows, []) => Ok(rows),
        _ => Err(Buffer),
    }
}

fn resize<T: Clone>(values: &mut Vec<T>, len: usize, fill: T) -> Result<()> {
    values
        .try_reserve(len.saturating_sub(values.len()))
        .map_err(|_| Capacity)?;
    values.resize(len, fill);
    Ok(())
}
