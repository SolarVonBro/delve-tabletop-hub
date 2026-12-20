//! Native world storage: SQLite in WAL mode (documents + FTS5 trigram search index) and
//! content-addressed asset files (`assets/ab/<sha256>`), mirroring the `StorageAdapter` contract of
//! `@delve/shared` (same query semantics as `applyDocumentQuery`, same asset rules as the memory adapter).

use crate::error::{AppError, AppResult};
use parking_lot::Mutex;
use rusqlite::{params, types::Value as SqlValue, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

pub fn sha256_hex(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AssetMeta {
    pub hash: String,
    pub mime_type: String,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filename: Option<String>,
    pub created_at: f64,
    pub last_accessed_at: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageStats {
    pub document_count: u64,
    pub asset_count: u64,
    pub asset_bytes: u64,
    pub backend: &'static str,
}

/// `DocumentQuery` of `@delve/shared`. `folder` distinguishes "absent" (no filter) from `null` (root).
#[derive(Debug, Default, Clone)]
pub struct DocQuery {
    pub ids: Option<Vec<String>>,
    pub folder: Option<Option<String>>,
    pub doc_type: Option<String>,
    pub search: Option<String>,
    pub sort_by: Option<String>,
    pub sort_desc: bool,
    pub offset: Option<i64>,
    pub limit: Option<i64>,
}

impl DocQuery {
    pub fn from_json(v: &Value) -> Self {
        let Some(o) = v.as_object() else {
            return DocQuery::default();
        };
        let num = |k: &str| o.get(k).and_then(Value::as_f64).map(|n| n.floor() as i64);
        DocQuery {
            ids: o.get("ids").and_then(Value::as_array).map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str().map(str::to_owned))
                    .collect()
            }),
            folder: match o.get("folder") {
                None => None,
                Some(Value::Null) => Some(None),
                Some(Value::String(s)) => Some(Some(s.clone())),
                Some(_) => None,
            },
            doc_type: o.get("type").and_then(Value::as_str).map(str::to_owned),
            search: o.get("search").and_then(Value::as_str).map(str::to_owned),
            sort_by: o.get("sortBy").and_then(Value::as_str).map(str::to_owned),
            sort_desc: o.get("sortOrder").and_then(Value::as_str) == Some("desc"),
            offset: num("offset"),
            limit: num("limit"),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum TxOp {
    Put { collection: String, doc: Value },
    Delete { collection: String, id: String },
}

/// Columns derived from a document for filtering, sorting and full-text search.
struct DocFields {
    id: String,
    name_key: String,
    doc_type: Option<String>,
    folder: Option<String>,
    sort: f64,
    created: f64,
    updated: f64,
    search: String,
}

const SEARCH_FIELDS: [&str; 6] = ["name", "title", "label", "description", "content", "flavor"];

/// JavaScript `String(value)` for the values documents actually carry.
fn js_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Array(a) => a.iter().map(js_string).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".to_owned(),
        Value::Null => "null".to_owned(),
    }
}

fn doc_fields(doc: &Value) -> AppResult<DocFields> {
    let o = doc
        .as_object()
        .ok_or_else(|| AppError::msg("Документ должен быть объектом"))?;
    let id = o
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::msg("У документа нет id"))?
        .to_owned();
    let name_key = ["name", "title", "label", "id"]
        .iter()
        .find_map(|k| o.get(*k).filter(|v| !v.is_null()))
        .map(js_string)
        .unwrap_or_default()
        .to_lowercase();
    let num = |k: &str| o.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let search = SEARCH_FIELDS
        .iter()
        .filter_map(|k| o.get(*k).and_then(Value::as_str).filter(|s| !s.is_empty()))
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    Ok(DocFields {
        id,
        name_key,
        doc_type: o.get("type").and_then(Value::as_str).map(str::to_owned),
        folder: o.get("folder").and_then(Value::as_str).map(str::to_owned),
        sort: num("sort"),
        created: num("createdAt"),
        updated: num("updatedAt"),
        search,
    })
}

