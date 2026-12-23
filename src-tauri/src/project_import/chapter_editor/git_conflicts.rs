use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::*;

const IMPORTED_EDITOR_CONFLICT_JOURNAL_FILE: &str = "gnosis-project-editor-imported-conflicts.json";

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImportedEditorConflictRef {
    pub(crate) chapter_id: String,
    pub(crate) row_id: String,
    pub(crate) row_path: String,
    pub(crate) conflict_kind: String,
}

#[derive(Clone)]
pub(crate) struct PendingImportedEditorConflictEntry {
    pub(crate) row_path: String,
    pub(crate) row_id: String,
    pub(crate) conflict_kind: String,
    pub(crate) base_row: Option<Value>,
    pub(crate) local_row: Value,
}

pub(crate) enum ResolvedEditorConflictAction {
    Write { text: String },
    Delete,
}

pub(crate) struct ResolvedRowGitConflictPlan {
    pub(crate) action: ResolvedEditorConflictAction,
    pub(crate) imported_conflict: Option<PendingImportedEditorConflictEntry>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportedEditorConflictJournalFile {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    prepared_for_head: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    decision: Option<PreparedDecision>,
    entries: Vec<ImportedEditorConflictJournalEntry>,
}

// A crash after Git commits a decision but before journal cleanup must
// neither revive the resolved cell nor hide a choice after a failed commit.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreparedDecision {
    before: String,
    row_path: String,
    revision: String,
    remaining: Option<ImportedEditorConflictJournalEntry>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportedEditorConflictJournalEntry {
    row_path: String,
    chapter_id: String,
    row_id: String,
    conflict_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    base_row: Option<Value>,
    local_row: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    remote_head_sha: Option<String>,
    imported_at: u64,
}

#[derive(Clone)]
struct ParsedRowStage {
    typed: StoredRowFile,
    value: Value,
}

pub(crate) fn repo_has_imported_editor_conflicts(repo_path: &Path) -> Result<bool, String> {
    Ok(!read_imported_editor_conflict_entries(repo_path)?.is_empty())
}

pub(crate) fn list_imported_editor_conflict_refs(
    repo_path: &Path,
) -> Result<Vec<ImportedEditorConflictRef>, String> {
    Ok(read_imported_editor_conflict_entries(repo_path)?
        .into_iter()
        .map(|entry| ImportedEditorConflictRef {
            chapter_id: entry.chapter_id,
            row_id: entry.row_id,
            row_path: entry.row_path,
            conflict_kind: entry.conflict_kind,
        })
        .collect())
}

pub(crate) fn persist_imported_editor_conflict_entries(
    repo_path: &Path,
    pending_entries: Vec<PendingImportedEditorConflictEntry>,
    remote_head_sha: Option<&str>,
) -> Result<Vec<ImportedEditorConflictRef>, String> {
    persist_entries(repo_path, repo_path, pending_entries, remote_head_sha, None)
}

pub(crate) fn prepare_imported_editor_conflicts(
    repo_path: &Path,
    prepared: &Path,
    entries: Vec<PendingImportedEditorConflictEntry>,
    head: &str,
) -> Result<Vec<ImportedEditorConflictRef>, String> {
    persist_entries(
        repo_path,
        prepared,
        entries,
        Some(&git_output(prepared, &["rev-parse", "HEAD^1"])?),
        Some(head.to_owned()),
    )
}

fn persist_entries(
    repo_path: &Path,
    chapter_repo: &Path,
    pending_entries: Vec<PendingImportedEditorConflictEntry>,
    remote_head_sha: Option<&str>,
    prepared_for_head: Option<String>,
) -> Result<Vec<ImportedEditorConflictRef>, String> {
    if pending_entries.is_empty() {
        return Ok(Vec::new());
    }

    let mut journal = read_imported_editor_conflict_journal(repo_path)?;
    journal.prepared_for_head = prepared_for_head;
    let mut entries_by_path = BTreeMap::new();
    for entry in journal.entries.drain(..) {
        entries_by_path.insert(entry.row_path.clone(), entry);
    }

    let normalized_remote_head_sha = remote_head_sha
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let imported_at = current_unix_timestamp();

    for pending in pending_entries {
        let chapter_id = chapter_id_for_row_path(chapter_repo, &pending.row_path)?;
        entries_by_path.insert(
            pending.row_path.clone(),
            ImportedEditorConflictJournalEntry {
                row_path: pending.row_path.clone(),
                chapter_id: chapter_id.clone(),
                row_id: pending.row_id.clone(),
                conflict_kind: pending.conflict_kind.clone(),
                base_row: pending.base_row.clone(),
                local_row: pending.local_row.clone(),
                remote_head_sha: normalized_remote_head_sha.clone(),
                imported_at,
            },
        );
    }

    journal.entries = entries_by_path.into_values().collect();
    write_imported_editor_conflict_journal(repo_path, &journal)?;

    Ok(journal
        .entries
        .iter()
        .map(|entry| ImportedEditorConflictRef {
            chapter_id: entry.chapter_id.clone(),
            row_id: entry.row_id.clone(),
            row_path: entry.row_path.clone(),
            conflict_kind: entry.conflict_kind.clone(),
        })
        .collect())
}

pub(super) const REVIEW_REQUIRED: &str = "Resolve the pending conflict before editing this row.";
const REFRESH_REVIEW: &str =
    "This conflict changed. Reopen the chapter to review the latest versions.";

pub(super) fn ensure_row_not_in_review(
    repo: &Path,
    chapter: &str,
    row: &str,
) -> Result<(), String> {
    if read_imported_editor_conflict_entries(repo)?
        .iter()
        .any(|e| e.chapter_id == chapter && e.row_id == row)
    {
        return Err(REVIEW_REQUIRED.into());
    }
    Ok(())
}

fn different_languages(left: &StoredRowFile, right: &StoredRowFile) -> BTreeSet<String> {
    let blank = StoredFieldValue::default();
    left.fields
        .keys()
        .chain(right.fields.keys())
        .filter(|code| {
            let a = left.fields.get(*code).unwrap_or(&blank);
            let b = right.fields.get(*code).unwrap_or(&blank);
            a.plain_text != b.plain_text
                || a.footnote != b.footnote
                || a.image_caption != b.image_caption
                || a.attribution != b.attribution
                || a.image != b.image
                || a.timing != b.timing
        })
        .cloned()
        .collect()
}

// Validate both versions under the same lock as the commit. Never let an
// ordinary save acknowledge an imported review, or a stale modal acknowledge
// a newer one. Only publish this journal after the row commit succeeds.
pub(super) struct ReviewUpdate(ImportedEditorConflictJournalFile);

impl ReviewUpdate {
    pub(super) fn stage(
        &self,
        repo: &Path,
        path: &str,
        updated: &StoredRowFile,
    ) -> Result<(), String> {
        let mut current = read_imported_editor_conflict_journal(repo)?;
        let path = path.replace('\\', "/");
        let entry = current
            .entries
            .iter()
            .find(|e| e.row_path == path)
            .ok_or(REFRESH_REVIEW)?;
        let remaining = self
            .0
            .entries
            .iter()
            .find(|e| e.row_path == entry.row_path)
            .cloned();
        current.decision = Some(PreparedDecision {
            before: git_output(repo, &["rev-parse", "HEAD"])?,
            row_path: path,
            revision: shared::row_revision_token(updated)?,
            remaining,
        });
        write_imported_editor_conflict_journal(repo, &current)
    }

