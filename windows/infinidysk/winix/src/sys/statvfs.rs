use std::io;
use std::os::windows::ffi::OsStrExt as _;

use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

use crate::{NixPath, Result};

pub struct Statvfs { free: u64, total: u64 }
impl Statvfs {
    pub fn blocks_available(&self) -> u64 { self.free }
    pub fn blocks(&self) -> u64 { self.total }
    pub fn fragment_size(&self) -> u64 { 1 }
}

pub fn statvfs<P: ?Sized + NixPath>(path: &P) -> Result<Statvfs> {
    let path: Vec<u16> = path.to_native().as_os_str().encode_wide().chain([0]).collect();
    let (mut free, mut total) = (0, 0);
    // SAFETY: `path` ends in a zero and all three outlive the call.
    if unsafe { GetDiskFreeSpaceExW(path.as_ptr(), &raw mut free, &raw mut total, std::ptr::null_mut()) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    Ok(Statvfs { free, total })
}
