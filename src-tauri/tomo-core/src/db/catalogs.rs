use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{now_unix_ms, OpdsCatalog};
use rusqlite::params;
use uuid::Uuid;

pub fn list_catalogs(db: &Database) -> AppResult<Vec<OpdsCatalog>> {
    let mut stmt = db.conn().prepare(
        "SELECT id, name, url, added_at FROM opds_catalogs ORDER BY added_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(OpdsCatalog {
            id: r.get(0)?,
            name: r.get(1)?,
            url: r.get(2)?,
            added_at: r.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn add_catalog(db: &Database, name: &str, url: &str) -> AppResult<OpdsCatalog> {
    let name = name.trim();
    let url = url.trim();
    if name.is_empty() || url.is_empty() {
        return Err(AppError::InvalidInput("Catalog name and URL are required".into()));
    }
    let _ = url::Url::parse(url)?;
    let id = Uuid::new_v4().to_string();
    let added_at = now_unix_ms();
    db.conn().execute(
        "INSERT INTO opds_catalogs (id, name, url, added_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, name, url, added_at],
    )?;
    Ok(OpdsCatalog {
        id,
        name: name.to_string(),
        url: url.to_string(),
        added_at,
    })
}

pub fn delete_catalog(db: &Database, catalog_id: &str) -> AppResult<()> {
    let changed = db
        .conn()
        .execute("DELETE FROM opds_catalogs WHERE id = ?1", params![catalog_id])?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("OPDS catalog {catalog_id}")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opds_catalogs_crud() {
        let db = Database::open_in_memory().unwrap();
        let cat = add_catalog(&db, "Standard Ebooks", "https://standardebooks.org/feeds/opds").unwrap();
        assert_eq!(list_catalogs(&db).unwrap().len(), 1);
        assert!(add_catalog(&db, "Bad", "not-a-url").is_err());
        delete_catalog(&db, &cat.id).unwrap();
        assert!(list_catalogs(&db).unwrap().is_empty());
    }
}