    pub(super) fn save(self, repo: &Path) -> Result<(), String> {
        write_imported_editor_conflict_journal(repo, &self.0)
    }
}

pub(super) fn prepare_review_update(
    repo: &Path,
    chapter: &str,
    path: &str,
    original: &StoredRowFile,
    row: &mut Value,
    resolution: Option<&EditorConflictResolutionInput>,
) -> Result<Option<ReviewUpdate>, String> {
    let Some(choice) = resolution else {
        ensure_row_not_in_review(repo, chapter, &original.row_id)?;
        return Ok(None);
    };
    let mut journal = read_imported_editor_conflict_journal(repo)?;
    let index = journal
        .entries
        .iter()
        .position(|e| e.chapter_id == chapter && e.row_id == original.row_id);
    let code = &choice.language_code;
    if choice.imported != index.is_some()
        || choice.remote_revision != shared::row_revision_token(original)?
        || code.trim().is_empty()
    {
        return Err(REFRESH_REVIEW.into());
    }
    let saved: StoredRowFile = serde_json::from_value(row.clone()).map_err(|_| REFRESH_REVIEW)?;
    if different_languages(original, &saved)
        .iter()
        .any(|changed| changed != code)
    {
        return Err("Only the selected language can change during review.".into());
    }
    if let Some(style) = &choice.text_style {
        if shared::normalize_editor_text_style_value(Some(style)) != *style {
            return Err(REFRESH_REVIEW.into());
        }
        row["text_style"] = json!(style);
    }
    let Some(index) = index else {
        if choice.delete_row.is_some() {
            return Err(REFRESH_REVIEW.into());
        }
        if choice.remaining.is_empty() {
            return Ok(None);
        }
        let mut snapshot = row.clone();
        for (other, draft) in &choice.remaining {
            if other == code || other.trim().is_empty() {
                return Err(REFRESH_REVIEW.into());
            }
            let field = &mut snapshot["fields"][other];
            field["plain_text"] = json!(draft.text);
            field["footnote"] = json!(draft.footnote);
            field["image_caption"] = json!(draft.image_caption);
            field["attribution"] = json!(draft.attribution);
            let old_image = original.fields.get(other).and_then(|f| f.image.as_ref());
            if draft.image.as_ref() != old_image
                && [old_image, draft.image.as_ref()]
                    .into_iter()
                    .flatten()
                    .any(|img| img.kind != "url")
            {
                return Err(
                    "[project-conflict:uploaded_image] Cannot safely replace an uploaded file."
                        .into(),
                );
            }
            field["image"] = json!(draft.image);
            set_timing(
                &mut snapshot,
                other,
                draft.timing.map(|t| StoredSrtTiming {
                    start_ms: t.start_ms,
                    end_ms: t.end_ms,
                }),
            )?;
        }
        let draft: StoredRowFile =
            serde_json::from_value(snapshot.clone()).map_err(|_| REFRESH_REVIEW)?;
        if different_languages(&draft, &saved).is_empty() {
            return Ok(None);
        }
        journal.entries.push(ImportedEditorConflictJournalEntry {
            row_path: path.replace('\\', "/"),
            chapter_id: chapter.into(),
            row_id: original.row_id.clone(),
            conflict_kind: "text-conflict".into(),
            base_row: None,
            local_row: snapshot,
            remote_head_sha: None,
            imported_at: current_unix_timestamp(),
        });
        // A live draft has no Git backup. Make it durable before the first
        // commit. A failed commit leaves the proposed choice reviewable.
        write_imported_editor_conflict_journal(repo, &journal)?;
        return Ok(Some(ReviewUpdate(journal)));
    };
    let entry = &mut journal.entries[index];
    let local: StoredRowFile =
        serde_json::from_value(entry.local_row.clone()).map_err(|_| REFRESH_REVIEW)?;
    let deletion = matches!(
        entry.conflict_kind.as_str(),
        "delete-local" | "delete-remote"
    );
    let mut remaining = different_languages(&local, original);
    remaining.remove(code);
    // Resolve all content first so a recoverable deletion also retains the
    // user's choices in every language.
    let decide_deletion = deletion && remaining.is_empty();
    let style_conflict = row_text_style(&local) != row_text_style(original);
    if choice.local_revision != shared::row_revision_token(&local)?
        || decide_deletion != choice.delete_row.is_some()
        || style_conflict != choice.text_style.is_some()
        || choice
            .text_style
            .as_ref()
            .is_some_and(|s| *s != row_text_style(&local) && *s != row_text_style(original))
        || (!local.fields.contains_key(code) && !original.fields.contains_key(code))
    {
        return Err(REFRESH_REVIEW.into());
    }
    if choice.delete_row == Some(true) {
        set_row_lifecycle_state(row, "deleted")?;
    }
    if remaining.is_empty() {
        journal.entries.remove(index);
    } else {
        if let Some(field) = row["fields"].get(code) {
            entry.local_row["fields"][code] = field.clone();
        } else {
            row_fields_object_mut(&mut entry.local_row)?.remove(code);
        }
        if let Some(style) = &choice.text_style {
            entry.local_row["text_style"] = json!(style);
        }
    }
    Ok(Some(ReviewUpdate(journal)))
}

// The legacy "use remote" shortcut skips the modal. It is safe only
// for a single language with no outstanding deletion decision.
pub(super) fn clear_imported_editor_conflict_entry(
    repo_path: &Path,
    input: &ClearImportedEditorConflictInput,
    current: &StoredRowFile,
) -> Result<(), String> {
    let mut journal = read_imported_editor_conflict_journal(repo_path)?;
    let index = journal
        .entries
        .iter()
        .position(|entry| entry.chapter_id == input.chapter_id && entry.row_id == input.row_id)
        .ok_or(REFRESH_REVIEW)?;
    let entry = &journal.entries[index];
    let local: StoredRowFile =
        serde_json::from_value(entry.local_row.clone()).map_err(|_| REFRESH_REVIEW)?;
    if shared::row_revision_token(&local)? != input.local_revision
        || shared::row_revision_token(current)? != input.remote_revision
        || entry.conflict_kind.starts_with("delete-")
        || different_languages(&local, current).len() > 1
    {
        return Err(REFRESH_REVIEW.into());
    }
    journal.entries.remove(index);
    write_imported_editor_conflict_journal(repo_path, &journal)
}

pub(super) fn overlay_imported_editor_conflict_rows(
    repo_path: &Path,
    chapter_id: &str,
    rows: Vec<EditorRow>,
) -> Result<Vec<EditorRow>, String> {
    let imported_conflicts = imported_editor_conflicts_by_row_id(repo_path, chapter_id)?;
    if imported_conflicts.is_empty() {
        return Ok(rows);
    }

    rows.into_iter()
        .map(|row| {
            overlay_imported_editor_conflict_row_with_entries(repo_path, row, &imported_conflicts)
        })
        .collect()
}

pub(super) fn overlay_imported_editor_conflict_row(
    repo_path: &Path,
    chapter_id: &str,
    row: Option<EditorRow>,
) -> Result<Option<EditorRow>, String> {
    let Some(row) = row else {
        return Ok(None);
    };
    let imported_conflicts = imported_editor_conflicts_by_row_id(repo_path, chapter_id)?;
    Ok(Some(overlay_imported_editor_conflict_row_with_entries(
        repo_path,
        row,
        &imported_conflicts,
    )?))
}

pub(crate) fn resolve_row_git_conflict_from_stage_texts(
    path: &str,
    base_text: Option<&str>,
    remote_text: Option<&str>,
    local_text: Option<&str>,
) -> Result<ResolvedRowGitConflictPlan, String> {
    match (base_text, remote_text, local_text) {
        (None, Some(remote_text), Some(local_text)) => {
            resolve_add_add_row_conflict(path, remote_text, local_text)
        }
        (Some(base), None, Some(local)) => deletion_review(path, base, local, "delete-remote"),
        (Some(base), Some(remote), None) => deletion_review(path, base, remote, "delete-local"),
        (_, Some(remote_text), Some(local_text)) => {
            resolve_three_way_row_conflict(path, base_text, remote_text, local_text)
        }
        _ => Err(format!(
            "[project-conflict:row_stages] Could not resolve conflicted row '{path}': unsupported Git stage layout."
        )),
    }
}

pub(crate) fn resolve_chapter_json_git_conflict_from_stage_texts(
    path: &str,
    base_text: Option<&str>,
    remote_text: Option<&str>,
    local_text: Option<&str>,
) -> Result<String, String> {
    let Some(remote_text) = remote_text else {
        return Err(format!(
            "[project-conflict:chapter_metadata] Could not resolve conflicted chapter metadata '{path}': the rebased remote stage is missing."
        ));
    };
    let Some(local_text) = local_text else {
        return Err(format!(
            "[project-conflict:chapter_metadata] Could not resolve conflicted chapter metadata '{path}': the replayed local stage is missing."
        ));
    };

    let base_value = match base_text {
        Some(text) => Some(parse_json_stage(path, text, "base")?),
        None => None,
    };
    let remote_value = parse_json_stage(path, remote_text, "remote")?;
    let local_value = parse_json_stage(path, local_text, "local")?;

    if local_chapter_metadata_change_is_unsupported(
        base_value.as_ref(),
        &local_value,
        &remote_value,
    )? {
        // Name the offending top-level fields (names only, never values) so a report
        // of this error is diagnosable without the conflicted repo in hand.
        let unsupported_fields = unsupported_chapter_merge_field_names(
            base_value.as_ref(),
            &local_value,
            &remote_value,
        )?;
        return Err(format!(
            "[project-conflict:chapter_metadata] Could not resolve conflicted chapter metadata '{path}': unsupported local-only changes remain after applying the supported chapter merge rules (fields: {unsupported_fields})."
        ));
    }

    let base_typed = match base_text {
        Some(text) => Some(parse_chapter_stage(path, text, "base")?),
        None => None,
    };
    let remote_typed = parse_chapter_stage(path, remote_text, "remote")?;
    let local_typed = parse_chapter_stage(path, local_text, "local")?;

    let mut merged_value = remote_value.clone();
    set_json_string_field(
        &mut merged_value,
        &["title"],
        &merge_scalar_remote_wins_on_overlap(
            base_typed.as_ref().map(|value| value.title.as_str()),
            Some(local_typed.title.as_str()),
            Some(remote_typed.title.as_str()),
        ),
    )?;
    set_json_string_field(
        &mut merged_value,
        &["lifecycle", "state"],
        &merge_lifecycle_state(
            base_typed
                .as_ref()
                .map(|value| value.lifecycle.state.as_str())
                .unwrap_or("active"),
            &local_typed.lifecycle.state,
            &remote_typed.lifecycle.state,
        ),
    )?;
    merge_optional_string_setting(
        &mut merged_value,
        &["settings", "default_source_language"],
        base_typed
            .as_ref()
            .and_then(|value| value.settings.as_ref())
            .and_then(|value| value.default_source_language.as_deref()),
        local_typed
            .settings
            .as_ref()
            .and_then(|value| value.default_source_language.as_deref()),
        remote_typed
            .settings
            .as_ref()
            .and_then(|value| value.default_source_language.as_deref()),
    )?;
    merge_optional_string_setting(
        &mut merged_value,
        &["settings", "default_target_language"],
        base_typed
            .as_ref()
            .and_then(|value| value.settings.as_ref())
            .and_then(|value| value.default_target_language.as_deref()),
        local_typed
            .settings
            .as_ref()
            .and_then(|value| value.default_target_language.as_deref()),
        remote_typed
            .settings
            .as_ref()
            .and_then(|value| value.default_target_language.as_deref()),
    )?;
    merge_optional_glossary_setting(
        &mut merged_value,
        &["settings", "linked_glossaries", "glossary"],
        base_typed
            .as_ref()
            .and_then(|value| value.settings.as_ref())
            .and_then(|value| value.linked_glossaries.as_ref())
            .and_then(|value| value.glossary.as_ref()),
        local_typed
            .settings
            .as_ref()
            .and_then(|value| value.linked_glossaries.as_ref())
            .and_then(|value| value.glossary.as_ref()),
        remote_typed
            .settings
            .as_ref()
            .and_then(|value| value.linked_glossaries.as_ref())
            .and_then(|value| value.glossary.as_ref()),
    )?;
    // Merge per-chapter publish status. Normalize first so an absent field (older schema) and an
    // explicit "none" compare equal, then take remote on overlap (consistent with title/lifecycle):
    // a local-only status edit is preserved, a remote-only edit wins, and a true conflict favors the
    // shared remote value.
    let base_workflow_status = normalize_chapter_workflow_status(
        base_typed
            .as_ref()
            .and_then(|value| value.settings.as_ref())
            .and_then(|value| value.workflow_status.as_deref()),
    );
    let local_workflow_status = normalize_chapter_workflow_status(
        local_typed
            .settings
            .as_ref()
            .and_then(|value| value.workflow_status.as_deref()),
    );
    let remote_workflow_status = normalize_chapter_workflow_status(
        remote_typed
            .settings
            .as_ref()
            .and_then(|value| value.workflow_status.as_deref()),
    );
    set_json_string_field(
        &mut merged_value,
        &["settings", "workflow_status"],
        &merge_scalar_remote_wins_on_overlap(
            Some(&base_workflow_status),
            Some(&local_workflow_status),
            Some(&remote_workflow_status),
        ),
    )?;

    // source_word_count is derived from the rows, which merge separately. Drop any cached value from
    // the merged chapter so the next editor load recomputes it from the merged rows instead of
    // carrying a stale count (or a wrong side's count) across the merge.
    if let Some(merged_object) = merged_value.as_object_mut() {
        merged_object.remove("source_word_count");
    }

    serialize_json_with_trailing_newline(path, &merged_value)
}

pub(crate) fn resolve_project_json_git_conflict_from_stage_texts(
    path: &str,
    base_text: Option<&str>,
    remote_text: Option<&str>,
    local_text: Option<&str>,
) -> Result<String, String> {
    let Some(remote_text) = remote_text else {
        return Err(format!(
            "[project-conflict:project_metadata] Could not resolve conflicted project metadata '{path}': the rebased remote stage is missing."
        ));
    };
    let Some(local_text) = local_text else {
        return Err(format!(
            "[project-conflict:project_metadata] Could not resolve conflicted project metadata '{path}': the replayed local stage is missing."
        ));
    };

    let base_value = base_text
        .map(|text| parse_project_json_stage(path, text, "base"))
        .transpose()?;
    let remote_value = parse_project_json_stage(path, remote_text, "remote")?;
    let local_value = parse_project_json_stage(path, local_text, "local")?;

    let base_object = base_value.as_ref().and_then(Value::as_object);
    let remote_object = remote_value
        .as_object()
        .ok_or_else(|| format!("The remote project metadata '{path}' is not a JSON object."))?;
    let local_object = local_value
        .as_object()
        .ok_or_else(|| format!("The local project metadata '{path}' is not a JSON object."))?;

    let field_names = base_object
        .into_iter()
        .flat_map(|object| object.keys())
        .chain(remote_object.keys())
        .chain(local_object.keys())
        .collect::<BTreeSet<_>>();
    let mut merged_object = serde_json::Map::new();
    let mut ambiguous_fields = Vec::new();

    for field_name in field_names {
        let base_field = base_object.and_then(|object| object.get(field_name));
        let remote_field = remote_object.get(field_name);
        let local_field = local_object.get(field_name);
        let merged_field = if base_value.is_some() {
            if local_field == remote_field {
                local_field
            } else if local_field == base_field {
                remote_field
            } else if remote_field == base_field {
                local_field
            } else {
                ambiguous_fields.push(field_name.as_str());
                continue;
            }
        } else if local_field == remote_field {
            local_field
        } else if local_field.is_none() {
            remote_field
        } else if remote_field.is_none() {
            local_field
        } else {
            ambiguous_fields.push(field_name.as_str());
            continue;
        };

        if let Some(merged_field) = merged_field {
            merged_object.insert(field_name.clone(), merged_field.clone());
        }
    }

    if !ambiguous_fields.is_empty() {
        return Err(format!(
            "[project-conflict:project_metadata] Could not resolve conflicted project metadata '{path}': concurrent changes to the same fields are ambiguous (fields: {}).",
            ambiguous_fields.join(", ")
        ));
    }

    let merged_value = Value::Object(merged_object);
    validate_project_json_schema(path, &merged_value, "resolved")?;
    serialize_json_with_trailing_newline(path, &merged_value)
}

fn imported_editor_conflicts_by_row_id(
    repo_path: &Path,
    chapter_id: &str,
) -> Result<BTreeMap<String, ImportedEditorConflictJournalEntry>, String> {
    let normalized_chapter_id = chapter_id.trim();
    Ok(read_imported_editor_conflict_entries(repo_path)?
        .into_iter()
        .filter(|entry| entry.chapter_id == normalized_chapter_id)
        .map(|entry| (entry.row_id.clone(), entry))
        .collect())
}

fn overlay_imported_editor_conflict_row_with_entries(
    repo_path: &Path,
    row: EditorRow,
    entries_by_row_id: &BTreeMap<String, ImportedEditorConflictJournalEntry>,
) -> Result<EditorRow, String> {
    let Some(entry) = entries_by_row_id.get(&row.row_id) else {
        return Ok(row);
    };

    let local_row_file: StoredRowFile =
        serde_json::from_value(entry.local_row.clone()).map_err(|error| {
            format!(
                "Could not parse the imported local row conflict snapshot '{}': {error}",
                entry.row_path
            )
        })?;
    let base_row = entry
        .base_row
        .clone()
        .map(|value| {
            serde_json::from_value::<StoredRowFile>(value).map_err(|error| {
                format!(
                    "Could not parse the imported base row conflict snapshot '{}': {error}",
                    entry.row_path
                )
            })
        })
        .transpose()?;
    let local_row = editor_row_from_stored_row_file(repo_path, local_row_file)?;
    let base_row = base_row
        .map(|value| editor_row_from_stored_row_file(repo_path, value))
        .transpose()?;

    Ok(EditorRow {
        imported_conflict: Some(EditorRowImportedConflict {
            conflict_kind: entry.conflict_kind.clone(),
            remote_row: Box::new(row.clone()),
            base_row: base_row.map(Box::new),
        }),
        ..local_row
    })
}

fn read_imported_editor_conflict_entries(
    repo_path: &Path,
) -> Result<Vec<ImportedEditorConflictJournalEntry>, String> {
    Ok(read_imported_editor_conflict_journal(repo_path)?.entries)
}

fn read_imported_editor_conflict_journal(
    repo_path: &Path,
) -> Result<ImportedEditorConflictJournalFile, String> {
    let journal_path = imported_editor_conflict_journal_path(repo_path)?;
    let bytes = match fs::read(&journal_path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Default::default()),
        Err(_) => return Err(
            "[project-conflict:journal_read] Could not read saved conflicts. Local changes were preserved.".into()
        ),
    };
    let mut journal: ImportedEditorConflictJournalFile = serde_json::from_slice(&bytes)
        .map_err(|_| "[project-conflict:journal_parse] Could not open saved conflicts. Keep the local checkout for recovery.".to_string())?;
    if let Some(target) = journal.prepared_for_head.take() {
        if !matches!(target.len(), 40 | 64) || !target.bytes().all(|v| v.is_ascii_hexdigit()) {
            return Err("[project-conflict:journal_parse] Invalid review revision.".into());
        }
        // A prepared journal becomes active with the branch fast-forward. Before
        // that point the original changes are still on the local branch.
        if git_output(repo_path, &["merge-base", "HEAD", &target])? != target {
            return Ok(Default::default());
        }
    }
    if let Some(decision) = journal.decision.take() {
        if !matches!(decision.before.len(), 40 | 64)
            || !decision.before.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err("[project-conflict:journal_parse] Invalid decision revision.".into());
        }
        // Read committed data only. A staged or uncommitted file can still
        // roll back. Check the first change after preparation even if the
        // app was restarted and more commits have since been made.
        let changes = git_output(
            repo_path,
            &[
                "rev-list",
                "--reverse",
                &format!("{}..HEAD", decision.before),
                "--",
                &decision.row_path,
            ],
        )?;
        if let Some(commit) = changes.lines().next() {
            let text = git_output(
                repo_path,
                &["show", &format!("{commit}:{}", decision.row_path)],
            )?;
            let row: StoredRowFile = serde_json::from_str(&text).map_err(|_| {
                "[project-conflict:journal_parse] Could not read the saved row decision."
            })?;
            if shared::row_revision_token(&row)? == decision.revision {
                journal.entries.retain(|e| e.row_path != decision.row_path);
                if let Some(remaining) = decision.remaining {
                    journal.entries.push(remaining);
                }
            }
        }
    }
    Ok(journal)
}

