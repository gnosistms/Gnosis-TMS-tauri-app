use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

use rusqlite::{Connection, Transaction};
use tauri::AppHandle;

use super::progress::{SearchPhase, SearchProgress};
use super::PROJECT_SEARCH_CONTENT_VERSION;
use crate::storage_paths::installation_data_dir;

pub(super) fn project_search_db_path(
    app: &AppHandle,
    installation_id: i64,
) -> Result<PathBuf, String> {
    let search_dir = installation_data_dir(app, installation_id)?.join("search");
    fs::create_dir_all(&search_dir).map_err(|error| {
        format!(
            "Could not create the local search folder '{}': {error}",
            search_dir.display()
        )
    })?;
    Ok(search_dir.join("project-search.sqlite3"))
}

pub(super) fn open_project_search_db(db_path: &Path) -> Result<Connection, String> {
    let connection = Connection::open(db_path).map_err(|error| {
        format!(
            "Could not open the project search database '{}': {error}",
            db_path.display()
        )
    })?;
    // A refresh can legitimately hold the writer reservation while indexing a
    // chapter. Wait for it rather than failing after rusqlite's five-second default.
    // WAL readers remain independent; the wait is bounded and runs off the IPC thread.
    connection
        .busy_timeout(Duration::from_secs(30))
        .map_err(|error| format!("Could not configure project search lock timeout: {error}"))?;
    connection
        .execute_batch(
            "PRAGMA journal_mode = WAL;
       PRAGMA synchronous = NORMAL;
       PRAGMA foreign_keys = OFF;",
        )
        .map_err(|error| format!("Could not configure the project search database: {error}"))?;
    Ok(connection)
}

pub(super) fn ensure_project_search_schema(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "CREATE TABLE IF NOT EXISTS indexed_repos (
         repo_key TEXT PRIMARY KEY,
         project_id TEXT NOT NULL,
         repo_name TEXT NOT NULL,
         project_title TEXT NOT NULL,
         head_sha TEXT NOT NULL,
         last_indexed_at INTEGER NOT NULL,
         content_version INTEGER NOT NULL DEFAULT 2
       );
       CREATE TABLE IF NOT EXISTS search_documents (
         doc_id INTEGER PRIMARY KEY,
         result_id TEXT NOT NULL UNIQUE,
         repo_key TEXT NOT NULL,
         project_id TEXT NOT NULL,
         repo_name TEXT NOT NULL,
         project_title TEXT NOT NULL,
         chapter_dir TEXT NOT NULL DEFAULT '',
         chapter_id TEXT NOT NULL,
         chapter_title TEXT NOT NULL,
         row_id TEXT NOT NULL,
         row_order_key TEXT NOT NULL,
         language_code TEXT NOT NULL,
         language_name TEXT NOT NULL,
         snippet_source TEXT NOT NULL DEFAULT 'field',
         plain_text TEXT NOT NULL,
         search_text TEXT NOT NULL,
         trigram_count INTEGER NOT NULL,
         text_hash TEXT NOT NULL,
         updated_at_unix INTEGER NOT NULL
       );
       CREATE INDEX IF NOT EXISTS search_documents_repo_idx
         ON search_documents(repo_key);
       CREATE INDEX IF NOT EXISTS search_documents_chapter_idx
         ON search_documents(chapter_id);
       CREATE INDEX IF NOT EXISTS search_documents_row_idx
         ON search_documents(row_id);
       CREATE INDEX IF NOT EXISTS search_documents_language_idx
         ON search_documents(language_code);
       CREATE TABLE IF NOT EXISTS search_document_tokens (
         doc_id INTEGER NOT NULL,
         token TEXT NOT NULL,
         PRIMARY KEY (doc_id, token)
       );
       CREATE TABLE IF NOT EXISTS search_document_bigrams (
         doc_id INTEGER NOT NULL,
         bigram TEXT NOT NULL,
         PRIMARY KEY (doc_id, bigram)
       );
       CREATE TABLE IF NOT EXISTS search_document_trigrams (
         doc_id INTEGER NOT NULL,
         trigram TEXT NOT NULL,
         PRIMARY KEY (doc_id, trigram)
       );
       CREATE TABLE IF NOT EXISTS search_metadata (
         key TEXT PRIMARY KEY,
         value TEXT NOT NULL
       );",
        )
        .map_err(|error| format!("Could not initialize the project search schema: {error}"))?;

    if !table_has_column(connection, "search_documents", "chapter_dir")? {
        connection
            .execute(
                "ALTER TABLE search_documents ADD COLUMN chapter_dir TEXT NOT NULL DEFAULT ''",
                [],
            )
            .map_err(|error| format!("Could not migrate the project search schema: {error}"))?;
        clear_project_search_index_tables(connection)?;
    }
    if !table_has_column(connection, "search_documents", "snippet_source")? {
        connection
            .execute(
                "ALTER TABLE search_documents ADD COLUMN snippet_source TEXT NOT NULL DEFAULT 'field'",
                [],
            )
            .map_err(|error| format!("Could not migrate the project search schema: {error}"))?;
        clear_project_search_index_tables(connection)?;
    }
    if !table_has_column(connection, "indexed_repos", "content_version")? {
        connection
            .execute(
                "ALTER TABLE indexed_repos ADD COLUMN content_version INTEGER NOT NULL DEFAULT 1",
                [],
            )
            .map_err(|error| format!("Could not migrate the project search schema: {error}"))?;
    }

    connection
        .execute_batch(
            "CREATE INDEX IF NOT EXISTS search_documents_repo_chapter_dir_idx
               ON search_documents(repo_key, chapter_dir);",
        )
        .map_err(|error| format!("Could not finalize the project search schema: {error}"))?;
    Ok(())
}

