//! What the user has chosen, kept as a small JSON file.
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager};

/// A colouring that the user has saved: a coat and the colours that replace its own.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Look {
    pub coat: String,
    pub fur: String,
    pub skin: String,
}

const MOST_SAVED: usize = 24;

/// Empties anything but "#rrggbb".
fn check_colour(colour: &mut String) {
    if !colour.strip_prefix('#').is_some_and(|c| c.len() == 6 && c.bytes().all(|b| b.is_ascii_hexdigit())) {
        colour.clear();
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub coat: String,
    /// The user's own colours for the wool and the body, "#rrggbb". Empty means the coat's.
    pub fur: String,
    pub skin: String,
    pub saved: Vec<Look>,
    /// What it is wearing, by the names in ui/outfits.js. Empty is nothing but its wool.
    pub outfit: String,
    /// The colouring to go back to when the outfit is taken off.
    pub plain: Look,
    /// Who walks behind it: each a coat of ui/coats.js, or an outfit, which begins with "+".
    pub party: Vec<String>,
    /// Whether those stray a little instead of walking right in line.
    pub loose: bool,
    /// Pixels in one of the sheep's units; it is about 95 units tall.
    pub size: f64,
    pub volume: f64,
    /// The pale rim round the sheep.
    pub border: bool,
    /// What the sheep shall not do, by the names in ui/actions.js.
    pub off: Vec<String>,
    /// Shows or hides the sheep from any program, such as "Ctrl+Alt+KeyP". Empty is none.
    pub hotkey: String,
}

impl Settings {
    pub fn allows(&self, action: &str) -> bool {
        !self.off.iter().any(|name| name == action)
    }
    /// Whether the sheep does anything about typing.
    pub fn wants_keys(&self) -> bool {
        self.allows("type") || self.allows("dodge")
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self { coat: "classic".into(), fur: String::new(), skin: String::new(), saved: Vec::new(), outfit: String::new(), plain: Look::default(), party: Vec::new(), loose: true, size: 0.9, volume: 0.4, border: true, off: Vec::new(), hotkey: "Ctrl+Alt+KeyP".into() }
    }
}

impl Settings {
    fn checked(mut self) -> Self {
        let within = |x: f64, low: f64, high: f64, normal: f64| if x.is_finite() { x.clamp(low, high) } else { normal };
        self.size = within(self.size, 0.5, 1.5, 0.9);
        self.volume = within(self.volume, 0.0, 1.0, 0.4);
        check_colour(&mut self.fur);
        check_colour(&mut self.skin);
        for look in self.saved.iter_mut().chain([&mut self.plain]) {
            check_colour(&mut look.fur);
            check_colour(&mut look.skin);
        }
        // The app once came with outfits of its own; those of the user begin with "+".
        if !self.outfit.is_empty() && !self.outfit.starts_with('+') {
            self.outfit.clear();
            Look { coat: self.coat, fur: self.fur, skin: self.skin } = self.plain.clone();
        }
        self.saved.retain(|look| !look.fur.is_empty() || !look.skin.is_empty());
        self.saved.truncate(MOST_SAVED);
        self.party.retain(|name| !name.is_empty());
        self.party.truncate(crate::party::MOST);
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
        assert!(s.allows("type"));
        assert_eq!(s.hotkey, "Ctrl+Alt+KeyP");
        assert_eq!((s.fur.as_str(), s.skin.as_str()), ("", ""));
    }

    #[test]
    fn can_be_without_hotkey() {
        let s = serde_json::from_str::<Settings>(r#"{"hotkey": ""}"#).unwrap().checked();
        assert_eq!(s.hotkey, "");
    }

    #[test]
    fn keeps_only_real_colours() {
        let s = serde_json::from_str::<Settings>(r##"{"fur": "#12abEF", "skin": "red"}"##).unwrap().checked();
        assert_eq!((s.fur.as_str(), s.skin.as_str()), ("#12abEF", ""));
    }

    #[test]
    fn keeps_outfit_and_former_colours() {
        let old = serde_json::from_str::<Settings>("{}").unwrap().checked();
        assert_eq!(old.outfit, "");
        let text = r##"{"outfit": "+wizard", "plain": {"coat": "night", "fur": "#112233", "skin": "x"}}"##;
        let s = serde_json::from_str::<Settings>(text).unwrap().checked();
        let again = serde_json::from_str::<Settings>(&serde_json::to_string(&s).unwrap()).unwrap().checked();
        assert_eq!(again.outfit, "+wizard");
        assert_eq!((again.plain.coat.as_str(), again.plain.fur.as_str(), again.plain.skin.as_str()), ("night", "#112233", ""));
    }

    #[test]
    fn takes_off_outfits_that_are_gone() {
        let text = r##"{"coat": "classic", "fur": "#445566", "outfit": "old", "plain": {"coat": "night", "fur": "#112233", "skin": ""}}"##;
        let s = serde_json::from_str::<Settings>(text).unwrap().checked();
        assert_eq!((s.outfit.as_str(), s.coat.as_str(), s.fur.as_str()), ("", "night", "#112233"));
    }

    #[test]
    fn limits_the_party() {
        let old = serde_json::from_str::<Settings>("{}").unwrap().checked();
        assert!(old.party.is_empty() && old.loose);
        let s = serde_json::from_str::<Settings>(r#"{"party": ["pink", "", "+wizard", "night", "cream"]}"#).unwrap().checked();
        assert_eq!(s.party, ["pink", "+wizard", "night"]);
    }

    #[test]
    fn keeps_saved_looks() {
        let text = r##"{"saved": [{"coat": "pink", "fur": "#112233", "skin": ""}, {"coat": "pink", "fur": "x"}]}"##;
        let s = serde_json::from_str::<Settings>(text).unwrap().checked();
        let again = serde_json::from_str::<Settings>(&serde_json::to_string(&s).unwrap()).unwrap().checked();
        assert_eq!(again.saved.len(), 1);
        assert_eq!((again.saved[0].coat.as_str(), again.saved[0].fur.as_str()), ("pink", "#112233"));
    }
}
