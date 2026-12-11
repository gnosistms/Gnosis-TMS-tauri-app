use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::{
    ensure_repo_exists, list_imported_editor_conflict_refs, read_json_file,
    resolve_project_git_repo_path, row_footnote_map, row_plain_text_map,
    sanitize_chapter_languages, validated_row_json_path, ChapterLanguage, StoredChapterFile,
    StoredRowFile,
};
use crate::project_search::progress::{SearchPhase, SearchProgress};
use crate::repo_sync_shared::{acquire_repo_sync_lock, repo_sync_lock};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoadProjectReplaceRowsInput {
    installation_id: i64,
    chapters: Vec<ProjectReplaceChapterInput>,
    progress_id: Option<String>,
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
    let mut progress = SearchProgress::new(app, input.progress_id.as_deref());
    let total = input.chapters.len();
    progress.report(SearchPhase::Preview, 0, total);
    let mut projects = BTreeMap::<_, Vec<_>>::new();
    for (index, chapter) in input.chapters.iter().enumerate() {
        projects
            .entry((&chapter.project_id, &chapter.repo_name))
            .or_default()
            .push((index, chapter));
    }

    let mut results = Vec::with_capacity(total);
    for ((id, name), chapters) in projects {
        let repo = resolve_project_git_repo_path(app, input.installation_id, Some(id), Some(name));
        let lock = repo.as_ref().ok().map(|path| repo_sync_lock(path));
        let _guard = lock.as_ref().map(acquire_repo_sync_lock);
        let context = repo.and_then(|repo| {
            ensure_repo_exists(&repo, "The local project repo is not available yet.")?;
            let ids = chapters
                .iter()
                .map(|(_, chapter)| chapter.chapter_id.as_str())
                .collect();
            let paths = super::super::project_git::find_chapter_paths_by_id(
                app,
                &repo.join("chapters"),
                &ids,
            )?;
            let mut conflicts = BTreeMap::<_, BTreeSet<_>>::new();
            for entry in list_imported_editor_conflict_refs(&repo)? {
                conflicts
                    .entry(entry.chapter_id)
                    .or_default()
                    .insert(entry.row_id);
            }
            Ok((paths, conflicts))
        });
        for (index, chapter) in chapters {
            let snapshot = match &context {
                Ok((paths, conflicts)) => paths
                    .get(&chapter.chapter_id)
                    .ok_or_else(|| {
                        format!(
                            "Could not find chapter '{}' in the local project repo.",
                            chapter.chapter_id
                        )
                    })
                    .and_then(|path| {
                        load_chapter_rows(path, chapter, conflicts.get(&chapter.chapter_id))
                    }),
                Err(error) => Err(error.clone()),
            };
            let (languages, rows, error) = match snapshot {
                Ok((languages, rows)) => (languages, rows, None),
                Err(error) => (Vec::new(), Vec::new(), Some(error)),
            };
            results.push((
                index,
                ProjectReplaceChapterRows {
                    project_id: id.clone(),
                    chapter_id: chapter.chapter_id.clone(),
                    languages,
                    rows,
                    error,
                },
            ));
            progress.report(SearchPhase::Preview, results.len(), total);
        }
    }
    results.sort_unstable_by_key(|(index, _)| *index);
    results.into_iter().map(|(_, result)| result).collect()
}

fn load_chapter_rows(
    chapter_path: &Path,
    chapter: &ProjectReplaceChapterInput,
    conflicts: Option<&BTreeSet<String>>,
) -> Result<(Vec<ChapterLanguage>, Vec<ProjectReplaceRow>), String> {
    let chapter_file: StoredChapterFile =
        read_json_file(&chapter_path.join("chapter.json"), "chapter.json")?;
    if chapter_file.lifecycle.state != "active" {
        return Err("This chapter is read only.".into());
    }

    let mut rows = Vec::new();
    for row_id in &chapter.row_ids {
        let path = validated_row_json_path(chapter_path, row_id)?;
        if conflicts.is_some_and(|rows| rows.contains(row_id)) || !path.is_file() {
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
