use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::{atomic::{AtomicU64, Ordering}, Mutex};
use std::time::UNIX_EPOCH;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    pub content: String,
    pub hash: String,
    pub mtime_ms: u64,
    pub eol: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub exists: bool,
    pub is_directory: bool,
    pub size: u64,
    pub mtime_ms: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub relative_path: String,
    pub is_directory: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLayoutInfo {
    pub mode: String,
    pub root: String,
    pub content_root: String,
    pub config_root: String,
    pub public_root: String,
}

pub fn canonical_root(root: &str) -> Result<PathBuf, String> {
    let path = fs::canonicalize(root).map_err(|error| format!("Invalid workspace root: {error}"))?;
    if !path.is_dir() {
        return Err("Workspace root is not a directory".into());
    }
    Ok(path)
}

pub(crate) fn ensure_relative(relative: &str) -> Result<PathBuf, String> {
    let path = Path::new(relative);
    if path.is_absolute() {
        return Err("Absolute paths are not allowed".into());
    }
    if path
        .components()
        .any(|component| matches!(component, Component::ParentDir | Component::Prefix(_)))
    {
        return Err("Path traversal is not allowed".into());
    }
    Ok(path.to_path_buf())
}

pub fn resolve_existing(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let relative = ensure_relative(relative)?;
    let target = root.join(relative);
    let canonical = fs::canonicalize(&target).map_err(|error| format!("Path not found: {error}"))?;
    if !canonical.starts_with(root) {
        return Err("Path escapes workspace root".into());
    }
    Ok(canonical)
}

pub fn resolve_for_write(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let relative = ensure_relative(relative)?;
    let target = root.join(&relative);
    let parent = target
        .parent()
        .ok_or_else(|| "Path has no parent directory".to_string())?;
    let canonical_parent = fs::canonicalize(parent)
        .map_err(|error| format!("Parent directory not found: {error}"))?;
    if !canonical_parent.starts_with(root) {
        return Err("Path escapes workspace root".into());
    }
    Ok(canonical_parent.join(
        target
            .file_name()
            .ok_or_else(|| "Path has no file name".to_string())?,
    ))
}

pub fn hash_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

fn mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

pub fn read_text_file(root: &str, relative: &str) -> Result<FileContent, String> {
    let root = canonical_root(root)?;
    let target = resolve_existing(&root, relative)?;
    let bytes = fs::read(&target).map_err(|error| format!("Cannot read file: {error}"))?;
    let content = String::from_utf8(bytes.clone()).map_err(|error| format!("File is not UTF-8: {error}"))?;
    let meta = fs::metadata(&target).map_err(|error| format!("Cannot stat file: {error}"))?;
    let eol = if content.contains("\r\n") { "crlf" } else { "lf" };
    Ok(FileContent {
        content,
        hash: hash_bytes(&bytes),
        mtime_ms: mtime_ms(&meta),
        eol: eol.into(),
    })
}

pub fn write_text_file(
    root: &str,
    relative: &str,
    content: &str,
    expected_hash: Option<&str>,
) -> Result<(String, u64), String> {
    let root = canonical_root(root)?;
    let target = resolve_for_write(&root, relative)?;
    let mtime = replace_file(&target, content.as_bytes(), expected_hash)?;
    Ok((hash_bytes(content.as_bytes()), mtime))
}

static WRITE_SEQUENCE: AtomicU64 = AtomicU64::new(0);
static REPLACE_LOCK: Mutex<()> = Mutex::new(());

fn replace_file(target: &Path, bytes: &[u8], expected_hash: Option<&str>) -> Result<u64, String> {
    write_and_replace(target, bytes, expected_hash, |from, to| fs::rename(from, to))
}

