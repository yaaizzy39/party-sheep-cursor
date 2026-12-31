//! The character files that the user has added, each kept as it came. ui/character.js knows what is in them.
use std::{fs, path::{Path, PathBuf}};
use tauri::{AppHandle, Manager};

const MOST: usize = 100;
const LONGEST: usize = 64 * 1024 * 4;

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map(|dir| dir.join("characters")).map_err(|e| e.to_string())
}

/// The id becomes part of a file name, so nothing else may be in it.
/// The beginning keeps away names that Windows has a use for, such as "con".
fn file(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let fine = (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if fine { Ok(dir.join(format!("character-{id}.sheep"))) } else { Err("wrong id".into()) }
}

fn files(dir: &Path) -> Vec<PathBuf> {
    let mut all: Vec<_> = fs::read_dir(dir).into_iter().flatten().flatten().map(|entry| entry.path()).filter(|path| path.extension().is_some_and(|e| e == "sheep")).collect();
    all.sort();
    all
}

fn read(dir: &Path) -> Vec<String> {
    files(dir).into_iter().take(MOST).filter_map(|path| fs::read_to_string(path).ok()).collect()
}

/// Adds a character or replaces the one with its id.
fn put(dir: &Path, id: &str, text: &str) -> Result<(), String> {
    let path = file(dir, id)?;
    if text.len() > LONGEST {
        return Err("too long".into());
    }
    if !path.exists() && files(dir).len() >= MOST {
        return Err(format!("{MOST} 個までです"));
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // Written aside first, so that a failure does not damage the one that is there.
    let aside = path.with_extension("new");
    fs::write(&aside, text).and_then(|_| fs::rename(&aside, &path)).map_err(|e| e.to_string())
}

fn remove(dir: &Path, id: &str) -> Result<(), String> {
    fs::remove_file(file(dir, id)?).map_err(|e| e.to_string())
}

pub fn all(app: &AppHandle) -> Result<Vec<String>, String> {
    folder(app).map(|dir| read(&dir))
}
pub fn add(app: &AppHandle, id: &str, text: &str) -> Result<(), String> {
    put(&folder(app)?, id, text)
}
pub fn delete(app: &AppHandle, id: &str) -> Result<(), String> {
    remove(&folder(app)?, id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_replaces_and_removes() {
        let dir = std::env::temp_dir().join(format!("party-sheep-characters-{}", std::process::id()));
        assert!(read(&dir).is_empty());
        put(&dir, "b", "1").unwrap();
        put(&dir, "a", "2").unwrap();
        put(&dir, "b", "3").unwrap();
        assert_eq!(read(&dir), ["2", "3"]);
        remove(&dir, "a").unwrap();
        assert_eq!(read(&dir), ["3"]);
        assert!(remove(&dir, "a").is_err());
        remove(&dir, "b").unwrap();
        fs::remove_dir(&dir).unwrap();
    }

    #[test]
    fn stays_in_its_folder() {
        for id in ["", "../x", "a/b", "a\\b", "c:x", "A", "a.b"] {
            assert!(file(Path::new("x"), id).is_err(), "{id}");
        }
        assert!(file(Path::new("x"), &"a".repeat(41)).is_err());
    }
}