fn write_imported_editor_conflict_journal(
    repo_path: &Path,
    journal: &ImportedEditorConflictJournalFile,
) -> Result<(), String> {
    let journal_path = imported_editor_conflict_journal_path(repo_path)?;
    write_journal_atomic(&journal_path, journal)
}

fn write_journal_atomic(
    path: &Path,
    journal: &ImportedEditorConflictJournalFile,
) -> Result<(), String> {
    use std::io::Write;
    let failure = |_: std::io::Error| {
        "[project-conflict:journal_write] Could not save conflict review. Keep your local copy and retry.".to_string()
    };
    if journal.entries.is_empty() {
        return match fs::remove_file(path) {
            Ok(()) => {
                #[cfg(unix)]
                if let Some(parent) = path.parent() {
                    fs::File::open(parent)
                        .and_then(|dir| dir.sync_all())
                        .map_err(failure)?;
                }
                Ok(())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(failure(e)),
        };
    }
    let bytes = serde_json::to_vec(journal).map_err(|_| {
        "[project-conflict:journal_encode] Could not encode saved conflicts.".to_string()
    })?;
    let temp = path.with_extension(format!("tmp-{}", uuid::Uuid::now_v7().simple()));
    let write = || -> std::io::Result<()> {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        drop(file);
        // Never unlink the old journal on replacement failure.
        fs::rename(&temp, path)?;
        #[cfg(unix)]
        if let Some(parent) = path.parent() {
            fs::File::open(parent)?.sync_all()?;
        }
        Ok(())
    };
    let result = write();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result.map_err(failure)
}

fn imported_editor_conflict_journal_path(repo_path: &Path) -> Result<PathBuf, String> {
    Ok(resolve_repo_git_dir(repo_path)?.join(IMPORTED_EDITOR_CONFLICT_JOURNAL_FILE))
}

fn resolve_repo_git_dir(repo_path: &Path) -> Result<PathBuf, String> {
    // Ordinary project clones need no subprocess on the save path.
    let direct = repo_path.join(".git");
    if direct.is_dir() {
        return Ok(direct);
    }
    let git_dir = git_output(repo_path, &["rev-parse", "--git-dir"])?;
    if git_dir.trim().is_empty() {
        return Err(format!(
            "Could not resolve the git directory for '{}'.",
            repo_path.display()
        ));
    }
    let git_dir_path = PathBuf::from(git_dir.trim());
    Ok(if git_dir_path.is_absolute() {
        git_dir_path
    } else {
        repo_path.join(git_dir_path)
    })
}

fn chapter_id_for_row_path(repo_path: &Path, row_path: &str) -> Result<String, String> {
    let chapter_json_path = repo_path
        .join(row_path)
        .parent()
        .and_then(Path::parent)
        .map(|path| path.join("chapter.json"))
        .ok_or_else(|| format!("Could not locate the chapter metadata for '{row_path}'."))?;
    let chapter_file: StoredChapterFile = read_json_file(&chapter_json_path, "chapter.json")?;
    Ok(chapter_file.chapter_id)
}

// Keep the edited row visible while a deletion is awaiting review. A decision
// to delete is recorded as a recoverable soft deletion in the editor.
fn deletion_review(
    path: &str,
    base: &str,
    edited: &str,
    kind: &str,
) -> Result<ResolvedRowGitConflictPlan, String> {
    let mut survivor = parse_row_stage_with_value(path, edited, "edited")?;
    if survivor.typed.row_id != parse_row_stage(path, base, "base")?.row_id {
        return Err("[project-conflict:row_identity] The conflicting row IDs differ.".into());
    }
    if survivor.typed.lifecycle.state == "deleted" {
        return Ok(ResolvedRowGitConflictPlan {
            action: ResolvedEditorConflictAction::Delete,
            imported_conflict: None,
        });
    }
    set_row_lifecycle_state(&mut survivor.value, "active")?;
    Ok(ResolvedRowGitConflictPlan {
        action: ResolvedEditorConflictAction::Write {
            text: serialize_json_with_trailing_newline(path, &survivor.value)?,
        },
        imported_conflict: Some(PendingImportedEditorConflictEntry {
            row_path: path.to_string(),
            row_id: survivor.typed.row_id,
            conflict_kind: kind.to_string(),
            base_row: Some(parse_json_stage(path, base, "base")?),
            local_row: survivor.value,
        }),
    })
}

fn resolve_add_add_row_conflict(
    path: &str,
    remote_text: &str,
    local_text: &str,
) -> Result<ResolvedRowGitConflictPlan, String> {
    let remote_value = parse_json_stage(path, remote_text, "remote")?;
    let local_value = parse_json_stage(path, local_text, "local")?;
    let remote_row = parse_row_stage(path, remote_text, "remote")?;
    let local_row = parse_row_stage(path, local_text, "local")?;
    if remote_row.row_id != local_row.row_id {
        return Err("[project-conflict:row_identity] The conflicting row IDs differ.".into());
    }
    if let Some(category) = unsupported_row_category(None, &local_value, &remote_value)? {
        return Err(format!("[project-conflict:row_metadata:{category}] Cannot automatically combine the metadata of the new rows."));
    }
    if remote_row
        .fields
        .keys()
        .chain(local_row.fields.keys())
        .any(|code| {
            let image = remote_row.fields.get(code).and_then(|f| f.image.as_ref());
            let other = local_row.fields.get(code).and_then(|f| f.image.as_ref());
            image != other
                && [image, other]
                    .into_iter()
                    .flatten()
                    .any(|img| img.kind != "url")
        })
    {
        return Err("[project-conflict:uploaded_image] Cannot automatically merge competing uploaded files.".into());
    }
    if local_row.lifecycle.state != remote_row.lifecycle.state {
        let (edited, kind) = if local_row.lifecycle.state == "deleted" {
            (remote_text, "delete-local")
        } else {
            (local_text, "delete-remote")
        };
        let mut plan = deletion_review(path, edited, edited, kind)?;
        if let Some(entry) = &mut plan.imported_conflict {
            entry.base_row = None;
        }
        return Ok(plan);
    }
    if remote_value == local_value
        || (different_languages(&remote_row, &local_row).is_empty()
            && row_text_style(&remote_row) == row_text_style(&local_row)
            && remote_row.lifecycle.state == local_row.lifecycle.state)
    {
        return Ok(ResolvedRowGitConflictPlan {
            action: ResolvedEditorConflictAction::Write {
                text: serialize_json_with_trailing_newline(path, &remote_value)?,
            },
            imported_conflict: None,
        });
    }

    Ok(ResolvedRowGitConflictPlan {
        action: ResolvedEditorConflictAction::Write {
            text: serialize_json_with_trailing_newline(path, &remote_value)?,
        },
        imported_conflict: Some(PendingImportedEditorConflictEntry {
            row_path: path.to_string(),
            row_id: remote_row.row_id,
            conflict_kind: "add-add".to_string(),
            base_row: None,
            local_row: local_value,
        }),
    })
}

fn resolve_three_way_row_conflict(
    path: &str,
    base_text: Option<&str>,
    remote_text: &str,
    local_text: &str,
) -> Result<ResolvedRowGitConflictPlan, String> {
    let base_stage = base_text
        .map(|text| parse_row_stage_with_value(path, text, "base"))
        .transpose()?;
    let remote_stage = parse_row_stage_with_value(path, remote_text, "remote")?;
    let local_stage = parse_row_stage_with_value(path, local_text, "local")?;

    for stage in [Some(&local_stage), Some(&remote_stage), base_stage.as_ref()]
        .into_iter()
        .flatten()
    {
        if stage.typed.text_style.as_deref().is_some_and(|s| {
            !matches!(s.trim(), "" | "p" | "paragraph")
                && row_text_style(&stage.typed) == DEFAULT_EDITOR_TEXT_STYLE
        }) {
            return Err("[project-conflict:row_metadata:text_style] Cannot automatically merge this row style.".into());
        }
    }
    if local_stage.typed.row_id != remote_stage.typed.row_id
        || base_stage
            .as_ref()
            .is_some_and(|b| b.typed.row_id != local_stage.typed.row_id)
    {
        return Err("[project-conflict:row_identity] The conflicting row IDs differ.".into());
    }
    if let Some(category) = unsupported_row_category(
        base_stage.as_ref().map(|stage| &stage.value),
        &local_stage.value,
        &remote_stage.value,
    )? {
        return Err(format!("[project-conflict:row_metadata:{category}] Could not resolve conflicted row '{path}': unsupported local-only changes. The original edits are preserved."));
    }

    let base_row = base_stage.as_ref().map(|stage| &stage.typed);
    let remote_row = &remote_stage.typed;
    let local_row = &local_stage.typed;
    let mut candidate_language_keys = remote_row.fields.keys().cloned().collect::<Vec<_>>();
    candidate_language_keys.extend(local_row.fields.keys().cloned());
    if let Some(base_row) = base_row {
        candidate_language_keys.extend(base_row.fields.keys().cloned());
    }
    let candidate_language_codes = union_keys(candidate_language_keys);

    let mut remote_plain_text = BTreeMap::new();
    let mut local_plain_text = BTreeMap::new();
    let mut remote_footnotes = BTreeMap::new();
    let mut local_footnotes = BTreeMap::new();
    let mut remote_attributions = BTreeMap::new();
    let mut local_attributions = BTreeMap::new();
    let mut remote_image_captions = BTreeMap::new();
    let mut local_image_captions = BTreeMap::new();
    let mut remote_images = BTreeMap::new();
    let mut local_images = BTreeMap::new();
    let mut remote_flags = BTreeMap::new();
    let mut local_flags = BTreeMap::new();
    let mut conflict_slices = Vec::new();
    let mut timings = BTreeMap::new();

    for language_code in candidate_language_codes {
        let base_field = base_row.and_then(|row| row.fields.get(&language_code));
        let local_field = local_row.fields.get(&language_code);
        let remote_field = remote_row.fields.get(&language_code);

        let base_plain_text = base_field
            .map(|value| value.plain_text.as_str())
            .unwrap_or_default();
        let local_plain_text_value = local_field
            .map(|value| value.plain_text.as_str())
            .unwrap_or_default();
        let remote_plain_text_value = remote_field
            .map(|value| value.plain_text.as_str())
            .unwrap_or_default();
        let (next_remote_plain_text, next_local_plain_text, plain_text_conflict) =
            merge_string_slice(
                base_plain_text,
                local_plain_text_value,
                remote_plain_text_value,
            );
        remote_plain_text.insert(language_code.clone(), next_remote_plain_text);
        local_plain_text.insert(language_code.clone(), next_local_plain_text);
        if plain_text_conflict {
            conflict_slices.push("field");
        }

        let base_footnote = base_field
            .map(|value| normalize_editor_footnote_value(&value.footnote))
            .unwrap_or_default();
        let local_footnote = local_field
            .map(|value| normalize_editor_footnote_value(&value.footnote))
            .unwrap_or_default();
        let remote_footnote = remote_field
            .map(|value| normalize_editor_footnote_value(&value.footnote))
            .unwrap_or_default();
        let (next_remote_footnote, next_local_footnote, footnote_conflict) =
            merge_string_slice(&base_footnote, &local_footnote, &remote_footnote);
        remote_footnotes.insert(language_code.clone(), next_remote_footnote);
        local_footnotes.insert(language_code.clone(), next_local_footnote);
        if footnote_conflict {
            conflict_slices.push("footnote");
        }

        let base_image_caption = base_field
            .map(|value| normalize_editor_image_caption_value(&value.image_caption))
            .unwrap_or_default();
        let local_image_caption = local_field
            .map(|value| normalize_editor_image_caption_value(&value.image_caption))
            .unwrap_or_default();
        let remote_image_caption = remote_field
            .map(|value| normalize_editor_image_caption_value(&value.image_caption))
            .unwrap_or_default();
        let (next_remote_image_caption, next_local_image_caption, image_caption_conflict) =
            merge_string_slice(
                &base_image_caption,
                &local_image_caption,
                &remote_image_caption,
            );
        remote_image_captions.insert(language_code.clone(), next_remote_image_caption);
        local_image_captions.insert(language_code.clone(), next_local_image_caption);
        if image_caption_conflict {
            conflict_slices.push("image-caption");
        }

        let base_attribution = base_field
            .map(|value| value.attribution.clone())
            .unwrap_or_default();
        let local_attribution = local_field
            .map(|value| value.attribution.clone())
            .unwrap_or_default();
        let remote_attribution = remote_field
            .map(|value| value.attribution.clone())
            .unwrap_or_default();
        let (next_remote_attribution, next_local_attribution, attribution_conflict) =
            merge_string_slice(&base_attribution, &local_attribution, &remote_attribution);
        remote_attributions.insert(language_code.clone(), next_remote_attribution);
        local_attributions.insert(language_code.clone(), next_local_attribution);
        if attribution_conflict {
            conflict_slices.push("attribution");
        }

        let base_image = base_field.and_then(|value| value.image.clone());
        let local_image = local_field.and_then(|value| value.image.clone());
        let remote_image = remote_field.and_then(|value| value.image.clone());
        let (next_remote_image, next_local_image, image_conflict) =
            merge_optional_slice(base_image, local_image, remote_image);
        if image_conflict {
            if [next_remote_image.as_ref(), next_local_image.as_ref()]
                .into_iter()
                .flatten()
                .any(|image| image.kind != "url")
            {
                return Err("[project-conflict:uploaded_image] Both versions changed an uploaded file. The original edits are preserved.".into());
            }
            conflict_slices.push("image");
        }
        let (remote_timing, local_timing, timing_conflict) = merge_optional_slice(
            base_field.and_then(|field| field.timing),
            local_field.and_then(|field| field.timing),
            remote_field.and_then(|field| field.timing),
        );
        if timing_conflict {
            conflict_slices.push("timing");
        }
        timings.insert(language_code.clone(), (remote_timing, local_timing));
        remote_images.insert(language_code.clone(), next_remote_image);
        local_images.insert(language_code.clone(), next_local_image);

        let base_flags = base_field
            .map(|value| value.editor_flags.clone())
            .unwrap_or_default();
        let local_flags_value = local_field
            .map(|value| value.editor_flags.clone())
            .unwrap_or_default();
        let remote_flags_value = remote_field
            .map(|value| value.editor_flags.clone())
            .unwrap_or_default();
        let next_flags = merge_field_flags(&base_flags, &local_flags_value, &remote_flags_value);
        remote_flags.insert(language_code.clone(), next_flags.clone());
        local_flags.insert(language_code.clone(), next_flags);
    }

    let mut remote_value = remote_stage.value.clone();
    let mut local_value = remote_stage.value.clone();
    set_row_order_key(
        &mut remote_value,
        &merge_scalar_remote_wins_on_overlap(
            base_row.map(|row| row.structure.order_key.as_str()),
            Some(local_row.structure.order_key.as_str()),
            Some(remote_row.structure.order_key.as_str()),
        ),
    )?;
    set_row_order_key(
        &mut local_value,
        &merge_scalar_remote_wins_on_overlap(
            base_row.map(|row| row.structure.order_key.as_str()),
            Some(local_row.structure.order_key.as_str()),
            Some(remote_row.structure.order_key.as_str()),
        ),
    )?;
    let local_deleted = local_row.lifecycle.state == "deleted";
    let remote_deleted = remote_row.lifecycle.state == "deleted";
    let deletion = if local_deleted != remote_deleted
        && base_stage.as_ref().is_some_and(|base| {
            base.typed.lifecycle.state == "active"
                && &base.value
                    != if local_deleted {
                        &remote_stage.value
                    } else {
                        &local_stage.value
                    }
        }) {
        conflict_slices.push("deletion");
        Some(if local_deleted {
            "delete-local"
        } else {
            "delete-remote"
        })
    } else {
        None
    };
    let lifecycle_state = if deletion.is_some() {
        "active".to_string()
    } else {
        merge_lifecycle_state(
            base_row
                .map(|row| row.lifecycle.state.as_str())
                .unwrap_or("active"),
            &local_row.lifecycle.state,
            &remote_row.lifecycle.state,
        )
    };
    set_row_lifecycle_state(&mut remote_value, &lifecycle_state)?;
    set_row_lifecycle_state(&mut local_value, &lifecycle_state)?;
    let (remote_style, local_style, style_conflict) = merge_string_slice(
        &base_row.map(row_text_style).unwrap_or_default(),
        &row_text_style(local_row),
        &row_text_style(remote_row),
    );
    if style_conflict {
        conflict_slices.push("text_style");
    }
    if remote_row.text_style.is_some()
        || local_row.text_style.is_some()
        || base_row.is_some_and(|b| b.text_style.is_some())
    {
        remote_value["text_style"] = json!(remote_style);
        local_value["text_style"] = json!(local_style);
    }
    let merged_comments = merge_editor_comment_slices(
        base_stage.as_ref().map(|stage| &stage.value),
        &local_stage.value,
        &remote_stage.value,
    );
    set_row_editor_comments(&mut remote_value, &merged_comments)?;
    set_row_editor_comments(&mut local_value, &merged_comments)?;
    apply_plain_text_updates(&mut remote_value, &remote_plain_text)?;
    apply_plain_text_updates(&mut local_value, &local_plain_text)?;
    apply_footnote_updates(&mut remote_value, &remote_footnotes)?;
    apply_footnote_updates(&mut local_value, &local_footnotes)?;
    apply_image_caption_updates(&mut remote_value, &remote_image_captions)?;
    apply_image_caption_updates(&mut local_value, &local_image_captions)?;
    super::row_fields::apply_editor_attribution_updates(&mut remote_value, &remote_attributions)?;
    super::row_fields::apply_editor_attribution_updates(&mut local_value, &local_attributions)?;
    apply_image_updates(&mut remote_value, &remote_images)?;
    apply_image_updates(&mut local_value, &local_images)?;
    apply_field_state_updates(&mut remote_value, &remote_flags)?;
    apply_field_state_updates(&mut local_value, &local_flags)?;

    for (code, (remote, local)) in timings {
        set_timing(&mut remote_value, &code, remote)?;
        set_timing(&mut local_value, &code, local)?;
    }
    let imported_conflict = if conflict_slices.is_empty() {
        None
    } else {
        Some(PendingImportedEditorConflictEntry {
            row_path: path.to_string(),
            row_id: remote_row.row_id.clone(),
            conflict_kind: deletion.unwrap_or("text-conflict").to_string(),
            base_row: base_stage.map(|stage| stage.value),
            local_row: local_value.clone(),
        })
    };

    Ok(ResolvedRowGitConflictPlan {
        action: ResolvedEditorConflictAction::Write {
            text: serialize_json_with_trailing_newline(path, &remote_value)?,
        },
        imported_conflict,
    })
}

struct MergedEditorComments {
    comments: Vec<Value>,
    revision: u64,
}

fn row_editor_comment_values(row_value: &Value) -> Vec<Value> {
    row_value
        .get("editor_comments")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

fn row_editor_comments_revision(row_value: &Value) -> u64 {
    row_value
        .get("editor_comments_revision")
        .and_then(Value::as_u64)
        .unwrap_or(0)
}

fn editor_comment_id(comment: &Value) -> Option<&str> {
    comment
        .get("comment_id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn editor_comment_ids(comments: &[Value]) -> BTreeSet<String> {
    comments
        .iter()
        .filter_map(editor_comment_id)
        .map(str::to_string)
        .collect()
}

/// Merge the per-row editor comment lists: keep remote's comments in remote order
/// (dropping ones the local side deleted relative to base; an edited comment takes the
/// remote version, consistent with the scalar rule), then append local-only additions.
/// The result is symmetric, so either client resolving the same divergence lands on the
/// same list. The revision takes the larger counter and bumps once when both sides
/// changed comments, so a client that already cached its own pre-merge revision still
/// sees a newer value and refreshes.
fn merge_editor_comment_slices(
    base_value: Option<&Value>,
    local_value: &Value,
    remote_value: &Value,
) -> MergedEditorComments {
    let base_comments = base_value
        .map(row_editor_comment_values)
        .unwrap_or_default();
    let local_comments = row_editor_comment_values(local_value);
    let remote_comments = row_editor_comment_values(remote_value);
    let base_ids = editor_comment_ids(&base_comments);
    let local_ids = editor_comment_ids(&local_comments);
    let remote_ids = editor_comment_ids(&remote_comments);

    let mut merged = Vec::new();
    for comment in &remote_comments {
        if let Some(comment_id) = editor_comment_id(comment) {
            if base_ids.contains(comment_id) && !local_ids.contains(comment_id) {
                continue;
            }
        }
        merged.push(comment.clone());
    }
    for comment in &local_comments {
        let Some(comment_id) = editor_comment_id(comment) else {
            continue;
        };
        if !base_ids.contains(comment_id) && !remote_ids.contains(comment_id) {
            merged.push(comment.clone());
        }
    }

    let local_revision = row_editor_comments_revision(local_value);
    let remote_revision = row_editor_comments_revision(remote_value);
    let local_changed = local_comments != base_comments;
    let remote_changed = remote_comments != base_comments;
    let revision = local_revision.max(remote_revision)
        + u64::from(local_changed && remote_changed && local_comments != remote_comments);

    MergedEditorComments {
        comments: merged,
        revision,
    }
}

fn set_row_editor_comments(
    row_value: &mut Value,
    merged: &MergedEditorComments,
) -> Result<(), String> {
    let row_object = row_object_mut(row_value)?;
    row_object.insert(
        "editor_comments".to_string(),
        Value::Array(merged.comments.clone()),
    );
    row_object.insert(
        "editor_comments_revision".to_string(),
        json!(merged.revision),
    );
    Ok(())
}

fn merge_string_slice(base: &str, local: &str, remote: &str) -> (String, String, bool) {
    let local_changed = local != base;
    let remote_changed = remote != base;

    if !local_changed {
        return (remote.to_string(), remote.to_string(), false);
    }

    if !remote_changed || local == remote {
        return (local.to_string(), local.to_string(), false);
    }

    (remote.to_string(), local.to_string(), true)
}

pub(super) fn set_timing(
    row: &mut Value,
    code: &str,
    timing: Option<StoredSrtTiming>,
) -> Result<(), String> {
    let field = row_fields_object_mut(row)?
        .get_mut(code)
        .and_then(Value::as_object_mut)
        .ok_or("Missing subtitle field.")?;
    match timing {
        Some(value) => {
            field.insert("timing".into(), json!(value));
        }
        None => {
            field.remove("timing");
        }
    }
    Ok(())
}

fn merge_optional_slice<T: Clone + PartialEq>(
    base: Option<T>,
    local: Option<T>,
    remote: Option<T>,
) -> (Option<T>, Option<T>, bool) {
    if local == base || local == remote {
        return (remote.clone(), remote, false);
    }
    if remote == base {
        return (local.clone(), local, false);
    }
    (remote, local, true)
}

fn merge_field_flags(
    base: &StoredFieldEditorFlags,
    local: &StoredFieldEditorFlags,
    remote: &StoredFieldEditorFlags,
) -> StoredFieldEditorFlags {
    let local_touched_any =
        local.reviewed != base.reviewed || local.please_check != base.please_check;
    let remote_touched_any =
        remote.reviewed != base.reviewed || remote.please_check != base.please_check;

    if local_touched_any
        && remote_touched_any
        && (local.reviewed != remote.reviewed || local.please_check != remote.please_check)
    {
        return StoredFieldEditorFlags {
            reviewed: false,
            please_check: true,
        };
    }

    if local.reviewed != base.reviewed || local.please_check != base.please_check {
        return local.clone();
    }

    remote.clone()
}

fn merge_scalar_remote_wins_on_overlap(
    base: Option<&str>,
    local: Option<&str>,
    remote: Option<&str>,
) -> String {
    let base_value = base.unwrap_or_default();
    let local_value = local.unwrap_or_default();
    let remote_value = remote.unwrap_or_default();
    let local_changed = local_value != base_value;
    let remote_changed = remote_value != base_value;

    if !local_changed {
        return remote_value.to_string();
    }

    if !remote_changed || local_value == remote_value {
        return local_value.to_string();
    }

    remote_value.to_string()
}

fn merge_lifecycle_state(base: &str, local: &str, remote: &str) -> String {
    if local == remote {
        return local.to_string();
    }

    if local == "deleted" || remote == "deleted" {
        return "deleted".to_string();
    }

    if local == base {
        return remote.to_string();
    }

    if remote == base {
        return local.to_string();
    }

    remote.to_string()
}

fn apply_plain_text_updates(
    row_value: &mut Value,
    fields: &BTreeMap<String, String>,
) -> Result<(), String> {
    let fields_object = row_fields_object_mut(row_value)?;
    for (code, plain_text) in fields {
        let field_value = fields_object
            .entry(code.clone())
            .or_insert_with(|| json!({}));
        let field_object = field_value
            .as_object_mut()
            .ok_or_else(|| "A row field is not a JSON object.".to_string())?;
        ensure_editor_field_object_defaults(field_object)?;
        field_object.insert("value_kind".to_string(), Value::String("text".to_string()));
        field_object.insert("plain_text".to_string(), Value::String(plain_text.clone()));
        field_object.remove("html_preview");
    }
    Ok(())
}

fn apply_footnote_updates(
    row_value: &mut Value,
    footnotes: &BTreeMap<String, String>,
) -> Result<(), String> {
    let fields_object = row_fields_object_mut(row_value)?;
    for (code, footnote) in footnotes {
        let field_value = fields_object
            .entry(code.clone())
            .or_insert_with(|| json!({}));
        let field_object = field_value
            .as_object_mut()
            .ok_or_else(|| "A row field is not a JSON object.".to_string())?;
        ensure_editor_field_object_defaults(field_object)?;
        field_object.insert(
            "footnote".to_string(),
            Value::String(normalize_editor_footnote_value(footnote)),
        );
    }
    Ok(())
}

fn apply_image_caption_updates(
    row_value: &mut Value,
    image_captions: &BTreeMap<String, String>,
) -> Result<(), String> {
    let fields_object = row_fields_object_mut(row_value)?;
    for (code, image_caption) in image_captions {
        let field_value = fields_object
            .entry(code.clone())
            .or_insert_with(|| json!({}));
        let field_object = field_value
            .as_object_mut()
            .ok_or_else(|| "A row field is not a JSON object.".to_string())?;
        ensure_editor_field_object_defaults(field_object)?;
        field_object.insert(
            "image_caption".to_string(),
            Value::String(normalize_editor_image_caption_value(image_caption)),
        );
    }
    Ok(())
}

fn apply_image_updates(
    row_value: &mut Value,
    images: &BTreeMap<String, Option<StoredFieldImage>>,
) -> Result<(), String> {
    let fields_object = row_fields_object_mut(row_value)?;
    for (code, image) in images {
        let field_value = fields_object
            .entry(code.clone())
            .or_insert_with(|| json!({}));
        let field_object = field_value
            .as_object_mut()
            .ok_or_else(|| "A row field is not a JSON object.".to_string())?;
        ensure_editor_field_object_defaults(field_object)?;
        field_object.insert(
            "image".to_string(),
            serde_json::to_value(image)
                .map_err(|error| format!("Could not serialize the row image metadata: {error}"))?,
        );
    }
    Ok(())
}

fn apply_field_state_updates(
    row_value: &mut Value,
    field_states: &BTreeMap<String, StoredFieldEditorFlags>,
) -> Result<(), String> {
    let fields_object = row_fields_object_mut(row_value)?;
    for (code, flags) in field_states {
        let field_value = fields_object
            .entry(code.clone())
            .or_insert_with(|| json!({}));
        let field_object = field_value
            .as_object_mut()
            .ok_or_else(|| "A row field is not a JSON object.".to_string())?;
        ensure_editor_field_object_defaults(field_object)?;
        let editor_flags_object = field_object
            .get_mut("editor_flags")
            .and_then(Value::as_object_mut)
            .ok_or_else(|| "The row field editor flags are not a JSON object.".to_string())?;
        editor_flags_object.insert("reviewed".to_string(), Value::Bool(flags.reviewed));
        editor_flags_object.insert("please_check".to_string(), Value::Bool(flags.please_check));
        field_object.remove("html_preview");
    }
    Ok(())
}

fn set_row_order_key(row_value: &mut Value, order_key: &str) -> Result<(), String> {
    let row_object = row_object_mut(row_value)?;
    let structure_value = row_object
        .entry("structure".to_string())
        .or_insert_with(|| json!({}));
    let structure_object = structure_value
        .as_object_mut()
        .ok_or_else(|| "The row structure is not a JSON object.".to_string())?;
    structure_object.insert(
        "order_key".to_string(),
        Value::String(order_key.to_string()),
    );
    Ok(())
}

fn set_row_lifecycle_state(row_value: &mut Value, lifecycle_state: &str) -> Result<(), String> {
    let row_object = row_object_mut(row_value)?;
    let lifecycle_value = row_object
        .entry("lifecycle".to_string())
        .or_insert_with(|| json!({}));
    let lifecycle_object = lifecycle_value
        .as_object_mut()
        .ok_or_else(|| "The row lifecycle is not a JSON object.".to_string())?;
    lifecycle_object.insert(
        "state".to_string(),
        Value::String(lifecycle_state.to_string()),
    );
    Ok(())
}

// Only fixed schema names may enter telemetry. Do not return arbitrary JSON keys.
fn unsupported_row_category(
    base: Option<&Value>,
    local: &Value,
    remote: &Value,
) -> Result<Option<&'static str>, String> {
    let mut original = base.cloned().unwrap_or_default();
    let mut ours = local.clone();
    let mut theirs = remote.clone();
    for row in [&mut original, &mut ours, &mut theirs] {
        strip_supported_row_merge_keys(row)?;
    }
    if ours == original || ours == theirs {
        return Ok(None);
    }
    Ok(Some(
        [
            "fields",
            "origin",
            "structure",
            "status",
            "format_metadata",
            "format_state",
            "lifecycle",
            "guidance",
            "variants",
            "placeholders",
        ]
        .into_iter()
        .find(|key| ours.get(*key) != original.get(*key) && ours.get(*key) != theirs.get(*key))
        .unwrap_or("other"),
    ))
}

fn local_chapter_metadata_change_is_unsupported(
    base_value: Option<&Value>,
    local_value: &Value,
    remote_value: &Value,
) -> Result<bool, String> {
    let mut base_stripped = base_value.cloned().unwrap_or(Value::Null);
    let mut local_stripped = local_value.clone();
    let mut remote_stripped = remote_value.clone();
    strip_supported_chapter_merge_keys(&mut base_stripped)?;
    strip_supported_chapter_merge_keys(&mut local_stripped)?;
    strip_supported_chapter_merge_keys(&mut remote_stripped)?;
    Ok(local_stripped != base_stripped && local_stripped != remote_stripped)
}

/// The sorted top-level field names (never values) that block the supported chapter
/// merge: keys outside the supported merge set where the local stage differs from
/// both the base and the rebased remote stage.
fn unsupported_chapter_merge_field_names(
    base_value: Option<&Value>,
    local_value: &Value,
    remote_value: &Value,
) -> Result<String, String> {
    let mut base_stripped = base_value.cloned().unwrap_or(Value::Null);
    let mut local_stripped = local_value.clone();
    let mut remote_stripped = remote_value.clone();
    strip_supported_chapter_merge_keys(&mut base_stripped)?;
    strip_supported_chapter_merge_keys(&mut local_stripped)?;
    strip_supported_chapter_merge_keys(&mut remote_stripped)?;

    let Some(local_object) = local_stripped.as_object() else {
        return Ok("<non-object chapter metadata>".to_string());
    };
    let empty = serde_json::Map::new();
    let base_object = base_stripped.as_object().unwrap_or(&empty);
    let remote_object = remote_stripped.as_object().unwrap_or(&empty);

    let field_names: Vec<&str> = local_object
        .keys()
        .chain(base_object.keys())
        .chain(remote_object.keys())
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .filter(|key| {
            let local_field = local_object.get(*key);
            local_field != base_object.get(*key) && local_field != remote_object.get(*key)
        })
        .map(String::as_str)
        .collect();
    if field_names.is_empty() {
        return Ok("<mixed local and remote divergence>".to_string());
    }
    Ok(field_names.join(", "))
}

fn strip_supported_row_merge_keys(value: &mut Value) -> Result<(), String> {
    let Some(row_object) = value.as_object_mut() else {
        return Ok(());
    };

    // Editor comments merge semantically (union of additions, deletions honored), so a
    // local-only comment must not be treated as an unsupported change that blocks the merge.
    row_object.remove("text_style");
    row_object.remove("editor_comments");
    row_object.remove("editor_comments_revision");

    if let Some(structure_object) = row_object
        .get_mut("structure")
        .and_then(Value::as_object_mut)
    {
        structure_object.remove("order_key");
        if structure_object.is_empty() {
            row_object.remove("structure");
        }
    }

    if let Some(lifecycle_object) = row_object
        .get_mut("lifecycle")
        .and_then(Value::as_object_mut)
    {
        lifecycle_object.remove("state");
        if lifecycle_object.is_empty() {
            row_object.remove("lifecycle");
        }
    }

    if let Some(fields_object) = row_object.get_mut("fields").and_then(Value::as_object_mut) {
        let language_codes = fields_object.keys().cloned().collect::<Vec<_>>();
        for language_code in language_codes {
            let mut remove_language = false;
            if let Some(field_object) = fields_object
                .get_mut(&language_code)
                .and_then(Value::as_object_mut)
            {
                field_object.remove("plain_text");
                field_object.remove("footnote");
                field_object.remove("image_caption");
                field_object.remove("attribution");
                field_object.remove("timing");
                field_object.remove("image");
                field_object.remove("html_preview");
                field_object.remove("value_kind");
                if let Some(editor_flags_object) = field_object
                    .get_mut("editor_flags")
                    .and_then(Value::as_object_mut)
                {
                    editor_flags_object.remove("reviewed");
                    editor_flags_object.remove("please_check");
                    if editor_flags_object.is_empty() {
                        field_object.remove("editor_flags");
                    }
                }
                remove_language = field_object.is_empty();
            }
            if remove_language {
                fields_object.remove(&language_code);
            }
        }
        if fields_object.is_empty() {
            row_object.remove("fields");
        }
    }

    Ok(())
}

fn strip_supported_chapter_merge_keys(value: &mut Value) -> Result<(), String> {
    let Some(chapter_object) = value.as_object_mut() else {
        return Ok(());
    };

    chapter_object.remove("title");
    // Derived from the rows, not a user edit: never let a source_word_count-only local change be
    // treated as an unsupported conflict. The merged chapter drops it so it is recomputed on load.
    chapter_object.remove("source_word_count");

    if let Some(lifecycle_object) = chapter_object
        .get_mut("lifecycle")
        .and_then(Value::as_object_mut)
    {
        lifecycle_object.remove("state");
        if lifecycle_object.is_empty() {
            chapter_object.remove("lifecycle");
        }
    }

    if let Some(settings_object) = chapter_object
        .get_mut("settings")
        .and_then(Value::as_object_mut)
    {
        settings_object.remove("default_source_language");
        settings_object.remove("default_target_language");
        settings_object.remove("workflow_status");
        if let Some(linked_glossaries_object) = settings_object
            .get_mut("linked_glossaries")
            .and_then(Value::as_object_mut)
        {
            linked_glossaries_object.remove("glossary");
            if linked_glossaries_object.is_empty() {
                settings_object.remove("linked_glossaries");
            }
        }
        if settings_object.is_empty() {
            chapter_object.remove("settings");
        }
    }

    Ok(())
}

fn merge_optional_string_setting(
    chapter_value: &mut Value,
    path: &[&str],
    base: Option<&str>,
    local: Option<&str>,
    remote: Option<&str>,
) -> Result<(), String> {
    let next_value = merge_optional_scalar_remote_wins_on_overlap(base, local, remote);
    set_optional_json_string_field(chapter_value, path, next_value.as_deref())
}

fn merge_optional_glossary_setting(
    chapter_value: &mut Value,
    path: &[&str],
    base: Option<&StoredChapterGlossaryLink>,
    local: Option<&StoredChapterGlossaryLink>,
    remote: Option<&StoredChapterGlossaryLink>,
) -> Result<(), String> {
    let next_value = if !local_changed_optional_glossary(base, local) {
        remote.cloned()
    } else if !local_changed_optional_glossary(base, remote) || local == remote {
        local.cloned()
    } else {
        remote.cloned()
    };
    set_optional_json_value(
        chapter_value,
        path,
        next_value
            .map(serde_json::to_value)
            .transpose()
            .map_err(|error| {
                format!("Could not serialize the chapter glossary setting: {error}")
            })?,
    )
}

fn local_changed_optional_glossary(
    base: Option<&StoredChapterGlossaryLink>,
    candidate: Option<&StoredChapterGlossaryLink>,
) -> bool {
    base != candidate
}

fn merge_optional_scalar_remote_wins_on_overlap(
    base: Option<&str>,
    local: Option<&str>,
    remote: Option<&str>,
) -> Option<String> {
    let base_value = base.map(str::to_string);
    let local_value = local.map(str::to_string);
    let remote_value = remote.map(str::to_string);
    let local_changed = local_value != base_value;
    let remote_changed = remote_value != base_value;

    if !local_changed {
        return remote_value;
    }

    if !remote_changed || local_value == remote_value {
        return local_value;
    }

    remote_value
}

fn set_json_string_field(value: &mut Value, path: &[&str], next_value: &str) -> Result<(), String> {
    set_optional_json_string_field(value, path, Some(next_value))
}

fn set_optional_json_string_field(
    value: &mut Value,
    path: &[&str],
    next_value: Option<&str>,
) -> Result<(), String> {
    set_optional_json_value(
        value,
        path,
        next_value.map(|entry| Value::String(entry.to_string())),
    )
}

fn set_optional_json_value(
    value: &mut Value,
    path: &[&str],
    next_value: Option<Value>,
) -> Result<(), String> {
    if path.is_empty() {
        return Err("Could not update a JSON field: the path is empty.".to_string());
    }

    let (parent_path, final_key) = path.split_at(path.len() - 1);
    let final_key = final_key[0];
    let parent = ensure_json_object_path(value, parent_path)?;

    if let Some(next_value) = next_value {
        parent.insert(final_key.to_string(), next_value);
    } else {
        parent.remove(final_key);
    }

    cleanup_json_path(value, parent_path);
    Ok(())
}

fn ensure_json_object_path<'a>(
    value: &'a mut Value,
    path: &[&str],
) -> Result<&'a mut serde_json::Map<String, Value>, String> {
    let mut current = value;
    for segment in path {
        let object = current
            .as_object_mut()
            .ok_or_else(|| format!("The JSON value at '{}' is not an object.", segment))?;
        current = object
            .entry((*segment).to_string())
            .or_insert_with(|| json!({}));
    }

    current
        .as_object_mut()
        .ok_or_else(|| "The target JSON value is not an object.".to_string())
}

