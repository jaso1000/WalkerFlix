use std::ffi::{CStr, CString};

use crate::fcntl::OFlag;
use crate::sys::stat::Mode;
use crate::unix::fd::AsFd;
use crate::{NixPath, Result, at};

pub struct Dir(std::path::PathBuf);
pub struct Entry(CString);
impl Entry {
    pub fn file_name(&self) -> &CStr { &self.0 }
}
impl Dir {
    pub fn openat<P: ?Sized + NixPath>(dir: impl AsFd, path: &P, _: OFlag, _: Mode) -> Result<Self> {
        Ok(Self(at(dir, path)?))
    }
    pub fn iter(&mut self) -> impl Iterator<Item = Result<Entry>> + use<> {
        let (list, failed) = match std::fs::read_dir(&self.0) {
            Ok(list) => (Some(list), None),
            Err(e) => (None, Some(Err(e.into()))),
        };
        failed.into_iter().chain(list.into_iter().flatten().map(|e| {
            let name = e?.file_name().to_string_lossy().into_owned();
            Ok(Entry(CString::new(name).map_err(|_| crate::errno::Errno::EINVAL)?))
        }))
    }
}