fn write_and_replace(
    target: &Path,
    bytes: &[u8],
    expected_hash: Option<&str>,
    rename: impl FnOnce(&Path, &Path) -> std::io::Result<()>,
) -> Result<u64, String> {
    let (temp, mut file) = loop {
        let sequence = WRITE_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let temp = target.with_file_name(format!(".shirone-{}-{sequence}.tmp", std::process::id()));
        match fs::OpenOptions::new().write(true).create_new(true).open(&temp) {
            Ok(file) => break (temp, file),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("Cannot create temp file: {error}")),
        }
    };

    let result = (|| {
        file.write_all(bytes).map_err(|error| format!("Cannot write temp file: {error}"))?;
        file.sync_all().map_err(|error| format!("Cannot flush temp file: {error}"))?;
        let metadata = file.metadata().map_err(|error| format!("Cannot stat temp file: {error}"))?;
        drop(file);

        let _lock = REPLACE_LOCK.lock().map_err(|_| "Cannot lock file replacement".to_string())?;
        if let Some(expected) = expected_hash {
            let current = match fs::read(target) {
                Ok(bytes) => bytes,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Err("CONFLICT".into()),
                Err(error) => return Err(format!("Cannot read current file: {error}")),
            };
            if hash_bytes(&current) != expected {
                return Err("CONFLICT".into());
            }
        }
        // The temporary file is on the same volume. Keep the original in place until rename succeeds.
        rename(&temp, target).map_err(|error| format!("Cannot finalize write: {error}"))?;
        Ok(mtime_ms(&metadata))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

const MAX_ASSET_BYTES: usize = 10 * 1024 * 1024;
const ASSET_EXTENSIONS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "svg"];

fn asset_extension(relative: &str) -> Result<String, String> {
    let extension = Path::new(relative)
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase());
    match extension {
        Some(extension) if ASSET_EXTENSIONS.contains(&extension.as_str()) => Ok(extension),
        _ => Err(format!(
            "不支持的图片格式（仅支持 {}）",
            ASSET_EXTENSIONS.join(" / ")
        )),
    }
}

/// Decode standard base64 (padding allowed, whitespace ignored).
pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(input.len() / 4 * 3);
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;
    let mut padding = 0usize;
    for byte in input.bytes() {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => {
                padding += 1;
                continue;
            }
            b'\n' | b'\r' | b'\t' | b' ' => continue,
            _ => return Err(format!("base64 含非法字符：{}", byte as char)),
        };
        if padding > 0 {
            return Err("base64 填充位置错误".into());
        }
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buffer >> bits) as u8);
            buffer &= (1 << bits) - 1;
        }
    }
    if padding > 2 {
        return Err("base64 填充过长".into());
    }
    Ok(out)
}

/// Write a pasted image into the project and return its hash and size.
pub fn write_asset(root: &str, relative: &str, base64: &str) -> Result<(String, u64), String> {
    let root = canonical_root(root)?;
    asset_extension(relative)?;
    let bytes = decode_base64(base64)?;
    if bytes.is_empty() {
        return Err("图片内容为空".into());
    }
    if bytes.len() > MAX_ASSET_BYTES {
        return Err("图片超过 10MB".into());
    }

    let relative_path = ensure_relative(relative)?;
    // The img/ folder of a new post does not exist yet; canonicalising the
    // parent needs it, so create the directory before resolving the target.
    let target = root.join(&relative_path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("Cannot create directory: {error}"))?;
    }
    let target = resolve_for_write(&root, relative)?;
    replace_file(&target, &bytes, None)?;
    Ok((hash_bytes(&bytes), bytes.len() as u64))
}

