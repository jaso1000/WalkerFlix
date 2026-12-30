use crate::errno::Errno;
use crate::fcntl::AtFlags;
use crate::sys::stat::OWNER;
use crate::unix::fd::AsFd;
use crate::{NixPath, Result, at};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Uid(u32);
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Gid(u32);
impl Uid {
    pub const fn from_raw(id: u32) -> Self { Self(id) }
    pub const fn as_raw(self) -> u32 { self.0 }
    pub const fn is_root(self) -> bool { self.0 == 0 }
}
impl Gid {
    pub const fn from_raw(id: u32) -> Self { Self(id) }
    pub const fn as_raw(self) -> u32 { self.0 }
}
pub fn geteuid() -> Uid { Uid(OWNER) }
pub fn getuid() -> Uid { Uid(OWNER) }
pub fn getegid() -> Gid { Gid(OWNER) }
pub fn getgid() -> Gid { Gid(OWNER) }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UnlinkatFlags { RemoveDir, NoRemoveDir }

bitflags::bitflags! {
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct AccessFlags: i32 {
        const F_OK = 0;
        const X_OK = 1;
        const W_OK = 2;
        const R_OK = 4;
    }
}

/// Only whether it's there: who may write is up to Windows when it happens.
pub fn faccessat<P: ?Sized + NixPath>(dir: impl AsFd, path: &P, _: AccessFlags, _: AtFlags) -> Result<()> {
    std::fs::metadata(at(dir, path)?)?;
    Ok(())
}

pub fn unlinkat<P: ?Sized + NixPath>(dir: impl AsFd, path: &P, flags: UnlinkatFlags) -> Result<()> {
    let path = at(dir, path)?;
    if flags == UnlinkatFlags::RemoveDir { return Ok(std::fs::remove_dir(path)?); }
    match std::fs::remove_file(&path) {
        // A link to a folder is itself a folder here.
        Err(e) => match std::fs::symlink_metadata(&path) {
            Ok(m) if m.file_type().is_symlink() => Ok(std::fs::remove_dir(&path)?),
            _ => Err(e.into()),
        },
        Ok(()) => Ok(()),
    }
}

/// Fails when `new` is there, as on Unix.
pub fn linkat<P: ?Sized + NixPath, Q: ?Sized + NixPath>(a: impl AsFd, old: &P, b: impl AsFd, new: &Q, _: AtFlags) -> Result<()> {
    Ok(std::fs::hard_link(at(a, old)?, at(b, new)?)?)
}

pub fn symlinkat<P: ?Sized + NixPath, Q: ?Sized + NixPath>(target: &P, dir: impl AsFd, path: &Q) -> Result<()> {
    Ok(crate::unix::fs::symlink(target.to_native(), at(dir, path)?)?)
}

pub fn fsync(fd: impl AsFd) -> Result<()> {
    Ok(fd.file().ok_or(Errno::EINVAL)?.sync_all()?)
}

pub fn fchown(_: impl AsFd, _: Option<Uid>, _: Option<Gid>) -> Result<()> { Ok(()) }
pub fn fchownat<P: ?Sized + NixPath>(_: impl AsFd, _: &P, _: Option<Uid>, _: Option<Gid>, _: AtFlags) -> Result<()> { Ok(()) }

/// Windows has none in a folder; only tests ask.
pub fn mkfifo<P: ?Sized + NixPath>(_: &P, _: crate::sys::stat::Mode) -> Result<()> { Err(Errno::ENOSYS) }