fn cleanup_json_path(value: &mut Value, path: &[&str]) {
    if path.is_empty() {
        return;
    }

    cleanup_json_path_inner(value, path, 0);
}

fn cleanup_json_path_inner(value: &mut Value, path: &[&str], index: usize) -> bool {
    let Some(object) = value.as_object_mut() else {
        return false;
    };
    let key = path[index];
    let should_remove = if index + 1 == path.len() {
        object
            .get(key)
            .and_then(Value::as_object)
            .map(|value| value.is_empty())
            .unwrap_or(false)
    } else {
        object
            .get_mut(key)
            .map(|child| cleanup_json_path_inner(child, path, index + 1))
            .unwrap_or(false)
    };

    if should_remove {
        object.remove(key);
    }

    object.is_empty()
}

fn parse_row_stage_with_value(
    path: &str,
    text: &str,
    stage_label: &str,
) -> Result<ParsedRowStage, String> {
    Ok(ParsedRowStage {
        typed: parse_row_stage(path, text, stage_label)?,
        value: parse_json_stage(path, text, stage_label)?,
    })
}

fn parse_row_stage(path: &str, text: &str, stage_label: &str) -> Result<StoredRowFile, String> {
    serde_json::from_str::<StoredRowFile>(text).map_err(|error| {
        format!("[project-conflict:row_stages] Could not parse the {stage_label} row stage for '{path}': {error}")
    })
}

