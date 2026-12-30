//! What `std::os::unix` has and Windows doesn't.
pub mod fd;
pub mod fs;

pub mod ffi {
    pub trait OsStringExt { fn from_vec(bytes: Vec<u8>) -> Self; }
    impl OsStringExt for std::ffi::OsString {
        fn from_vec(bytes: Vec<u8>) -> Self { String::from_utf8_lossy(&bytes).into_owned().into() }
    }
}

pub mod process {
    use std::io;
    use std::process::{Command, ExitStatus};
    pub trait CommandExt { fn exec(&mut self) -> io::Error; }
    impl CommandExt for Command {
        /// Windows can't replace a running program with another, so this runs it and passes its answer on.
        fn exec(&mut self) -> io::Error {
            match self.status() {
                Ok(status) => std::process::exit(status.code().unwrap_or(1)),
                Err(e) => e,
            }
        }
    }
    pub trait ExitStatusExt { fn signal(&self) -> Option<i32>; fn from_raw(raw: i32) -> Self; }
    impl ExitStatusExt for ExitStatus {
        /// Stopping itself with `abort` is all Windows has like a signal.
        fn signal(&self) -> Option<i32> { (self.code() == Some(0xC000_0409_u32 as i32)).then_some(6) }
        /// The exit code is in the second byte on Unix.
        fn from_raw(raw: i32) -> Self { std::os::windows::process::ExitStatusExt::from_raw((raw >> 8) as u32) }
    }
}