// These passages need the editor's parser or locale rules even when a fragment
// of the visible search term is missing from the raw postings.
pub(super) const LITERAL_EXCEPTIONS: &str = "instr(plain_text, '<') > 0
    OR snippet_source = 'footnote' OR lower(substr(language_code, 1, 2)) IN ('tr', 'az', 'lt')";
pub(super) const LITERAL_EXCEPTION_INDEX: &str = "search_documents_literal_exceptions_idx";

pub(super) fn lookup_index_exists(connection: &Connection, name: &str) -> rusqlite::Result<bool> {
    connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?1)",
        [name],
        |row| row.get(0),
    )
}

/// Build the lookup indexes in the refresh transaction, after bulk inserts.
/// Readers can keep using the previous indexes until the upgrade commits.
pub(super) fn ensure_search_lookup_indexes(
    transaction: &Transaction<'_>,
    progress: &mut SearchProgress<'_>,
) -> Result<(), String> {
    let mut indexes = Vec::new();
    for term in ["token", "bigram", "trigram"] {
        let table = format!("search_document_{term}s");
        let name = format!("{table}_lookup_idx");
        let sql = format!(
            "DROP INDEX IF EXISTS {table}_{term}_idx;
                           CREATE INDEX {name} ON {table}({term}, doc_id);"
        );
        indexes.push((name, sql));
    }
    let name = LITERAL_EXCEPTION_INDEX;
    indexes.push((
        name.to_string(),
        format!("CREATE INDEX {name} ON search_documents(doc_id) WHERE {LITERAL_EXCEPTIONS};"),
    ));
    for (index, (name, sql)) in indexes.iter().enumerate() {
        let exists = lookup_index_exists(transaction, name).map_err(|error| {
            format!("Could not inspect the project search lookup index: {error}")
        })?;
        if !exists {
            progress.report(SearchPhase::Upgrading, index, indexes.len());
            transaction.execute_batch(sql).map_err(|error| {
                format!("Could not build the project search lookup index: {error}")
            })?;
            progress.report(SearchPhase::Upgrading, index + 1, indexes.len());
        }
    }
    Ok(())
}

pub(super) fn project_search_index_requires_refresh(
    connection: &Connection,
) -> Result<bool, String> {
    let indexed_repo_count = connection
        .query_row("SELECT COUNT(*) FROM indexed_repos", [], |row| {
            row.get::<_, i64>(0)
        })
        .map_err(|error| format!("Could not inspect the project search index state: {error}"))?;
    if indexed_repo_count == 0 {
        return Ok(!project_search_index_refresh_completed(connection)?);
    }

    let stale_repo_count = connection
        .query_row(
            "SELECT COUNT(*) FROM indexed_repos WHERE content_version != ?1",
            [PROJECT_SEARCH_CONTENT_VERSION],
            |row| row.get::<_, i64>(0),
        )
        .map_err(|error| {
            format!("Could not inspect the project search content version: {error}")
        })?;
    Ok(stale_repo_count > 0)
}

pub(super) fn project_search_index_has_documents(connection: &Connection) -> Result<bool, String> {
    connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM search_documents LIMIT 1)",
            [],
            |row| row.get::<_, bool>(0),
        )
        .map_err(|error| format!("Could not inspect the project search documents: {error}"))
}

pub(super) fn mark_project_search_index_refresh_completed(
    connection: &Connection,
) -> Result<(), String> {
    connection
        .execute(
            "INSERT INTO search_metadata (key, value)
             VALUES ('last_refresh_completed', '1')
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [],
        )
        .map_err(|error| format!("Could not record the project search index state: {error}"))?;
    Ok(())
}

pub(super) fn project_search_index_refresh_completed(
    connection: &Connection,
) -> Result<bool, String> {
    connection
        .query_row(
            "SELECT EXISTS(
               SELECT 1 FROM search_metadata
               WHERE key = 'last_refresh_completed' AND value = '1'
             )",
            [],
            |row| row.get::<_, bool>(0),
        )
        .map_err(|error| format!("Could not inspect the project search refresh state: {error}"))
}

fn table_has_column(
    connection: &Connection,
    table_name: &str,
    column_name: &str,
) -> Result<bool, String> {
    let pragma = format!("PRAGMA table_info({table_name})");
    let mut statement = connection
        .prepare(&pragma)
        .map_err(|error| format!("Could not inspect the project search schema: {error}"))?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| format!("Could not read the project search schema: {error}"))?;
    for row in rows {
        let current_column =
            row.map_err(|error| format!("Could not decode the project search schema: {error}"))?;
        if current_column == column_name {
            return Ok(true);
        }
    }
    Ok(false)
}

fn clear_project_search_index_tables(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "DELETE FROM search_document_tokens;
             DELETE FROM search_document_bigrams;
             DELETE FROM search_document_trigrams;
             DELETE FROM search_documents;
             DELETE FROM indexed_repos;
             DELETE FROM search_metadata WHERE key = 'last_refresh_completed';",
        )
        .map_err(|error| {
            format!("Could not reset the project search index after migration: {error}")
        })
}