pub fn list_dir(root: &str, relative: &str) -> Result<Vec<DirEntry>, String> {
    let root = canonical_root(root)?;
    let target = resolve_existing(&root, relative)?;
    if !target.is_dir() {
        return Err("Path is not a directory".into());
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(&target).map_err(|error| format!("Cannot list directory: {error}"))? {
        let entry = entry.map_err(|error| format!("Cannot read directory entry: {error}"))?;
        let path = entry.path();
        let relative_path = path
            .strip_prefix(&root)
            .map_err(|_| "Entry escapes workspace root".to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        entries.push(DirEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            relative_path,
            is_directory: path.is_dir(),
        });
    }
    entries.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    Ok(entries)
}

pub fn stat_path(root: &str, relative: &str) -> Result<FileStat, String> {
    let root = canonical_root(root)?;
    let target = root.join(ensure_relative(relative)?);
    if !target.exists() {
        return Ok(FileStat {
            exists: false,
            is_directory: false,
            size: 0,
            mtime_ms: 0,
        });
    }
    let canonical = fs::canonicalize(&target).map_err(|error| format!("Cannot resolve path: {error}"))?;
    if !canonical.starts_with(&root) {
        return Err("Path escapes workspace root".into());
    }
    let meta = fs::metadata(&target).map_err(|error| format!("Cannot stat path: {error}"))?;
    Ok(FileStat {
        exists: true,
        is_directory: meta.is_dir(),
        size: meta.len(),
        mtime_ms: mtime_ms(&meta),
    })
}

/// Remove a file or a directory (recursively) inside the workspace.
///
/// Missing paths are treated as already deleted so cleanup is idempotent.
pub fn delete_path(root: &str, relative: &str) -> Result<(), String> {
    let root = canonical_root(root)?;
    let relative = ensure_relative(relative)?;
    let target = root.join(&relative);
    if !target.exists() {
        return Ok(());
    }
    let canonical =
        fs::canonicalize(&target).map_err(|error| format!("Cannot resolve path: {error}"))?;
    if canonical == root {
        return Err("Refusing to delete the workspace root".into());
    }
    if !canonical.starts_with(&root) {
        return Err("Path escapes workspace root".into());
    }
    if canonical.is_dir() {
        fs::remove_dir_all(&canonical).map_err(|error| format!("Cannot delete directory: {error}"))
    } else {
        fs::remove_file(&canonical).map_err(|error| format!("Cannot delete file: {error}"))
    }
}

pub fn create_dir(root: &str, relative: &str) -> Result<(), String> {
    let root = canonical_root(root)?;
    let relative = ensure_relative(relative)?;
    let target = root.join(&relative);
    // The directory does not exist yet, so resolve_for_write (which canonicalises
    // the parent) cannot be used here: create it first, then verify it stayed
    // inside the workspace.
    fs::create_dir_all(&target).map_err(|error| format!("Cannot create directory: {error}"))?;
    let canonical =
        fs::canonicalize(&target).map_err(|error| format!("Cannot resolve directory: {error}"))?;
    if !canonical.starts_with(&root) {
        return Err("Path escapes workspace root".into());
    }
    Ok(())
}

/// Render an absolute path the way the frontend stores it: forward slashes and
/// no Windows verbatim prefix.
///
/// `canonicalize` answers with `\\?\C:\...`; the frontend then joins that
/// string with `/` and hands it back to the commands, and the verbatim prefix
/// also turns asset URLs into unusable `//?/C:/...` values.
fn portable_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    let stripped = if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!("//{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text.into_owned()
    };
    stripped.replace('\\', "/")
}

