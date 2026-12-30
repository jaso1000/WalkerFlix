use std::fs::{DirBuilder, Metadata, OpenOptions, Permissions};
use std::io;
use std::os::windows::fs::MetadataExt as Windows;
use std::path::Path;

use crate::sys::stat::{self, OWNER};

pub trait MetadataExt {
    fn dev(&self) -> u64;
    fn ino(&self) -> u64;
    fn nlink(&self) -> u64;
    fn mode(&self) -> u32;
    fn uid(&self) -> u32;
    fn gid(&self) -> u32;
    fn size(&self) -> u64;
    fn blocks(&self) -> u64;
    fn mtime(&self) -> i64;
    fn mtime_nsec(&self) -> i64;
    fn ctime(&self) -> i64;
    fn ctime_nsec(&self) -> i64;
}
impl MetadataExt for Metadata {
    fn dev(&self) -> u64 { 0 }
    /// When it was made: Rust doesn't give the real file number yet. Two made at the same
    /// moment share it, so tell files apart with [`id`].
    fn ino(&self) -> u64 { self.creation_time() }
    fn nlink(&self) -> u64 { 1 }
    fn mode(&self) -> u32 { stat::mode(self) }
    fn uid(&self) -> u32 { OWNER }
    fn gid(&self) -> u32 { OWNER }
    fn size(&self) -> u64 { self.len() }
    fn blocks(&self) -> u64 { self.len().div_ceil(4096) * 8 }
    fn mtime(&self) -> i64 { stat::unix_time(self.last_write_time()).0 }
    fn mtime_nsec(&self) -> i64 { stat::unix_time(self.last_write_time()).1 }
    fn ctime(&self) -> i64 { self.mtime() }
    fn ctime_nsec(&self) -> i64 { self.mtime_nsec() }
}

pub trait PermissionsExt {
    fn mode(&self) -> u32;
    fn from_mode(mode: u32) -> Self;
}
impl PermissionsExt for Permissions {
    fn mode(&self) -> u32 { if self.readonly() { 0o400 } else { 0o600 } }
    /// Windows only has "read only" to set, and Rust only hands these out with a file.
    fn from_mode(mode: u32) -> Self {
        // This program's own: a folder's carries more than "read only", which a file refuses.
        let me = std::env::current_exe().and_then(std::fs::metadata).expect("this program");
        let mut p = me.permissions();
        p.set_readonly(mode & 0o200 == 0);
        p
    }
}

pub trait OpenOptionsExt {
    fn mode(&mut self, mode: u32) -> &mut Self;
    fn custom_flags(&mut self, flags: i32) -> &mut Self;
}
impl OpenOptionsExt for OpenOptions {
    fn mode(&mut self, _: u32) -> &mut Self { self }
    fn custom_flags(&mut self, flags: i32) -> &mut Self {
        let nofollow = flags & crate::fcntl::OFlag::O_NOFOLLOW.bits() != 0;
        let custom = if nofollow { windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT } else { 0 };
        std::os::windows::fs::OpenOptionsExt::custom_flags(self, custom)
    }
}

pub trait DirBuilderExt { fn mode(&mut self, mode: u32) -> &mut Self; }
impl DirBuilderExt for DirBuilder { fn mode(&mut self, _: u32) -> &mut Self { self } }

/// Needs Windows' Developer Mode or an administrator.
pub fn symlink(target: impl AsRef<Path>, link: impl AsRef<Path>) -> io::Result<()> {
    let (target, link) = (target.as_ref(), link.as_ref());
    let real = link.parent().map_or_else(|| target.to_path_buf(), |p| p.join(target));
    if real.is_dir() { std::os::windows::fs::symlink_dir(target, link) } else { std::os::windows::fs::symlink_file(target, link) }
}
pub fn chown(_: impl AsRef<Path>, _: Option<u32>, _: Option<u32>) -> io::Result<()> { Ok(()) }
pub fn lchown(_: impl AsRef<Path>, _: Option<u32>, _: Option<u32>) -> io::Result<()> { Ok(()) }

/// What tells one file or folder from another: its drive and its number there.
pub fn id(path: impl AsRef<Path>) -> io::Result<(u64, u64)> {
    let s = stat::fstatat(crate::fcntl::AT_FDCWD, path.as_ref(), crate::fcntl::AtFlags::AT_SYMLINK_NOFOLLOW)?;
    Ok((s.st_dev, s.st_ino))
}

/// Writes a file or folder's changes to the disk. `File::open` can't on Windows: it won't
/// open a folder, and only what's open for writing can be synced.
pub fn sync(path: impl AsRef<Path>) -> io::Result<()> {
    let fd = crate::fcntl::open(path.as_ref(), crate::fcntl::OFlag::O_RDONLY, stat::Mode::empty())?;
    Ok(crate::unistd::fsync(&fd)?)
}
