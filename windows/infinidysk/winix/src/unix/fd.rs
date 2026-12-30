use std::fs::File;
use std::io;
use std::os::windows::ffi::OsStringExt as _;
use std::os::windows::io::AsRawHandle as _;
use std::path::PathBuf;

use windows_sys::Win32::Storage::FileSystem::GetFinalPathNameByHandleW;

/// An open file or folder.
#[derive(Debug)]
pub struct OwnedFd(File);
impl OwnedFd {
    pub fn try_clone(&self) -> io::Result<Self> { self.0.try_clone().map(Self) }
}
impl From<File> for OwnedFd { fn from(f: File) -> Self { Self(f) } }
impl From<OwnedFd> for File { fn from(f: OwnedFd) -> Self { f.0 } }

pub trait AsFd {
    /// The path names below it start from.
    fn base(&self) -> io::Result<PathBuf>;
    fn file(&self) -> Option<&File>;
}
impl AsFd for File {
    fn base(&self) -> io::Result<PathBuf> {
        let mut buffer = vec![0u16; 512];
        loop {
            let size = u32::try_from(buffer.len()).map_err(io::Error::other)?;
            // SAFETY: the handle is open while `self` is borrowed, and `size` is the buffer's.
            let n = unsafe { GetFinalPathNameByHandleW(self.as_raw_handle(), buffer.as_mut_ptr(), size, 0) } as usize;
            if n == 0 { return Err(io::Error::last_os_error()); }
            if n < buffer.len() { return Ok(std::ffi::OsString::from_wide(&buffer[..n]).into()); }
            buffer.resize(n + 1, 0);
        }
    }
    fn file(&self) -> Option<&File> { Some(self) }
}
impl AsFd for OwnedFd {
    fn base(&self) -> io::Result<PathBuf> { self.0.base() }
    fn file(&self) -> Option<&File> { Some(&self.0) }
}
impl<T: AsFd + ?Sized> AsFd for &T {
    fn base(&self) -> io::Result<PathBuf> { (**self).base() }
    fn file(&self) -> Option<&File> { (**self).file() }
}
