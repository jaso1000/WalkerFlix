use std::fs::{File, Metadata};
use std::io;
use std::os::windows::fs::{MetadataExt as _, OpenOptionsExt as _};
use std::os::windows::io::AsRawHandle as _;

use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, GetFileInformationByHandle,
};

use crate::errno::Errno;
use crate::fcntl::AtFlags;
use crate::unix::fd::AsFd;
use crate::{NixPath, Result, at};

bitflags::bitflags! {
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct Mode: u32 {
        const S_IRUSR = 0o400;
        const S_IWUSR = 0o200;
        const S_IRWXU = 0o700;
        const _ = !0;
    }
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct SFlag: u32 {
        const S_IFMT = 0o170_000;
        const S_IFREG = 0o100_000;
        const S_IFDIR = 0o040_000;
        const S_IFLNK = 0o120_000;
    }
}

/// The one ordinary user everything belongs to; not 0, which would mean root.
pub const OWNER: u32 = 1000;

#[derive(Clone, Copy, Debug)]
pub struct FileStat {
    pub st_dev: u64,
    pub st_ino: u64,
    pub st_nlink: u64,
    pub st_mode: u32,
    pub st_uid: u32,
    pub st_gid: u32,
    pub st_size: i64,
    pub st_mtime: i64,
    pub st_mtime_nsec: i64,
    pub st_ctime: i64,
    pub st_ctime_nsec: i64,
}

pub(crate) fn mode(m: &Metadata) -> u32 {
    let kind = m.file_type();
    if kind.is_symlink() { 0o120_777 } else if kind.is_dir() { 0o040_700 } else { 0o100_600 }
}

/// Windows counts in 100 ns from 1601.
pub(crate) fn unix_time(t: u64) -> (i64, i64) {
    let t = i64::try_from(t).unwrap_or(i64::MAX) - 116_444_736_000_000_000;
    (t.div_euclid(10_000_000), t.rem_euclid(10_000_000) * 100)
}

fn stat(file: &File) -> Result<FileStat> {
    let m = file.metadata()?;
    // SAFETY: plain data, filled in by the call below.
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    // SAFETY: the handle is open for as long as `file` is borrowed.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &raw mut info) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    let (st_mtime, st_mtime_nsec) = unix_time(m.last_write_time());
    Ok(FileStat {
        st_dev: info.dwVolumeSerialNumber.into(),
        st_ino: u64::from(info.nFileIndexHigh) << 32 | u64::from(info.nFileIndexLow),
        st_nlink: info.nNumberOfLinks.into(),
        st_mode: mode(&m),
        st_uid: OWNER,
        st_gid: OWNER,
        st_size: i64::try_from(m.file_size()).unwrap_or(i64::MAX),
        st_mtime,
        st_mtime_nsec,
        st_ctime: st_mtime,
        st_ctime_nsec: st_mtime_nsec,
    })
}

pub fn fstat(fd: impl AsFd) -> Result<FileStat> {
    stat(fd.file().ok_or(Errno::EINVAL)?)
}

pub fn fstatat<P: ?Sized + NixPath>(dir: impl AsFd, path: &P, flags: AtFlags) -> Result<FileStat> {
    let mut custom = FILE_FLAG_BACKUP_SEMANTICS;
    if flags.contains(AtFlags::AT_SYMLINK_NOFOLLOW) { custom |= FILE_FLAG_OPEN_REPARSE_POINT; }
    // No access at all is enough to ask, so a file in use elsewhere still answers.
    stat(&std::fs::OpenOptions::new().access_mode(0).custom_flags(custom).open(at(dir, path)?)?)
}

pub fn mkdirat<P: ?Sized + NixPath>(dir: impl AsFd, path: &P, _: Mode) -> Result<()> {
    Ok(std::fs::create_dir(at(dir, path)?)?)
}

/// Windows has none; only tests ask.
pub fn umask(mode: Mode) -> Mode { mode }