fn parse_chapter_stage(
    path: &str,
    text: &str,
    stage_label: &str,
) -> Result<StoredChapterFile, String> {
    serde_json::from_str::<StoredChapterFile>(text).map_err(|error| {
        format!("[project-conflict:chapter_metadata] Could not parse the {stage_label} chapter stage for '{path}': {error}")
    })
}

fn parse_json_stage(path: &str, text: &str, stage_label: &str) -> Result<Value, String> {
    serde_json::from_str::<Value>(text).map_err(|error| {
        format!("Could not parse the {stage_label} JSON stage for '{path}': {error}")
    })
}

fn parse_project_json_stage(path: &str, text: &str, stage_label: &str) -> Result<Value, String> {
    let value = parse_json_stage(path, text, stage_label)?;
    validate_project_json_schema(path, &value, stage_label)?;
    Ok(value)
}

fn validate_project_json_schema(
    path: &str,
    value: &Value,
    stage_label: &str,
) -> Result<(), String> {
    let object = value.as_object().ok_or_else(|| {
        format!("Could not parse the {stage_label} project metadata stage for '{path}': expected a JSON object.")
    })?;
    if !object.get("title").is_some_and(Value::is_string) {
        return Err(format!(
            "Could not parse the {stage_label} project metadata stage for '{path}': 'title' must be a string."
        ));
    }
    Ok(())
}