fn upsert(conn: &Connection, world: &str, collection: &str, doc: &Value) -> AppResult<()> {
    let f = doc_fields(doc)?;
    conn.prepare_cached(
        "INSERT INTO documents(world_id, collection, id, data, name_key, type, folder, sort_num, created_num, updated_num, search)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(world_id, collection, id) DO UPDATE SET
           data = excluded.data, name_key = excluded.name_key, type = excluded.type, folder = excluded.folder,
           sort_num = excluded.sort_num, created_num = excluded.created_num, updated_num = excluded.updated_num,
           search = excluded.search",
    )?
    .execute(params![
        world,
        collection,
        f.id,
        serde_json::to_string(doc)?,
        f.name_key,
        f.doc_type,
        f.folder,
        f.sort,
        f.created,
        f.updated,
        f.search
    ])?;
    Ok(())
}

fn text(s: impl Into<String>) -> SqlValue {
    SqlValue::Text(s.into())
}

fn fts_phrase(token: &str) -> String {
    format!("\"{}\"", token.replace('"', "\"\""))
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS documents(
  rowid INTEGER PRIMARY KEY,
  world_id TEXT NOT NULL,
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  name_key TEXT NOT NULL DEFAULT '',
  type TEXT,
  folder TEXT,
  sort_num REAL NOT NULL DEFAULT 0,
  created_num REAL NOT NULL DEFAULT 0,
  updated_num REAL NOT NULL DEFAULT 0,
  search TEXT NOT NULL DEFAULT '',
  UNIQUE(world_id, collection, id)
);
CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
  search, content='documents', content_rowid='rowid', tokenize='trigram'
);
CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
  INSERT INTO documents_fts(rowid, search) VALUES (new.rowid, new.search);
END;
CREATE TRIGGER IF NOT EXISTS documents_ad AFTER DELETE ON documents BEGIN
  INSERT INTO documents_fts(documents_fts, rowid, search) VALUES ('delete', old.rowid, old.search);
END;
CREATE TRIGGER IF NOT EXISTS documents_au AFTER UPDATE OF search ON documents BEGIN
  INSERT INTO documents_fts(documents_fts, rowid, search) VALUES ('delete', old.rowid, old.search);
  INSERT INTO documents_fts(rowid, search) VALUES (new.rowid, new.search);
END;
CREATE TABLE IF NOT EXISTS assets(
  hash TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  filename TEXT,
  created_at REAL NOT NULL,
  last_accessed_at REAL NOT NULL
) WITHOUT ROWID;
PRAGMA user_version = 1;
";

pub struct Store {
    conn: Mutex<Connection>,
    assets_dir: PathBuf,
    root: PathBuf,
}

