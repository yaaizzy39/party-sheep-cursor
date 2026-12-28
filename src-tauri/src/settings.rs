//! What the user has chosen, kept as a small JSON file.
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager};

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub coat: String,
    /// Pixels in one of the sheep's units; it is about 95 units tall.
    pub size: f64,
    pub volume: f64,
    /// The pale rim round the sheep.
    pub border: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { coat: "classic".into(), size: 0.9, volume: 0.4, border: true }
    }
}

impl Settings {
    fn checked(mut self) -> Self {
        let within = |x: f64, low: f64, high: f64, normal: f64| if x.is_finite() { x.clamp(low, high) } else { normal };
        self.size = within(self.size, 0.5, 1.5, 0.9);
        self.volume = within(self.volume, 0.0, 1.0, 0.4);
        self
    }
}

pub struct Store(Mutex<Settings>);

fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("settings.json"))
}

impl Store {
    /// A missing or damaged file means the usual settings.
    pub fn load(app: &AppHandle) -> Self {
        let kept = file(app)
            .and_then(|path| fs::read_to_string(path).ok())
            .and_then(|text| serde_json::from_str::<Settings>(&text).ok())
            .unwrap_or_default();
        Self(Mutex::new(kept.checked()))
    }

    pub fn get(&self) -> Settings {
        self.0.lock().unwrap().clone()
    }

    pub fn set(&self, app: &AppHandle, next: Settings) -> Result<Settings, String> {
        let next = next.checked();
        *self.0.lock().unwrap() = next.clone();
        let path = file(app).ok_or("no settings folder")?;
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let text = serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?;
        fs::write(path, text).map_err(|e| e.to_string())?;
        Ok(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fills_in_and_limits() {
        let s = serde_json::from_str::<Settings>(r#"{"size": 99, "volume": -1}"#).unwrap().checked();
        assert_eq!((s.size, s.volume, s.coat.as_str(), s.border), (1.5, 0.0, "classic", true));
    }
}
