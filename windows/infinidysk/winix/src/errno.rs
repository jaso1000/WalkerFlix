use std::io;

#[allow(clippy::upper_case_acronyms)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Errno {
    ENOENT, EEXIST, EACCES, ENOTDIR, ELOOP, ENOTEMPTY, ENOSYS, EINVAL, EOPNOTSUPP,
    /// Any other Windows error code.
    Other(i32),
}
impl From<io::Error> for Errno {
    fn from(e: io::Error) -> Self {
        match (e.kind(), e.raw_os_error()) {
            (io::ErrorKind::NotFound, _) => Self::ENOENT,
            (io::ErrorKind::AlreadyExists, _) => Self::EEXIST,
            (io::ErrorKind::NotADirectory, _) => Self::ENOTDIR,
            (io::ErrorKind::DirectoryNotEmpty, _) => Self::ENOTEMPTY,
            (_, Some(5)) => Self::EACCES,
            (_, Some(1921)) => Self::ELOOP,
            (_, Some(code)) => Self::Other(code),
            (_, None) => Self::EINVAL,
        }
    }
}
impl From<Errno> for io::Error {
    fn from(e: Errno) -> Self {
        Self::from_raw_os_error(match e {
            Errno::ENOENT => 2,
            Errno::EEXIST => 183,
            Errno::EACCES => 5,
            Errno::ENOTDIR => 267,
            Errno::ELOOP => 1921,
            Errno::ENOTEMPTY => 145,
            Errno::ENOSYS | Errno::EOPNOTSUPP => 50,
            Errno::EINVAL => 87,
            Errno::Other(code) => code,
        })
    }
}
impl std::fmt::Display for Errno {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        io::Error::from(*self).fmt(f)
    }
}
impl std::error::Error for Errno {}