impl Store {
    /// Opens (or creates) `<dir>/delve.sqlite` and `<dir>/assets`.
    pub fn open(dir: &Path) -> AppResult<Self> {
        fs::create_dir_all(dir.join("assets"))?;
        let conn = Connection::open(dir.join("delve.sqlite"))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "busy_timeout", 5000)?;
        conn.execute_batch(SCHEMA)?;
        Ok(Store {
            conn: Mutex::new(conn),
            assets_dir: dir.join("assets"),
            root: dir.to_path_buf(),
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    // ---------------------------------------------------------------- documents

    /// The stored JSON text of a document.
    pub fn get(&self, world: &str, collection: &str, id: &str) -> AppResult<Option<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare_cached(
            "SELECT data FROM documents WHERE world_id = ?1 AND collection = ?2 AND id = ?3",
        )?;
        Ok(stmt
            .query_row(params![world, collection, id], |r| r.get(0))
            .optional()?)
    }

    pub fn put_many(&self, world: &str, collection: &str, docs: &[Value]) -> AppResult<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        for doc in docs {
            upsert(&tx, world, collection, doc)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn delete(&self, world: &str, collection: &str, id: &str) -> AppResult<bool> {
        let conn = self.conn.lock();
        let n = conn.execute(
            "DELETE FROM documents WHERE world_id = ?1 AND collection = ?2 AND id = ?3",
            params![world, collection, id],
        )?;
        Ok(n > 0)
    }

    fn where_clause(world: &str, collection: &str, q: &DocQuery) -> (String, Vec<SqlValue>) {
        let mut sql = String::from("world_id = ? AND collection = ?");
        let mut args: Vec<SqlValue> = vec![text(world), text(collection)];
        if let Some(ids) = &q.ids {
            sql.push_str(" AND id IN (SELECT value FROM json_each(?))");
            args.push(text(serde_json::to_string(ids).unwrap_or_else(|_| "[]".into())));
        }
        match &q.folder {
            Some(None) => sql.push_str(" AND folder IS NULL"),
            Some(Some(f)) => {
                sql.push_str(" AND folder = ?");
                args.push(text(f.clone()));
            }
            None => {}
        }
        if let Some(t) = &q.doc_type {
            sql.push_str(" AND type = ?");
            args.push(text(t.clone()));
        }
        if let Some(search) = q.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let tokens: Vec<String> = search
                .to_lowercase()
                .split_whitespace()
                .map(str::to_owned)
                .collect();
            // Trigram index narrows the candidates (tokens of 3+ characters), `instr` keeps the exact
            // "every token is a substring" semantics of the browser adapters.
            let indexed: Vec<String> = tokens
                .iter()
                .filter(|t| t.chars().count() >= 3)
                .map(|t| fts_phrase(t))
                .collect();
            if !indexed.is_empty() {
                sql.push_str(
                    " AND rowid IN (SELECT rowid FROM documents_fts WHERE documents_fts MATCH ?)",
                );
                args.push(text(indexed.join(" AND ")));
            }
            for t in tokens {
                sql.push_str(" AND instr(search, ?) > 0");
                args.push(text(t));
            }
        }
        (sql, args)
    }

    /// JSON texts of the matching documents, in query order.
    pub fn list(&self, world: &str, collection: &str, q: &DocQuery) -> AppResult<Vec<String>> {
        let (filter, mut args) = Self::where_clause(world, collection, q);
        let order_col = match q.sort_by.as_deref() {
            Some("name") => Some("name_key"),
            Some("sort") => Some("sort_num"),
            Some("createdAt") => Some("created_num"),
            Some("updatedAt") => Some("updated_num"),
            _ => None,
        };
        let order = match order_col {
            Some(col) => format!(
                "{col} {}, rowid ASC",
                if q.sort_desc { "DESC" } else { "ASC" }
            ),
            None => "rowid ASC".to_owned(),
        };
        let limit = q.limit.filter(|l| *l >= 0).unwrap_or(-1);
        let offset = q.offset.filter(|o| *o > 0).unwrap_or(0);
        args.push(SqlValue::Integer(limit));
        args.push(SqlValue::Integer(offset));
        let sql =
            format!("SELECT data FROM documents WHERE {filter} ORDER BY {order} LIMIT ? OFFSET ?");
        let conn = self.conn.lock();
        let mut stmt = conn.prepare_cached(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn count(&self, world: &str, collection: &str, q: &DocQuery) -> AppResult<u64> {
        let (filter, args) = Self::where_clause(world, collection, q);
        let conn = self.conn.lock();
        let mut stmt = conn.prepare_cached(&format!("SELECT count(*) FROM documents WHERE {filter}"))?;
        let n: i64 = stmt.query_row(rusqlite::params_from_iter(args), |r| r.get(0))?;
        Ok(n as u64)
    }

    pub fn delete_world(&self, world: &str) -> AppResult<()> {
        self.conn
            .lock()
            .execute("DELETE FROM documents WHERE world_id = ?1", params![world])?;
        Ok(())
    }

    /// JSON texts of every stored `World` document, most recently updated first.
    pub fn list_worlds(&self) -> AppResult<Vec<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare_cached(
            "SELECT data FROM documents WHERE collection = 'World' ORDER BY updated_num DESC, rowid DESC",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// Applies staged transaction writes atomically (all or nothing).
    pub fn apply(&self, world: &str, ops: &[TxOp], replace_world: bool) -> AppResult<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        if replace_world {
            tx.execute("DELETE FROM documents WHERE world_id = ?1", params![world])?;
        }
        for op in ops {
            match op {
                TxOp::Put { collection, doc } => upsert(&tx, world, collection, doc)?,
                TxOp::Delete { collection, id } => {
                    tx.execute(
                        "DELETE FROM documents WHERE world_id = ?1 AND collection = ?2 AND id = ?3",
                        params![world, collection, id],
                    )?;
                }
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// `{"Actor":[...],"Scene":[...]}` for a world (collections with documents only).
    pub fn export_world(&self, world: &str) -> AppResult<String> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare_cached(
            "SELECT collection, data FROM documents WHERE world_id = ?1 ORDER BY collection, rowid",
        )?;
        let mut rows = stmt.query(params![world])?;
        let mut out = String::from("{");
        let mut current: Option<String> = None;
        while let Some(row) = rows.next()? {
            let collection: String = row.get(0)?;
            let data: String = row.get(1)?;
            if current.as_deref() != Some(collection.as_str()) {
                if current.is_some() {
                    out.push_str("],");
                }
                out.push_str(&serde_json::to_string(&collection)?);
                out.push_str(":[");
                current = Some(collection);
            } else {
                out.push(',');
            }
            out.push_str(&data);
        }
        if current.is_some() {
            out.push(']');
        }
        out.push('}');
        Ok(out)
    }

    /// Removes every document and asset.
    pub fn clear(&self) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute_batch("DELETE FROM documents; DELETE FROM assets;")?;
        drop(conn);
        if self.assets_dir.exists() {
            fs::remove_dir_all(&self.assets_dir)?;
        }
        fs::create_dir_all(&self.assets_dir)?;
        Ok(())
    }

    // ---------------------------------------------------------------- assets

    pub fn asset_path(&self, hash: &str) -> AppResult<PathBuf> {
        if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
            return Err(AppError::msg(format!("Неверный хеш ассета: {hash}")));
        }
        Ok(self.assets_dir.join(&hash[..2]).join(hash))
    }

    fn read_meta(conn: &Connection, hash: &str) -> AppResult<Option<AssetMeta>> {
        Ok(conn
            .prepare_cached(
                "SELECT hash, mime_type, size, filename, created_at, last_accessed_at FROM assets WHERE hash = ?1",
            )?
            .query_row(params![hash], |r| {
                Ok(AssetMeta {
                    hash: r.get(0)?,
                    mime_type: r.get(1)?,
                    size: r.get::<_, i64>(2)? as u64,
                    filename: r.get(3)?,
                    created_at: r.get(4)?,
                    last_accessed_at: r.get(5)?,
                })
            })
            .optional()?)
    }

    /// Stores bytes under their SHA-256 (dedup); `expected_hash` must match when given.
    pub fn put_asset(
        &self,
        data: &[u8],
        mime_type: &str,
        filename: Option<String>,
        expected_hash: Option<&str>,
    ) -> AppResult<AssetMeta> {
        let hash = sha256_hex(data);
        if let Some(expected) = expected_hash.filter(|h| !h.is_empty()) {
            if expected != hash {
                return Err(AppError::msg(format!(
                    "Asset hash mismatch: expected {expected}, computed {hash}"
                )));
            }
        }
        let path = self.asset_path(&hash)?;
        if !path.exists() {
            fs::create_dir_all(path.parent().expect("asset dir"))?;
            let tmp = path.with_extension(format!("tmp{}", std::process::id()));
            fs::write(&tmp, data)?;
            fs::rename(&tmp, &path)?;
        }
        let conn = self.conn.lock();
        let existing = Self::read_meta(&conn, &hash)?;
        let now = now_ms();
        let meta = AssetMeta {
            hash: hash.clone(),
            mime_type: mime_type.to_owned(),
            size: data.len() as u64,
            filename: filename.or_else(|| existing.as_ref().and_then(|e| e.filename.clone())),
            created_at: existing.as_ref().map(|e| e.created_at).unwrap_or(now),
            last_accessed_at: now,
        };
        conn.prepare_cached(
            "INSERT OR REPLACE INTO assets(hash, mime_type, size, filename, created_at, last_accessed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )?
        .execute(params![
            meta.hash,
            meta.mime_type,
            meta.size as i64,
            meta.filename,
            meta.created_at,
            meta.last_accessed_at
        ])?;
        Ok(meta)
    }

    /// Metadata without touching `lastAccessedAt` (LAN server, existence checks).
    pub fn asset_meta(&self, hash: &str) -> AppResult<Option<AssetMeta>> {
        Self::read_meta(&self.conn.lock(), hash)
    }

    pub fn get_asset(&self, hash: &str) -> AppResult<Option<(Vec<u8>, AssetMeta)>> {
        let Some(mut meta) = self.asset_meta(hash)? else {
            return Ok(None);
        };
        let data = match fs::read(self.asset_path(hash)?) {
            Ok(d) => d,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.into()),
        };
        meta.last_accessed_at = now_ms();
        self.conn.lock().execute(
            "UPDATE assets SET last_accessed_at = ?2 WHERE hash = ?1",
            params![hash, meta.last_accessed_at],
        )?;
        Ok(Some((data, meta)))
    }

    pub fn has_asset(&self, hash: &str) -> AppResult<bool> {
        Ok(self.asset_meta(hash)?.is_some())
    }

    pub fn delete_asset(&self, hash: &str) -> AppResult<bool> {
        let n = self
            .conn
            .lock()
            .execute("DELETE FROM assets WHERE hash = ?1", params![hash])?;
        if let Ok(path) = self.asset_path(hash) {
            let _ = fs::remove_file(path);
        }
        Ok(n > 0)
    }

    pub fn list_assets(&self) -> AppResult<Vec<AssetMeta>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare_cached(
            "SELECT hash, mime_type, size, filename, created_at, last_accessed_at FROM assets ORDER BY created_at, hash",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(AssetMeta {
                hash: r.get(0)?,
                mime_type: r.get(1)?,
                size: r.get::<_, i64>(2)? as u64,
                filename: r.get(3)?,
                created_at: r.get(4)?,
                last_accessed_at: r.get(5)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn stats(&self) -> AppResult<StorageStats> {
        let conn = self.conn.lock();
        let documents: i64 = conn.query_row("SELECT count(*) FROM documents", [], |r| r.get(0))?;
        let (assets, bytes): (i64, i64) = conn.query_row(
            "SELECT count(*), coalesce(sum(size), 0) FROM assets",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok(StorageStats {
            document_count: documents as u64,
            asset_count: assets as u64,
            asset_bytes: bytes as u64,
            backend: "sqlite",
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::open(dir.path()).unwrap();
        (dir, s)
    }

    fn names(list: Vec<String>) -> Vec<String> {
        list.iter()
            .map(|d| serde_json::from_str::<Value>(d).unwrap()["name"].as_str().unwrap().to_owned())
            .collect()
    }

    fn q(v: Value) -> DocQuery {
        DocQuery::from_json(&v)
    }

    #[test]
    fn crud_with_world_isolation() {
        let (_d, s) = store();
        let actor = json!({"id": "a1", "name": "Эзра", "type": "character", "system": {"hp": 24}});
        s.put_many("world-1", "Actor", &[actor]).unwrap();
        let got: Value = serde_json::from_str(&s.get("world-1", "Actor", "a1").unwrap().unwrap()).unwrap();
        assert_eq!(got["system"]["hp"], 24);
        assert!(s.get("world-2", "Actor", "a1").unwrap().is_none());
        assert!(s.delete("world-1", "Actor", "a1").unwrap());
        assert!(!s.delete("world-1", "Actor", "a1").unwrap());
        assert!(s.get("world-1", "Actor", "a1").unwrap().is_none());
    }

    #[test]
    fn queries_match_the_browser_semantics() {
        let (_d, s) = store();
        s.put_many(
            "world-1",
            "Actor",
            &[
                json!({"id": "a1", "name": "Гоблин-разведчик", "type": "npc", "folder": "f-1", "sort": 20}),
                json!({"id": "a2", "name": "Гоблин-пиромант", "type": "npc", "folder": "f-1", "sort": 10}),
                json!({"id": "a3", "name": "Валерос Воин", "type": "character", "folder": "f-2", "sort": 5}),
                json!({"id": "a4", "name": "Безымянный", "type": "npc", "folder": null, "description": "Огненный шар"}),
            ],
        )
        .unwrap();
        s.put_many("world-2", "Actor", &[json!({"id": "x", "name": "Чужой гоблин", "type": "npc"})])
            .unwrap();

        assert_eq!(s.count("world-1", "Actor", &DocQuery::default()).unwrap(), 4);
        assert_eq!(s.count("world-1", "Actor", &q(json!({"type": "npc"}))).unwrap(), 3);
        let goblins = s
            .list("world-1", "Actor", &q(json!({"search": "ГОБЛИН", "sortBy": "sort", "sortOrder": "asc"})))
            .unwrap();
        assert_eq!(names(goblins), ["Гоблин-пиромант", "Гоблин-разведчик"]);
        // Every token must match; short tokens (no trigram) still work; description is searchable.
        assert_eq!(names(s.list("world-1", "Actor", &q(json!({"search": "гоб раз"}))).unwrap()), ["Гоблин-разведчик"]);
        assert_eq!(names(s.list("world-1", "Actor", &q(json!({"search": "шар"}))).unwrap()), ["Безымянный"]);
        assert!(s.list("world-1", "Actor", &q(json!({"search": "гоблин дракон"}))).unwrap().is_empty());
        // Sorting: name desc, pagination, folders (string and root null), ids.
        assert_eq!(
            names(s.list("world-1", "Actor", &q(json!({"sortBy": "name", "sortOrder": "desc", "offset": 1, "limit": 2}))).unwrap()),
            ["Гоблин-пиромант", "Валерос Воин"]
        );
        assert_eq!(names(s.list("world-1", "Actor", &q(json!({"folder": "f-2"}))).unwrap()), ["Валерос Воин"]);
        assert_eq!(names(s.list("world-1", "Actor", &q(json!({"folder": null}))).unwrap()), ["Безымянный"]);
        assert_eq!(names(s.list("world-1", "Actor", &q(json!({"ids": ["a3", "a1", "zz"]}))).unwrap()), ["Гоблин-разведчик", "Валерос Воин"]);
        assert!(s.list("world-1", "Actor", &q(json!({"ids": []}))).unwrap().is_empty());
        // Insertion order without sortBy; updating keeps the position (like Map.set).
        s.put_many("world-1", "Actor", &[json!({"id": "a1", "name": "Гоблин-вожак", "type": "npc", "folder": "f-1"})])
            .unwrap();
        assert_eq!(
            names(s.list("world-1", "Actor", &DocQuery::default()).unwrap())[0],
            "Гоблин-вожак"
        );
        assert_eq!(names(s.list("world-1", "Actor", &q(json!({"search": "разведчик"}))).unwrap()).len(), 0);

        s.delete_world("world-1").unwrap();
        assert_eq!(s.count("world-1", "Actor", &DocQuery::default()).unwrap(), 0);
        assert_eq!(s.count("world-2", "Actor", &DocQuery::default()).unwrap(), 1);

        s.put_many("world-a", "World", &[json!({"id": "world-a", "title": "A", "updatedAt": 100})])
            .unwrap();
        s.put_many("world-b", "World", &[json!({"id": "world-b", "title": "B", "updatedAt": 200})])
            .unwrap();
        let worlds: Vec<String> = s
            .list_worlds()
            .unwrap()
            .into_iter()
            .map(|d| serde_json::from_str::<Value>(&d).unwrap()["id"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(worlds, ["world-b", "world-a"]);
    }

    #[test]
    fn transactions_apply_atomically() {
        let (_d, s) = store();
        s.put_many("w", "Actor", &[json!({"id": "keep", "name": "Исходный"})]).unwrap();
        let ops: Vec<TxOp> = serde_json::from_value(json!([
            {"op": "put", "collection": "Actor", "doc": {"id": "new", "name": "Создан"}},
            {"op": "delete", "collection": "Actor", "id": "keep"},
            {"op": "put", "collection": "Actor", "doc": {"name": "без id"}}
        ]))
        .unwrap();
        assert!(s.apply("w", &ops, false).is_err());
        assert!(s.get("w", "Actor", "new").unwrap().is_none());
        assert!(s.get("w", "Actor", "keep").unwrap().is_some());
        s.apply("w", &ops[..2], false).unwrap();
        assert!(s.get("w", "Actor", "new").unwrap().is_some());
        assert!(s.get("w", "Actor", "keep").unwrap().is_none());
    }

    #[test]
    fn assets_are_content_addressed_files() {
        let (dir, s) = store();
        let payload = [0x89u8, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6];
        let hash = sha256_hex(&payload);
        let m1 = s.put_asset(&payload, "image/webp", Some("tile.webp".into()), None).unwrap();
        assert_eq!(m1.hash, hash);
        assert_eq!(m1.size, 10);
        let m2 = s.put_asset(&payload, "image/webp", None, Some(&hash)).unwrap();
        assert_eq!(m2.filename.as_deref(), Some("tile.webp"));
        assert_eq!(m2.created_at, m1.created_at);
        assert_eq!(s.list_assets().unwrap().len(), 1);
        let err = s.put_asset(&payload, "image/webp", None, Some(&"0".repeat(64))).unwrap_err();
        assert!(err.to_string().to_lowercase().contains("hash mismatch"));
        assert!(dir.path().join("assets").join(&hash[..2]).join(&hash).exists());
        let (bytes, _) = s.get_asset(&hash).unwrap().unwrap();
        assert_eq!(bytes, payload);
        let stats = s.stats().unwrap();
        assert_eq!((stats.asset_count, stats.asset_bytes, stats.backend), (1, 10, "sqlite"));
        assert!(s.delete_asset(&hash).unwrap());
        assert!(!s.has_asset(&hash).unwrap());
        assert!(!dir.path().join("assets").join(&hash[..2]).join(&hash).exists());
        assert!(s.asset_path("../../etc/passwd").is_err());
    }

    #[test]
    fn export_and_replace_world() {
        let (_d, s) = store();
        s.put_many("w", "World", &[json!({"id": "w", "title": "Снимок мира"})]).unwrap();
        s.put_many("w", "Actor", &[json!({"id": "a", "name": "Трактирщик"}), json!({"id": "b", "name": "Бард"})])
            .unwrap();
        let exported: Value = serde_json::from_str(&s.export_world("w").unwrap()).unwrap();
        assert_eq!(exported["Actor"].as_array().unwrap().len(), 2);
        assert_eq!(exported["World"][0]["title"], "Снимок мира");
        assert_eq!(s.export_world("empty").unwrap(), "{}");
        let ops = vec![TxOp::Put { collection: "Scene".into(), doc: json!({"id": "s", "name": "Таверна"}) }];
        s.apply("w", &ops, true).unwrap();
        assert!(s.get("w", "Actor", "a").unwrap().is_none());
        assert!(s.get("w", "Scene", "s").unwrap().is_some());
    }

    #[test]
    fn reopening_keeps_data_in_wal_mode() {
        let dir = tempfile::tempdir().unwrap();
        {
            let s = Store::open(dir.path()).unwrap();
            s.put_many("w", "JournalEntry", &[json!({"id": "j", "name": "Хроника"})]).unwrap();
        }
        let s = Store::open(dir.path()).unwrap();
        assert!(s.get("w", "JournalEntry", "j").unwrap().is_some());
        let mode: String = s.conn.lock().query_row("PRAGMA journal_mode", [], |r| r.get(0)).unwrap();
        assert_eq!(mode, "wal");
    }
}
