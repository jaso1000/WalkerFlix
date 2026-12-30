use std::ffi::OsString;
use std::fs::OpenOptions;
use std::os::windows::fs::{FileTypeExt as _, OpenOptionsExt as _};
use std::path::PathBuf;

use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT};

use crate::errno::Errno;
use crate::sys::stat::Mode;
use crate::unix::fd::{AsFd, OwnedFd};
use crate::{NixPath, Result, at};

/// The folder relative names start from: the current one.
#[derive(Clone, Copy, Debug)]
pub struct Cwd;
pub const AT_FDCWD: Cwd = Cwd;
impl AsFd for Cwd {
    fn base(&self) -> std::io::Result<PathBuf> { Ok(PathBuf::new()) }
    fn file(&self) -> Option<&std::fs::File> { None }
}

bitflags::bitflags! {
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct OFlag: i32 {
        const O_RDONLY = 0;
        const O_WRONLY = 1;
        const O_RDWR = 2;
        const O_CREAT = 0o100;
        const O_EXCL = 0o200;
        const O_TRUNC = 0o1000;
        const O_NONBLOCK = 0o4000;
        const O_DIRECTORY = 0o200_000;
        const O_NOFOLLOW = 0o400_000;
        const O_CLOEXEC = 0o2_000_000;
    }
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct AtFlags: i32 {
        const AT_SYMLINK_NOFOLLOW = 0x100;
        const AT_EACCESS = 0x200;
    }
}

pub fn open<P: ?Sized + NixPath>(path: &P, flags: OFlag, mode: Mode) -> Result<OwnedFd> {
    openat(AT_FDCWD, path, flags, mode)
}

pub fn openat<P: ?Sized + NixPath>(dir: impl AsFd, path: &P, flags: OFlag, _: Mode) -> Result<OwnedFd> {
    let path = at(dir, path)?;
    let folder = flags.contains(OFlag::O_DIRECTORY);
    let mut custom = 0;
    if flags.contains(OFlag::O_NOFOLLOW) { custom |= FILE_FLAG_OPEN_REPARSE_POINT; }
    // A folder only opens with this one. A file is unaffected by it.
    if !flags.contains(OFlag::O_CREAT) { custom |= FILE_FLAG_BACKUP_SEMANTICS; }
    let writes = flags.intersects(OFlag::O_WRONLY | OFlag::O_RDWR);
    let attempt = |write: bool| {
        OpenOptions::new()
            .read(!flags.contains(OFlag::O_WRONLY))
            .write(write)
            .create(flags.contains(OFlag::O_CREAT) && !flags.contains(OFlag::O_EXCL))
            .create_new(flags.contains(OFlag::O_CREAT | OFlag::O_EXCL))
            .truncate(flags.contains(OFlag::O_TRUNC))
            .custom_flags(custom)
            .open(&path)
    };
    // Windows only syncs what is open for writing, and Unix syncs anything.
    let file = match attempt(true) {
        Err(_) if !writes => attempt(false)?,
        result => result?,
    };
    let kind = file.metadata()?.file_type();
    if flags.contains(OFlag::O_NOFOLLOW) && (kind.is_symlink() || kind.is_symlink_dir() || kind.is_symlink_file()) {
        return Err(Errno::ELOOP);
    }
    if folder && !kind.is_dir() { return Err(Errno::ENOTDIR); }
    Ok(file.into())
}

pub fn readlinkat<P: ?Sized + NixPath>(dir: impl AsFd, path: &P) -> Result<OsString> {
    Ok(std::fs::read_link(at(dir, path)?)?.into_os_string())
}

/// Replaces what is at `new`, as on Unix.
pub fn renameat<P: ?Sized + NixPath, Q: ?Sized + NixPath>(a: impl AsFd, old: &P, b: impl AsFd, new: &Q) -> Result<()> {
    Ok(std::fs::rename(at(a, old)?, at(b, new)?)?)
}
