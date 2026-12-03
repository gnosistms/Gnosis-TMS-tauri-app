use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::{
    ensure_repo_exists, find_chapter_path_by_id, list_imported_editor_conflict_refs,
    read_json_file, resolve_project_git_repo_path, row_footnote_map, row_plain_text_map,
    sanitize_chapter_languages, validated_row_json_path, ChapterLanguage, StoredChapterFile,
    StoredRowFile,
};
use crate::repo_sync_shared::{acquire_repo_sync_lock, repo_sync_lock};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoadProjectReplaceRowsInput {
    installation_id: i64,
    chapters: Vec<ProjectReplaceChapterInput>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectReplaceChapterInput {
    project_id: String,
    repo_name: String,
    chapter_id: String,
    row_ids: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectReplaceChapterRows {
    project_id: String,
    chapter_id: String,
    languages: Vec<ChapterLanguage>,
    rows: Vec<ProjectReplaceRow>,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectReplaceRow {
    row_id: String,
    fields: BTreeMap<String, String>,
    footnotes: BTreeMap<String, String>,
}

pub(in crate::project_import) fn load_project_replace_rows_sync(
    app: &AppHandle,
    input: LoadProjectReplaceRowsInput,
) -> Vec<ProjectReplaceChapterRows> {
    input
        .chapters
        .into_iter()
        .map(|chapter| {
            let (languages, rows, error) =
                match load_chapter_rows(app, input.installation_id, &chapter) {
                    Ok((languages, rows)) => (languages, rows, None),
                    Err(error) => (Vec::new(), Vec::new(), Some(error)),
                };
            ProjectReplaceChapterRows {
                project_id: chapter.project_id,
                chapter_id: chapter.chapter_id,
                languages,
                rows,
                error,
            }
        })
        .collect()
}

fn load_chapter_rows(
    app: &AppHandle,
    installation_id: i64,
    chapter: &ProjectReplaceChapterInput,
) -> Result<(Vec<ChapterLanguage>, Vec<ProjectReplaceRow>), String> {
    let repo_path = resolve_project_git_repo_path(
        app,
        installation_id,
        Some(&chapter.project_id),
        Some(&chapter.repo_name),
    )?;
    ensure_repo_exists(&repo_path, "The local project repo is not available yet.")?;
    let lock = repo_sync_lock(&repo_path);
    let _guard = acquire_repo_sync_lock(&lock);
    let chapter_path =
        find_chapter_path_by_id(app, &repo_path.join("chapters"), &chapter.chapter_id)?;
    let chapter_file: StoredChapterFile =
        read_json_file(&chapter_path.join("chapter.json"), "chapter.json")?;
    if chapter_file.lifecycle.state != "active" {
        return Err("This chapter is read only.".into());
    }

    let conflicting_rows: BTreeSet<_> = list_imported_editor_conflict_refs(&repo_path)?
        .into_iter()
        .filter(|entry| entry.chapter_id == chapter.chapter_id)
        .map(|entry| entry.row_id)
        .collect();
    let mut rows = Vec::new();
    for row_id in &chapter.row_ids {
        let path = validated_row_json_path(&chapter_path, row_id)?;
        if conflicting_rows.contains(row_id) || !path.is_file() {
            continue;
        }
        let row: StoredRowFile = read_json_file(&path, "row file")?;
        if row.lifecycle.state == "active" && row.row_id == *row_id {
            rows.push(ProjectReplaceRow {
                row_id: row.row_id.clone(),
                fields: row_plain_text_map(&row),
                footnotes: row_footnote_map(&row),
            });
        }
    }

    Ok((sanitize_chapter_languages(&chapter_file.languages), rows))
}
