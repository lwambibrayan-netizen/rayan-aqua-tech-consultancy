use sha2::{Digest, Sha256};

const SERVICE: &str = "com.rayanaqua.desktop";
const USERNAME: &str = "local-workspace-pin-v1";

fn valid_pin(pin: &str) -> bool {
    (4..=12).contains(&pin.len()) && pin.bytes().all(|byte| byte.is_ascii_digit())
}

fn pin_digest(salt: &str, pin: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"rayanaqua-local-workspace-pin-v1:");
    hasher.update(salt.as_bytes());
    hasher.update(b":");
    hasher.update(pin.as_bytes());
    format!("{:x}", hasher.finalize())
}

fn constant_time_equal(left: &str, right: &str) -> bool {
    let a = left.as_bytes();
    let b = right.as_bytes();
    let mut difference = a.len() ^ b.len();
    let length = a.len().max(b.len());
    for index in 0..length {
        difference |= (a.get(index).copied().unwrap_or(0) ^ b.get(index).copied().unwrap_or(0)) as usize;
    }
    difference == 0
}

#[tauri::command]
pub fn has_local_pin() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new(SERVICE, USERNAME).map_err(|error| error.to_string())?;
        return match entry.get_password() {
            Ok(_) => Ok(true),
            Err(keyring::Error::NoEntry) => Ok(false),
            Err(error) => Err(format!("Could not check the local workspace PIN: {error}")),
        };
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Local workspace PIN protection is currently supported on Windows desktop.".to_string())
    }
}

#[tauri::command]
pub fn set_local_pin(pin: String) -> Result<(), String> {
    if !valid_pin(&pin) {
        return Err("Choose a PIN containing 4 to 12 digits.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        let salt = uuid::Uuid::new_v4().to_string();
        let record = format!("v1:{salt}:{}", pin_digest(&salt, &pin));
        let entry = keyring::Entry::new(SERVICE, USERNAME).map_err(|error| error.to_string())?;
        entry.set_password(&record).map_err(|error| format!("Could not securely save the local PIN: {error}"))?;
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = pin;
        Err("Local workspace PIN protection is currently supported on Windows desktop.".to_string())
    }
}

#[tauri::command]
pub fn verify_local_pin(pin: String) -> Result<bool, String> {
    if !valid_pin(&pin) {
        return Ok(false);
    }
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new(SERVICE, USERNAME).map_err(|error| error.to_string())?;
        let record = match entry.get_password() {
            Ok(value) => value,
            Err(keyring::Error::NoEntry) => return Ok(false),
            Err(error) => return Err(format!("Could not read the protected local PIN: {error}")),
        };
        let mut fields = record.split(':');
        if fields.next() != Some("v1") {
            return Err("The stored local PIN record has an unsupported format.".to_string());
        }
        let salt = fields.next().unwrap_or_default();
        let expected = fields.next().unwrap_or_default();
        if salt.len() != 36 || expected.len() != 64 || fields.next().is_some() {
            return Err("The stored local PIN record is damaged.".to_string());
        }
        return Ok(constant_time_equal(expected, &pin_digest(salt, &pin)));
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = pin;
        Err("Local workspace PIN protection is currently supported on Windows desktop.".to_string())
    }
}

#[tauri::command]
pub fn clear_local_pin() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let entry = keyring::Entry::new(SERVICE, USERNAME).map_err(|error| error.to_string())?;
        return match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(format!("Could not remove the local PIN: {error}")),
        };
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Local workspace PIN protection is currently supported on Windows desktop.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::{constant_time_equal, pin_digest, valid_pin};

    #[test]
    fn accepts_only_four_to_twelve_numeric_digits() {
        assert!(valid_pin("1234"));
        assert!(valid_pin("12345678"));
        assert!(!valid_pin("123"));
        assert!(!valid_pin("1234567890123"));
        assert!(!valid_pin("12a4"));
    }

    #[test]
    fn salted_pin_hashes_are_stable_per_salt_and_differ_between_salts() {
        assert_eq!(pin_digest("salt-a", "1234"), pin_digest("salt-a", "1234"));
        assert_ne!(pin_digest("salt-a", "1234"), pin_digest("salt-b", "1234"));
        assert_ne!(pin_digest("salt-a", "1234"), pin_digest("salt-a", "4321"));
    }

    #[test]
    fn compares_hashes_without_early_exit() {
        assert!(constant_time_equal("abcdef", "abcdef"));
        assert!(!constant_time_equal("abcdef", "abcdeg"));
        assert!(!constant_time_equal("abcdef", "abc"));
    }
}
