//! The few `nix` and `std::os::unix` calls infinidysk makes, for Windows.
//!
//! Folders are held open like on Unix, and a name below one is reached through the path
//! Windows gives for the open handle. Unix owners and modes have no equivalent: every file
//! is reported as private to one ordinary user, and who may read the config folder is up to
//! its Windows permissions.

pub mod dir;
pub mod errno;
pub mod fcntl;
pub mod sys;
pub mod unistd;
pub mod unix;

pub mod libc {
    pub const ENOSPC: i32 = 112;
    pub const ELOOP: i32 = 1921;
}

pub type Result<T> = std::result::Result<T, errno::Errno>;

use std::ffi::{CStr, OsStr, OsString};
use std::path::{Path, PathBuf};

pub trait NixPath {
    fn to_native(&self) -> PathBuf;
}
fn native(s: &str) -> PathBuf {
    s.replace('/', "\\").into()
}
impl NixPath for str {
    fn to_native(&self) -> PathBuf { native(self) }
}
impl NixPath for OsStr {
    fn to_native(&self) -> PathBuf {
        self.to_str().map_or_else(|| self.into(), native)
    }
}
impl NixPath for OsString {
    fn to_native(&self) -> PathBuf { self.as_os_str().to_native() }
}
impl NixPath for Path {
    fn to_native(&self) -> PathBuf { self.as_os_str().to_native() }
}
impl NixPath for PathBuf {
    fn to_native(&self) -> PathBuf { self.as_os_str().to_native() }
}
impl NixPath for CStr {
    fn to_native(&self) -> PathBuf { native(&self.to_string_lossy()) }
}

/// `name` below the open folder `dir`.
fn at<P: ?Sized + NixPath>(dir: impl unix::fd::AsFd, name: &P) -> Result<PathBuf> {
    let name = name.to_native();
    let base = dir.base()?;
    Ok(if name == Path::new(".") { base } else { base.join(name) })
}