fn serialize_json_with_trailing_newline(path: &str, value: &Value) -> Result<String, String> {
    let json = serde_json::to_string_pretty(value)
        .map_err(|error| format!("Could not serialize the resolved JSON for '{path}': {error}"))?;
    Ok(format!("{json}\n"))
}

fn union_keys(keys: Vec<String>) -> Vec<String> {
    let mut set = BTreeSet::new();
    for key in keys {
        let normalized_key = key.trim();
        if normalized_key.is_empty() {
            continue;
        }
        set.insert(normalized_key.to_string());
    }
    set.into_iter().collect()
}

fn current_unix_timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|value| value.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROW_PATH: &str = "chapters/a/rows/r.json";
    fn fixture(en: &str, vi: &str) -> Value {
        json!({"row_id":"r", "structure":{"order_key":"001"},"status":{"review_state":"unreviewed"},
            "origin":{"source_row_number":1}, "fields":{"en":{"plain_text":en},"vi":{"plain_text":vi}}})
    }

    fn resolve(
        base: &Value,
        remote: &Value,
        local: &Value,
    ) -> (Value, Option<PendingImportedEditorConflictEntry>) {
        let plan = resolve_row_git_conflict_from_stage_texts(
            ROW_PATH,
            Some(&base.to_string()),
            Some(&remote.to_string()),
            Some(&local.to_string()),
        )
        .unwrap();
        let ResolvedEditorConflictAction::Write { text } = plan.action else {
            panic!("expected a reviewable row")
        };
        (serde_json::from_str(&text).unwrap(), plan.imported_conflict)
    }

    #[test]
    fn url_replacement_and_removal_preserve_both_versions_and_independent_changes() {
        for remove in [false, true] {
            let mut base = fixture("base", "base");
            base["fields"]["vi"]["image"] = json!({"kind":"url","url":"https://example.test/base"});
            let mut remote = base.clone();
            remote["fields"]["vi"]["image"]["url"] = json!("https://example.test/server");
            let mut local = base.clone();
            local["fields"]["en"]["plain_text"] = json!("independent");
            local["fields"]["vi"]["image"] = if remove {
                Value::Null
            } else {
                json!({"kind":"url","url":"https://example.test/local"})
            };
            let (disk, pending) = resolve(&base, &remote, &local);
            let saved = pending.unwrap().local_row;
            assert_eq!(
                disk["fields"]["vi"]["image"],
                remote["fields"]["vi"]["image"]
            );
            assert_eq!(
                saved["fields"]["vi"]["image"],
                local["fields"]["vi"]["image"]
            );
            for row in [&disk, &saved] {
                assert_eq!(row["fields"]["en"]["plain_text"], "independent");
            }
            local["fields"]["vi"]["image"] = json!({"kind":"upload","path":"local.png"});
            assert!(
                matches!(resolve_row_git_conflict_from_stage_texts(ROW_PATH,Some(&base.to_string()),Some(&remote.to_string()),Some(&local.to_string())),Err(e) if e.contains("uploaded_image"))
            );
        }
    }

    #[test]
    fn clearing_a_timing_competes_with_a_change_and_style_choices_keep_both_values() {
        let mut base = fixture("base", "base");
        base["fields"]["en"]["timing"] = json!({"start_ms":100,"end_ms":1000});
        let mut local = base.clone();
        let mut remote = base.clone();
        local["fields"]["en"]
            .as_object_mut()
            .unwrap()
            .remove("timing");
        remote["fields"]["en"]["timing"]["end_ms"] = json!(2000);
        local["text_style"] = json!("heading1");
        remote["text_style"] = json!("heading2");
        let (disk, pending) = resolve(&base, &remote, &local);
        let saved = pending.unwrap().local_row;
        assert_eq!(disk["text_style"], "heading2");
        assert_eq!(saved["text_style"], "heading1");
        assert!(saved["fields"]["en"].get("timing").is_none());
        assert_eq!(disk["fields"]["en"]["timing"]["end_ms"], 2000);
        let (disk, pending) = resolve(&base, &base, &local);
        assert!(pending.is_none());
        assert_eq!(disk["text_style"], "heading1");
        assert!(disk["fields"]["en"].get("timing").is_none());
    }

    fn test_repo() -> PathBuf {
        let repo = std::env::temp_dir().join(format!("gtms-review-{}", uuid::Uuid::now_v7()));
        fs::create_dir_all(repo.join("chapters/a/rows")).unwrap();
        git_output(&repo, &["init", "-q"]).unwrap();
        fs::write(
            repo.join("chapters/a/chapter.json"),
            r#"{"chapter_id":"chapter","title":"Title"}"#,
        )
        .unwrap();
        repo
    }
    fn decision(language: &str, local: &Value, remote: &Value) -> EditorConflictResolutionInput {
        let token = |value: &Value| {
            shared::row_revision_token(&serde_json::from_value(value.clone()).unwrap()).unwrap()
        };
        serde_json::from_value(json!({"languageCode":language,"imported":true,
            "localRevision":token(local),"remoteRevision":token(remote)}))
        .unwrap()
    }
    fn review(
        repo: &Path,
        remote: &Value,
        updated: &mut Value,
        choice: Option<&EditorConflictResolutionInput>,
    ) -> Result<Option<ReviewUpdate>, String> {
        prepare_review_update(
            repo,
            "chapter",
            ROW_PATH,
            &serde_json::from_value(remote.clone()).unwrap(),
            updated,
            choice,
        )
    }

    #[test]
    fn resolving_one_language_survives_reopen_and_rejects_ordinary_and_stale_writes() {
        let repo = test_repo();
        let (disk, pending) = resolve(
            &fixture("a", "b"),
            &fixture("remote", "theirs"),
            &fixture("local", "mine"),
        );
        let pending = pending.unwrap();
        let choice = decision("en", &pending.local_row, &disk);
        persist_imported_editor_conflict_entries(&repo, vec![pending], None).unwrap();
        let mut first = disk.clone();
        first["fields"]["en"]["plain_text"] = json!("chosen");
        assert!(review(&repo, &disk, &mut first, None).is_err());
        let write = PreparedRowFileWrite {
            path: repo.join(ROW_PATH),
            relative_path: ROW_PATH.replace('/', "\\"),
            original_text: None,
            updated_text: String::new(),
        };
        assert!(shared::ensure_writes_not_in_review(&repo, &[write]).is_err());
        let shortcut: ClearImportedEditorConflictInput = serde_json::from_value(json!({
            "installationId":7,"repoName":"test","chapterId":"chapter","rowId":"r",
            "localRevision":choice.local_revision,"remoteRevision":choice.remote_revision,
        }))
        .unwrap();
        assert!(clear_imported_editor_conflict_entry(
            &repo,
            &shortcut,
            &serde_json::from_value(disk.clone()).unwrap()
        )
        .is_err());
        let mut unrelated = first.clone();
        unrelated["fields"]["vi"]["plain_text"] = json!("unexpected");
        assert!(review(&repo, &disk, &mut unrelated, Some(&choice)).is_err());
        let update = review(&repo, &disk, &mut first, Some(&choice))
            .unwrap()
            .unwrap();
        assert_eq!(
            read_imported_editor_conflict_entries(&repo).unwrap()[0].local_row["fields"]["en"]
                ["plain_text"],
            "local"
        );
        update.save(&repo).unwrap();
        let entries = read_imported_editor_conflict_entries(&repo).unwrap();
        let remaining = &entries[0].local_row;
        assert_eq!(remaining["fields"]["en"]["plain_text"], "chosen");
        assert_eq!(remaining["fields"]["vi"]["plain_text"], "mine");
        assert_eq!(
            entries[0].base_row.as_ref().unwrap()["fields"]["vi"]["plain_text"],
            "b"
        );
        assert!(review(&repo, &first, &mut first.clone(), Some(&choice)).is_err());
        let second = decision("vi", remaining, &first);
        review(&repo, &first, &mut first.clone(), Some(&second))
            .unwrap()
            .unwrap()
            .save(&repo)
            .unwrap();
        assert!(!repo_has_imported_editor_conflicts(&repo).unwrap());
        fs::remove_dir_all(repo).unwrap();
    }

    #[test]
    fn interruption_between_resolution_commit_and_journal_cleanup_replays_only_committed_decisions()
    {
        let repo = test_repo();
        let (disk, pending) = resolve(
            &fixture("a", "b"),
            &fixture("remote", "theirs"),
            &fixture("local", "mine"),
        );
        let pending = pending.unwrap();
        let choice = decision("en", &pending.local_row, &disk);
        let commit = || {
            git_output(&repo, &["add", "chapters"]).unwrap();
            git_output(
                &repo,
                &[
                    "-c",
                    "user.name=Test",
                    "-c",
                    "user.email=test@example.invalid",
                    "-c",
                    "commit.gpgsign=false",
                    "commit",
                    "-qm",
                    "row",
                ],
            )
            .unwrap();
        };
        fs::write(repo.join(ROW_PATH), disk.to_string()).unwrap();
        commit();
        persist_imported_editor_conflict_entries(&repo, vec![pending], None).unwrap();
        let mut chosen = disk.clone();
        chosen["fields"]["en"]["plain_text"] = json!("final");
        let update = review(&repo, &disk, &mut chosen, Some(&choice))
            .unwrap()
            .unwrap();
        update
            .stage(
                &repo,
                ROW_PATH,
                &serde_json::from_value(chosen.clone()).unwrap(),
            )
            .unwrap();
        fs::write(repo.join(ROW_PATH), chosen.to_string()).unwrap();
        assert_eq!(
            read_imported_editor_conflict_entries(&repo).unwrap()[0].local_row["fields"]["en"]
                ["plain_text"],
            "local"
        );
        commit();
        let entries = read_imported_editor_conflict_entries(&repo).unwrap();
        assert_eq!(entries[0].local_row["fields"]["en"]["plain_text"], "final");
        assert_eq!(entries[0].local_row["fields"]["vi"]["plain_text"], "mine");
        fs::remove_dir_all(repo).unwrap();
    }

    #[test]
    fn live_review_preserves_other_language_drafts_before_returning_success() {
        let repo = test_repo();
        let disk = fixture("remote", "theirs");
        let mut choice = decision("en", &disk, &disk);
        choice.imported = false;
        choice.remaining.insert("vi".into(),serde_json::from_value(json!({
            "text":"mine","footnote":"note","imageCaption":"","attribution":"credit",
            "timing":{"startMs":1,"endMs":500},"image":{"kind":"url","url":"https://example.test"}
        })).unwrap());
        let mut saved = fixture("chosen", "theirs");
        let _update = review(&repo, &disk, &mut saved, Some(&choice))
            .unwrap()
            .unwrap();
        let local = &read_imported_editor_conflict_entries(&repo).unwrap()[0].local_row;
        assert_eq!(local["fields"]["vi"]["timing"]["end_ms"], 500);
        assert_eq!(local["fields"]["vi"]["attribution"], "credit");
        assert_eq!(local["fields"]["en"]["plain_text"], "chosen");
        fs::remove_dir_all(repo).unwrap();
    }

    #[test]
    fn deletion_waits_until_the_last_language_has_been_reviewed() {
        let repo = test_repo();
        let mut deleted = fixture("remote", "theirs");
        deleted["lifecycle"] = json!({"state":"deleted"});
        let (disk, pending) = resolve(&fixture("a", "b"), &deleted, &fixture("local", "mine"));
        let pending = pending.unwrap();
        let mut choice = decision("en", &pending.local_row, &disk);
        persist_imported_editor_conflict_entries(&repo, vec![pending], None).unwrap();
        choice.delete_row = Some(true);
        assert!(review(&repo, &disk, &mut disk.clone(), Some(&choice)).is_err());
        choice.delete_row = None;
        review(&repo, &disk, &mut disk.clone(), Some(&choice))
            .unwrap()
            .unwrap()
            .save(&repo)
            .unwrap();
        let saved = read_imported_editor_conflict_entries(&repo).unwrap();
        assert_eq!(saved[0].conflict_kind, "delete-remote");
        let mut last = decision("vi", &saved[0].local_row, &disk);
        last.delete_row = Some(true);
        let mut result = disk.clone();
        result["fields"]["vi"]["plain_text"] = json!("mine");
        review(&repo, &disk, &mut result, Some(&last))
            .unwrap()
            .unwrap()
            .save(&repo)
            .unwrap();
        assert_eq!(result["lifecycle"]["state"], "deleted");
        assert_eq!(result["fields"]["en"]["plain_text"], "remote");
        assert_eq!(result["fields"]["vi"]["plain_text"], "mine");
        fs::remove_dir_all(repo).unwrap();
    }

    #[test]
    fn deleting_requires_an_explicit_choice_and_keeps_the_edited_text_recoverable() {
        let repo = test_repo();
        let mut deleted = fixture("original", "b");
        deleted["lifecycle"] = json!({"state":"deleted"});
        let (disk, entry) = resolve(&fixture("original", "b"), &deleted, &fixture("edit", "b"));
        let entry = entry.unwrap();
        let mut choice = decision("en", &entry.local_row, &disk);
        persist_imported_editor_conflict_entries(&repo, vec![entry], None).unwrap();
        let mut saved = disk.clone();
        assert!(review(&repo, &disk, &mut saved, Some(&choice)).is_err());
        choice.delete_row = Some(true);
        review(&repo, &disk, &mut saved, Some(&choice))
            .unwrap()
            .unwrap()
            .save(&repo)
            .unwrap();
        assert_eq!(saved["lifecycle"]["state"], "deleted");
        assert_eq!(saved["fields"]["en"]["plain_text"], "edit");
        assert!(!repo_has_imported_editor_conflicts(&repo).unwrap());
        fs::remove_dir_all(repo).unwrap();
    }

    #[test]
    fn failed_atomic_replacement_does_not_unlink_the_existing_destination() {
        let repo = test_repo();
        let path = repo.join("saved");
        fs::create_dir(&path).unwrap();
        fs::write(path.join("prior"), "untouched").unwrap();
        let (_, entry) = resolve(&fixture("a", "b"), &fixture("r", "b"), &fixture("l", "b"));
        persist_imported_editor_conflict_entries(&repo, vec![entry.unwrap()], None).unwrap();
        let journal = read_imported_editor_conflict_journal(&repo).unwrap();
        assert!(write_journal_atomic(&path, &journal)
            .unwrap_err()
            .contains("journal_write"));
        assert_eq!(fs::read_to_string(path.join("prior")).unwrap(), "untouched");
        assert!(fs::read_dir(&repo)
            .unwrap()
            .flatten()
            .all(|e| !e.file_name().to_string_lossy().contains(".tmp-")));
        fs::remove_dir_all(repo).unwrap();
    }

    #[test]
    fn row_conflicts_keep_remote_on_disk_and_local_in_journal_for_same_language_text() {
        let plan = resolve_row_git_conflict_from_stage_texts(
            "chapters/ch-1/rows/row-1.json",
            Some(
                r#"{
  "row_id": "row-1",
  "structure": { "order_key": "001" },
  "status": { "review_state": "unreviewed" },
  "origin": { "source_row_number": 1 },
  "fields": {
    "en": { "plain_text": "hello", "editor_flags": { "reviewed": false, "please_check": false } }
  }
}"#,
            ),
            Some(
                r#"{
  "row_id": "row-1",
  "structure": { "order_key": "001" },
  "status": { "review_state": "unreviewed" },
  "origin": { "source_row_number": 1 },
  "fields": {
    "en": { "plain_text": "remote", "editor_flags": { "reviewed": false, "please_check": false } }
  }
}"#,
            ),
            Some(
                r#"{
  "row_id": "row-1",
  "structure": { "order_key": "001" },
  "status": { "review_state": "unreviewed" },
  "origin": { "source_row_number": 1 },
  "fields": {
    "en": { "plain_text": "local", "editor_flags": { "reviewed": false, "please_check": false } }
  }
}"#,
            ),
        )
        .expect("plan should resolve");

        let imported = plan
            .imported_conflict
            .expect("same-language text conflict should be imported");
        let local_row: StoredRowFile =
            serde_json::from_value(imported.local_row).expect("journal row should parse");

        match plan.action {
            ResolvedEditorConflictAction::Write { text } => {
                let remote_row: StoredRowFile =
                    serde_json::from_str(&text).expect("resolved remote row should parse");
                assert_eq!(
                    row_plain_text_map(&remote_row)
                        .get("en")
                        .map(String::as_str),
                    Some("remote")
                );
                assert_eq!(
                    row_plain_text_map(&local_row).get("en").map(String::as_str),
                    Some("local")
                );
            }
            ResolvedEditorConflictAction::Delete => panic!("row should not delete"),
        }
    }

    #[test]
    fn row_conflicts_resolve_marker_disagreements_to_safer_flags() {
        let plan = resolve_row_git_conflict_from_stage_texts(
            "chapters/ch-1/rows/row-1.json",
            Some(
                r#"{
  "row_id": "row-1",
  "structure": { "order_key": "001" },
  "status": { "review_state": "unreviewed" },
  "origin": { "source_row_number": 1 },
  "fields": {
    "en": {
      "plain_text": "hello",
      "editor_flags": { "reviewed": true, "please_check": false }
    }
  }
}"#,
            ),
            Some(
                r#"{
  "row_id": "row-1",
  "structure": { "order_key": "001" },
  "status": { "review_state": "unreviewed" },
  "origin": { "source_row_number": 1 },
  "fields": {
    "en": {
      "plain_text": "hello",
      "editor_flags": { "reviewed": true, "please_check": true }
    }
  }
}"#,
            ),
            Some(
                r#"{
  "row_id": "row-1",
  "structure": { "order_key": "001" },
  "status": { "review_state": "unreviewed" },
  "origin": { "source_row_number": 1 },
  "fields": {
    "en": {
      "plain_text": "hello",
      "editor_flags": { "reviewed": false, "please_check": false }
    }
  }
}"#,
            ),
        )
        .expect("plan should resolve");

        match plan.action {
            ResolvedEditorConflictAction::Write { text } => {
                let remote_row: StoredRowFile =
                    serde_json::from_str(&text).expect("resolved row should parse");
                let flags = &remote_row
                    .fields
                    .get("en")
                    .expect("language should exist")
                    .editor_flags;
                assert!(!flags.reviewed);
                assert!(flags.please_check);
            }
            ResolvedEditorConflictAction::Delete => panic!("row should not delete"),
        }
        assert!(plan.imported_conflict.is_none());
    }

    fn comment(comment_id: &str, body: &str) -> Value {
        json!({
          "comment_id": comment_id,
          "author_login": "octocat",
          "author_name": "The Octocat",
          "body": body,
          "created_at": "2026-06-10T09:00:00Z"
        })
    }

    fn row_json_with_comments(plain_text: &str, revision: u64, comments: &[Value]) -> String {
        json!({
          "row_id": "row-1",
          "structure": { "order_key": "001" },
          "status": { "review_state": "unreviewed" },
          "origin": { "source_row_number": 1 },
          "editor_comments_revision": revision,
          "editor_comments": comments,
          "fields": {
            "en": { "plain_text": plain_text, "editor_flags": { "reviewed": false, "please_check": false } }
          }
        })
        .to_string()
    }

    #[test]
    fn row_conflicts_allow_save_defaults_on_rows_without_attributions() {
        let base = row_json_with_comments("original", 0, &[]);
        let remote = row_json_with_comments("remote edit", 0, &[]);
        let row: StoredRowFile = serde_json::from_str(&base).unwrap();
        let mut local: Value = serde_json::from_str(&base).unwrap();
        apply_editor_plain_text_updates(
            &mut local,
            &BTreeMap::from([("en".to_string(), "local edit".to_string())]),
        )
        .unwrap();
        // An ordinary save writes a default empty attribution even on non-quote rows.
        super::super::row_fields::apply_editor_attribution_updates(
            &mut local,
            &row_attribution_map(&row),
        )
        .unwrap();
        assert_eq!(local["fields"]["en"]["attribution"], "");

        let plan = resolve_row_git_conflict_from_stage_texts(
            "chapters/ch-1/rows/row-1.json",
            Some(&base),
            Some(&remote),
            Some(&local.to_string()),
        )
        .expect("the competing edits should reach the editor");
        let ResolvedEditorConflictAction::Write { text } = plan.action else {
            panic!("row should not be deleted");
        };
        let saved: Value = serde_json::from_str(&text).unwrap();
        let pending = plan.imported_conflict.unwrap();
        assert_eq!(saved["fields"]["en"]["plain_text"], "remote edit");
        assert_eq!(
            pending.local_row["fields"]["en"]["plain_text"],
            "local edit"
        );
        assert_eq!(
            pending.base_row.unwrap()["fields"]["en"]["plain_text"],
            "original"
        );
    }

    #[test]
    fn row_conflicts_still_reject_unknown_local_metadata_alongside_attribution() {
        let base = json!({"fields": {"en": {"plain_text": "base"}}});
        let remote = json!({"fields": {"en": {"plain_text": "remote"}}});
        let local = json!({"fields": {"en": {
            "plain_text": "local", "attribution": "", "unknown_metadata": true
        }}});
        assert_eq!(
            unsupported_row_category(Some(&base), &local, &remote).unwrap(),
            Some("fields")
        );
    }

    #[test]
    fn row_conflicts_merge_attributions_and_preserve_competing_values() {
        let quote = |text: &str, attribution: &str| {
            let mut row: Value =
                serde_json::from_str(&row_json_with_comments(text, 0, &[])).unwrap();
            row["text_style"] = json!("quote");
            row["fields"]["en"]["attribution"] = json!(attribution);
            row.to_string()
        };
        let base = quote("body", "original");
        let local = quote("body", "local");
        for remote_attribution in ["original", "remote"] {
            let plan = resolve_row_git_conflict_from_stage_texts(
                "chapters/ch-1/rows/row-1.json",
                Some(&base),
                Some(&quote("updated body", remote_attribution)),
                Some(&local),
            )
            .unwrap();
            let ResolvedEditorConflictAction::Write { text } = plan.action else {
                panic!("row should not be deleted");
            };
            let saved: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(saved["fields"]["en"]["plain_text"], "updated body");
            if remote_attribution == "original" {
                assert_eq!(saved["fields"]["en"]["attribution"], "local");
                assert!(plan.imported_conflict.is_none());
            } else {
                assert_eq!(saved["fields"]["en"]["attribution"], "remote");
                let pending = plan.imported_conflict.unwrap();
                assert_eq!(pending.local_row["fields"]["en"]["attribution"], "local");
                assert_eq!(
                    pending.local_row["fields"]["en"]["plain_text"],
                    "updated body"
                );
            }
        }
    }

    #[test]
    fn row_conflicts_merge_local_comment_with_remote_text_edit() {
        // Regression for the previous behavior: a local-only comment on a row the remote
        // also edited tripped "unsupported local-only changes" and aborted the resolution.
        let plan = resolve_row_git_conflict_from_stage_texts(
            "chapters/ch-1/rows/row-1.json",
            Some(&row_json_with_comments("hello", 0, &[])),
            Some(&row_json_with_comments("remote edit", 0, &[])),
            Some(&row_json_with_comments(
                "hello",
                1,
                &[comment("c-1", "Check this")],
            )),
        )
        .expect("comment + text divergence should resolve");

        assert!(plan.imported_conflict.is_none());
        match plan.action {
            ResolvedEditorConflictAction::Write { text } => {
                let merged: Value = serde_json::from_str(&text).expect("merged row should parse");
                assert_eq!(merged["fields"]["en"]["plain_text"], json!("remote edit"));
                assert_eq!(merged["editor_comments"][0]["comment_id"], json!("c-1"));
                assert_eq!(merged["editor_comments_revision"], json!(1));
            }
            ResolvedEditorConflictAction::Delete => panic!("row should not delete"),
        }
    }

    #[test]
    fn row_conflicts_honor_local_comment_deletion() {
        let base_comments = [comment("c-1", "Old note")];
        let plan = resolve_row_git_conflict_from_stage_texts(
            "chapters/ch-1/rows/row-1.json",
            Some(&row_json_with_comments("hello", 1, &base_comments)),
            Some(&row_json_with_comments("remote edit", 1, &base_comments)),
            Some(&row_json_with_comments("hello", 2, &[])),
        )
        .expect("comment deletion should resolve");

        match plan.action {
            ResolvedEditorConflictAction::Write { text } => {
                let merged: Value = serde_json::from_str(&text).expect("merged row should parse");
                assert_eq!(merged["editor_comments"], json!([]));
                assert_eq!(merged["editor_comments_revision"], json!(2));
            }
            ResolvedEditorConflictAction::Delete => panic!("row should not delete"),
        }
    }

    #[test]
    fn row_conflicts_union_concurrent_comment_additions_and_bump_revision() {
        let plan = resolve_row_git_conflict_from_stage_texts(
            "chapters/ch-1/rows/row-1.json",
            Some(&row_json_with_comments("hello", 3, &[])),
            Some(&row_json_with_comments(
                "hello",
                4,
                &[comment("c-remote", "From remote")],
            )),
            Some(&row_json_with_comments(
                "hello",
                4,
                &[comment("c-local", "From local")],
            )),
        )
        .expect("concurrent comment additions should resolve");

        match plan.action {
            ResolvedEditorConflictAction::Write { text } => {
                let merged: Value = serde_json::from_str(&text).expect("merged row should parse");
                let ids = merged["editor_comments"]
                    .as_array()
                    .expect("comments should be an array")
                    .iter()
                    .map(|entry| entry["comment_id"].as_str().unwrap_or_default().to_string())
                    .collect::<Vec<_>>();
                assert_eq!(ids, vec!["c-remote".to_string(), "c-local".to_string()]);
                assert_eq!(merged["editor_comments_revision"], json!(5));
            }
            ResolvedEditorConflictAction::Delete => panic!("row should not delete"),
        }
    }

    #[test]
    fn chapter_conflicts_keep_remote_title_on_overlap() {
        let merged = resolve_chapter_json_git_conflict_from_stage_texts(
            "chapters/ch-1/chapter.json",
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Base",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": []
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Remote",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": []
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Local",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": []
}"#,
            ),
        )
        .expect("chapter should resolve");
        let merged_value: Value =
            serde_json::from_str(&merged).expect("merged chapter should parse");
        assert_eq!(merged_value["title"], json!("Remote"));
    }

    #[test]
    fn chapter_conflicts_take_remote_workflow_status_when_remote_changed() {
        // Regression: a remote publish-status change over an older local "none" (or absent) status
        // must auto-resolve instead of refusing with "unsupported local-only changes".
        let merged = resolve_chapter_json_git_conflict_from_stage_texts(
            "chapters/ch-1/chapter.json",
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": []
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "publish" }
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "none" }
}"#,
            ),
        )
        .expect("workflow_status conflict should resolve");
        let merged_value: Value =
            serde_json::from_str(&merged).expect("merged chapter should parse");
        assert_eq!(
            merged_value["settings"]["workflow_status"],
            json!("publish")
        );
    }

    #[test]
    fn chapter_conflicts_keep_local_workflow_status_when_local_only_changed() {
        // A local-only publish edit must be preserved, not overwritten by the unchanged remote.
        let merged = resolve_chapter_json_git_conflict_from_stage_texts(
            "chapters/ch-1/chapter.json",
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "none" }
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "none" }
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "publish" }
}"#,
            ),
        )
        .expect("workflow_status conflict should resolve");
        let merged_value: Value =
            serde_json::from_str(&merged).expect("merged chapter should parse");
        assert_eq!(
            merged_value["settings"]["workflow_status"],
            json!("publish")
        );
    }

    #[test]
    fn chapter_conflicts_keep_remote_workflow_status_on_overlap() {
        // Both sides moved the status from the base: remote wins (consistent with title/lifecycle).
        let merged = resolve_chapter_json_git_conflict_from_stage_texts(
            "chapters/ch-1/chapter.json",
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "none" }
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "publish" }
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "translating" }
}"#,
            ),
        )
        .expect("workflow_status conflict should resolve");
        let merged_value: Value =
            serde_json::from_str(&merged).expect("merged chapter should parse");
        assert_eq!(
            merged_value["settings"]["workflow_status"],
            json!("publish")
        );
    }

    #[test]
    fn chapter_conflicts_drop_cached_source_word_count_for_recompute() {
        // source_word_count is derived data: a divergence in it must never block the merge, and the
        // merged chapter must omit it so the next editor load recomputes it from the merged rows.
        let merged = resolve_chapter_json_git_conflict_from_stage_texts(
            "chapters/ch-1/chapter.json",
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "none" },
  "source_word_count": 100
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "none" },
  "source_word_count": 200
}"#,
            ),
            Some(
                r#"{
  "chapter_id": "chapter-1",
  "title": "Chapter",
  "lifecycle": { "state": "active" },
  "languages": [],
  "source_files": [],
  "settings": { "workflow_status": "none" },
  "source_word_count": 150
}"#,
            ),
        )
        .expect("source_word_count divergence should resolve, not block");
        let merged_value: Value =
            serde_json::from_str(&merged).expect("merged chapter should parse");
        assert!(
            merged_value.get("source_word_count").is_none(),
            "merged chapter should drop the cached source_word_count so it is recomputed"
        );
    }

    #[test]
    fn project_add_add_conflicts_union_unambiguous_fields() {
        let merged = resolve_project_json_git_conflict_from_stage_texts(
            "project.json",
            None,
            Some(r#"{"title":"Destination","remote_metadata":{"created":true}}"#),
            Some(r#"{"title":"Destination","local_metadata":{"transfer":true}}"#),
        )
        .expect("matching project initialization should resolve");
        let merged_value: Value =
            serde_json::from_str(&merged).expect("merged project metadata should parse");

        assert_eq!(merged_value["title"], json!("Destination"));
        assert_eq!(merged_value["remote_metadata"], json!({ "created": true }));
        assert_eq!(merged_value["local_metadata"], json!({ "transfer": true }));
    }

    #[test]
    fn project_conflicts_preserve_independent_three_way_changes() {
        let merged = resolve_project_json_git_conflict_from_stage_texts(
            "project.json",
            Some(r#"{"title":"Base","local_setting":"old","remote_setting":"old"}"#),
            Some(r#"{"title":"Base","local_setting":"old","remote_setting":"new"}"#),
            Some(r#"{"title":"Local title","local_setting":"new","remote_setting":"old"}"#),
        )
        .expect("independent project metadata edits should resolve");
        let merged_value: Value =
            serde_json::from_str(&merged).expect("merged project metadata should parse");

        assert_eq!(merged_value["title"], json!("Local title"));
        assert_eq!(merged_value["local_setting"], json!("new"));
        assert_eq!(merged_value["remote_setting"], json!("new"));
    }

    #[test]
    fn project_conflicts_reject_divergent_title_changes_without_leaking_values() {
        let error = resolve_project_json_git_conflict_from_stage_texts(
            "project.json",
            Some(r#"{"title":"Base"}"#),
            Some(r#"{"title":"Remote secret title"}"#),
            Some(r#"{"title":"Local secret title"}"#),
        )
        .expect_err("divergent project titles are ambiguous");

        assert!(error.contains("fields: title"), "unexpected error: {error}");
        assert!(
            !error.contains("secret title"),
            "error must not leak project metadata values: {error}"
        );
    }

    #[test]
    fn project_conflicts_reject_missing_or_invalid_required_stages() {
        let missing_stage_error = resolve_project_json_git_conflict_from_stage_texts(
            "project.json",
            Some(r#"{"title":"Base"}"#),
            None,
            Some(r#"{"title":"Local"}"#),
        )
        .expect_err("project deletion conflicts should not resolve");
        assert!(missing_stage_error.contains("remote stage is missing"));

        let invalid_schema_error = resolve_project_json_git_conflict_from_stage_texts(
            "project.json",
            None,
            Some(r#"{"title":"Destination"}"#),
            Some(r#"{"title":42}"#),
        )
        .expect_err("invalid project metadata should not resolve");
        assert!(invalid_schema_error.contains("'title' must be a string"));
    }

    #[test]
    fn unsupported_chapter_conflicts_name_the_offending_fields() {
        // The refusal must say WHICH fields blocked the merge (names only, no values),
        // so a telemetry report of this error is diagnosable without the repo.
        let error = resolve_chapter_json_git_conflict_from_stage_texts(
            "chapters/ch-1/chapter.json",
            Some(r#"{ "chapter_id": "chapter-1", "title": "Chapter", "languages": [] }"#),
            Some(r#"{ "chapter_id": "chapter-1", "title": "Chapter", "languages": [] }"#),
            Some(
                r#"{ "chapter_id": "chapter-1", "title": "Chapter", "languages": ["vi"], "custom_field": 1 }"#,
            ),
        )
        .expect_err("local-only changes outside the supported merge set should refuse");
        assert!(
            error.contains("unsupported local-only changes"),
            "unexpected error: {error}"
        );
        assert!(
            error.contains("custom_field") && error.contains("languages"),
            "error should name the offending fields: {error}"
        );
        assert!(
            !error.contains("\"vi\""),
            "error must not leak field values: {error}"
        );
    }
}