pub fn detect_layout(root: &str) -> Result<ProjectLayoutInfo, String> {
    let root_path = canonical_root(root)?;
    let root_str = portable_path(&root_path);
    if root_path.join("shirones/content").is_dir() {
        return Ok(ProjectLayoutInfo {
            mode: "npm".into(),
            root: root_str.clone(),
            content_root: format!("{root_str}/shirones/content"),
            config_root: format!("{root_str}/shirones/config"),
            public_root: format!("{root_str}/public"),
        });
    }
    if root_path.join("src/content").is_dir() {
        return Ok(ProjectLayoutInfo {
            mode: "source".into(),
            root: root_str.clone(),
            content_root: format!("{root_str}/src/content"),
            config_root: format!("{root_str}/src/config"),
            public_root: format!("{root_str}/public"),
        });
    }
    Err("Not a Shirone project: expected shirones/content or src/content".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn decodes_base64_with_padding() {
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(decode_base64("YQ==").unwrap(), b"a");
        assert_eq!(decode_base64("YWI=").unwrap(), b"ab");
        assert_eq!(decode_base64("").unwrap(), Vec::<u8>::new());
        assert_eq!(decode_base64("aGVs\nbG8=").unwrap(), b"hello");
        assert!(decode_base64("a$b=").is_err());
        assert!(decode_base64("=abc").is_err());
    }

    #[test]
    fn rejects_unsupported_asset_types() {
        assert!(asset_extension("img/a.png").is_ok());
        assert!(asset_extension("img/a.JPEG").is_ok());
        assert!(asset_extension("img/a.exe").is_err());
        assert!(asset_extension("img/a").is_err());
    }

    #[test]
    fn deletes_files_and_directories_but_never_escapes() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("delete-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let root_string = root.to_string_lossy().into_owned();

        fs::create_dir_all(root.join("posts/a")).unwrap();
        fs::write(root.join("posts/a/index.md"), "x").unwrap();
        delete_path(&root_string, "posts/a").unwrap();
        assert!(!root.join("posts/a").exists());

        fs::write(root.join("flat.md"), "x").unwrap();
        delete_path(&root_string, "flat.md").unwrap();
        assert!(!root.join("flat.md").exists());

        // Idempotent for missing paths, but never for the root or escapes.
        delete_path(&root_string, "missing.md").unwrap();
        assert!(delete_path(&root_string, "../escape").is_err());
        assert!(delete_path(&root_string, ".").is_err());
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn creates_missing_directories_and_rejects_escapes() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("dir-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let root_string = root.to_string_lossy().into_owned();

        create_dir(&root_string, "content/posts/cf-2272").unwrap();
        assert!(root.join("content/posts/cf-2272").is_dir());

        assert!(create_dir(&root_string, "../escape").is_err());
        assert!(create_dir(&root_string, "C:/windows").is_err());
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn writes_an_asset_and_rejects_escape_paths() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("asset-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let root_string = root.to_string_lossy().into_owned();

        let (hash, size) = write_asset(&root_string, "posts/a/img/p.png", "aGVsbG8=").unwrap();
        assert_eq!(size, 5);
        assert_eq!(hash, hash_bytes(b"hello"));
        assert_eq!(fs::read(root.join("posts/a/img/p.png")).unwrap(), b"hello");

        assert!(write_asset(&root_string, "../escape.png", "aGVsbG8=").is_err());
        assert!(write_asset(&root_string, "img/a.exe", "aGVsbG8=").is_err());
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn rejects_parent_traversal() {
        assert!(ensure_relative("../x").is_err());
        assert!(ensure_relative("a/../../x").is_err());
        assert!(ensure_relative("a/b").is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn portable_path_drops_the_verbatim_prefix() {
        let plain = portable_path(Path::new(r"\\?\C:\Users\me\Blog"));
        assert_eq!(plain, "C:/Users/me/Blog");

        let share = portable_path(Path::new(r"\\?\UNC\server\share\blog"));
        assert_eq!(share, "//server/share/blog");

        let already = portable_path(Path::new(r"C:\Users\me\Blog"));
        assert_eq!(already, "C:/Users/me/Blog");
    }

    #[test]
    fn writes_and_hashes_text() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("fsutil-test-{}", std::process::id()));
        fs::create_dir_all(root.join("posts")).unwrap();
        let root_string = root.to_string_lossy().into_owned();
        let (hash, _) = write_text_file(&root_string, "posts/a.md", "hello", None).unwrap();
        let content = read_text_file(&root_string, "posts/a.md").unwrap();
        assert_eq!(content.content, "hello");
        assert_eq!(content.hash, hash);
        assert!(write_text_file(&root_string, "posts/a.md", "changed", Some("wrong")).is_err());
        let (updated_hash, _) =
            write_text_file(&root_string, "posts/a.md", "new", Some(&hash)).unwrap();
        assert_eq!(fs::read(root.join("posts/a.md")).unwrap(), b"new");
        fs::remove_file(root.join("posts/a.md")).unwrap();
        assert_eq!(
            write_text_file(&root_string, "posts/a.md", "changed", Some(&updated_hash)).unwrap_err(),
            "CONFLICT"
        );
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn failed_replacement_preserves_the_original_and_cleans_the_temp() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("replace-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let target = root.join("post.md");
        fs::write(&target, b"original").unwrap();
        let result = write_and_replace(&target, b"new", Some(&hash_bytes(b"original")), |temp, destination| {
            assert_eq!(fs::read(temp).unwrap(), b"new");
            assert_eq!(fs::read(destination).unwrap(), b"original");
            Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied))
        });
        assert!(result.unwrap_err().starts_with("Cannot finalize write"));
        assert_eq!(fs::read(&target).unwrap(), b"original");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
        fs::remove_dir_all(&root).ok();
    }
}
