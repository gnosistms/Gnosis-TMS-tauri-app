use super::images::remove_uploaded_asset_from_disk;
#[cfg(test)]
use super::shared::row_revision_token;
use super::*;

pub(crate) fn insert_gtms_editor_row_sync(
    app: &AppHandle,
    input: InsertEditorRowInput,
    insert_before: bool,
) -> Result<InsertEditorRowResponse, String> {
    let repo_path = resolve_project_git_repo_path(
        app,
        input.installation_id,
        input.project_id.as_deref(),
        Some(&input.repo_name),
    )?;
    ensure_repo_exists(&repo_path, "The local project repo is not available yet.")?;
    ensure_valid_git_repo(&repo_path, "The local project repo is missing or invalid.")?;
    let chapter_path =
        find_chapter_path_by_id(app, &repo_path.join("chapters"), &input.chapter_id)?;
    let chapter_json_path = chapter_path.join("chapter.json");
    let chapter_file: StoredChapterFile = read_json_file(&chapter_json_path, "chapter.json")?;
    let languages = sanitize_chapter_languages(&chapter_file.languages);
    let rows = load_editor_rows(&chapter_path.join("rows"))?;
    let anchor_index = rows
        .iter()
        .position(|row| row.row_id == input.row_id)
        .ok_or_else(|| format!("Could not find row '{}' in this file.", input.row_id))?;
    let (previous, next) = if insert_before {
        (
            anchor_index
                .checked_sub(1)
                .and_then(|index| rows.get(index)),
            rows.get(anchor_index),
        )
    } else {
        (rows.get(anchor_index), rows.get(anchor_index + 1))
    };
    let order_key = allocate_order_key_between(
        previous.map(|row| row.structure.order_key.as_str()),
        next.map(|row| row.structure.order_key.as_str()),
    )?;
    // SRT chapters give every row base timing so the chapter stays exportable as
    // SRT. Fitted to the neighbor gap; an impossible fit is created anyway and
    // surfaces in the editor as a timing error.
    let srt_timing = if chapter_has_srt_source(&chapter_file) {
        let source_language_code = languages
            .iter()
            .find(|language| language.role == "source")
            .map(|language| language.code.as_str());
        Some(inserted_row_srt_timing(
            previous.and_then(|row| row_effective_srt_timing(row, source_language_code)),
            next.and_then(|row| row_effective_srt_timing(row, source_language_code)),
        ))
    } else {
        None
    };
    let row_id = uuid::Uuid::now_v7().to_string();
    let row_file =
        create_inserted_row_file(&row_id, &order_key, &chapter_file, &languages, srt_timing);
    let row_json_path = chapter_path.join("rows").join(format!("{row_id}.json"));
    let relative_row_json = repo_relative_path(&repo_path, &row_json_path)?;
    let row_file_json = serde_json::to_string_pretty(&row_file).map_err(|error| {
        format!(
            "Could not serialize row file '{}': {error}",
            row_json_path.display()
        )
    })?;

    let commit_message = if insert_before {
        format!("Insert row {} before {}", row_id, input.row_id)
    } else {
        format!("Insert row {} after {}", row_id, input.row_id)
    };
    write_row_files_and_commit(
        app,
        &repo_path,
        &commit_message,
        CommitMetadata {
            operation: Some("insert"),
            migration: None,
            status_note: None,
            ai_model: None,
        },
        &[PreparedRowFileWrite {
            path: row_json_path,
            relative_path: relative_row_json,
            original_text: None,
            updated_text: format!("{row_file_json}\n"),
        }],
    )?;

    let inserted_row_file: StoredRowFile = serde_json::from_value(row_file)
        .map_err(|error| format!("Could not decode inserted row '{}': {error}", row_id))?;

    Ok(InsertEditorRowResponse {
        row: editor_row_from_stored_row_file_with_update(
            &repo_path,
            &chapter_path,
            inserted_row_file,
        )?,
        word_counts: build_word_counts_from_stored_rows(&rows, &languages),
        chapter_base_commit_sha: current_repo_head_sha(&repo_path),
    })
}

pub(crate) fn update_gtms_editor_row_lifecycle_sync(
    app: &AppHandle,
    input: UpdateEditorRowLifecycleInput,
    next_state: &str,
) -> Result<UpdateEditorRowLifecycleResponse, String> {
    let repo_path = resolve_project_git_repo_path(
        app,
        input.installation_id,
        input.project_id.as_deref(),
        Some(&input.repo_name),
    )?;
    ensure_repo_exists(&repo_path, "The local project repo is not available yet.")?;
    ensure_valid_git_repo(&repo_path, "The local project repo is missing or invalid.")?;

    let chapter_path =
        find_chapter_path_by_id(app, &repo_path.join("chapters"), &input.chapter_id)?;
    let chapter_file: StoredChapterFile =
        read_json_file(&chapter_path.join("chapter.json"), "chapter.json")?;
    let languages = sanitize_chapter_languages(&chapter_file.languages);
    let row_json_path = validated_row_json_path(&chapter_path, &input.row_id)?;
    let relative_row_json = repo_relative_path(&repo_path, &row_json_path)?;
    let original_row_text = fs::read_to_string(&row_json_path).map_err(|error| {
        format!(
            "Could not read row file '{}': {error}",
            row_json_path.display()
        )
    })?;
    let original_row_file: StoredRowFile =
        serde_json::from_str(&original_row_text).map_err(|error| {
            format!(
                "Could not parse row file '{}': {error}",
                row_json_path.display()
            )
        })?;
    let mut row_value: Value = serde_json::from_str(&original_row_text).map_err(|error| {
        format!(
            "Could not parse row file '{}': {error}",
            row_json_path.display()
        )
    })?;
    let row_object = row_value
        .as_object_mut()
        .ok_or_else(|| "The row file is not a JSON object.".to_string())?;
    let lifecycle_value = row_object
        .entry("lifecycle".to_string())
        .or_insert_with(|| json!({ "state": "active" }));
    let lifecycle_object = lifecycle_value
        .as_object_mut()
        .ok_or_else(|| "The row lifecycle is not a JSON object.".to_string())?;
    let current_state = lifecycle_object
        .get("state")
        .and_then(Value::as_str)
        .unwrap_or("active");

    if current_state == next_state {
        return Ok(UpdateEditorRowLifecycleResponse {
            row_id: input.row_id,
            lifecycle_state: next_state.to_string(),
            word_counts: load_word_counts(&chapter_path.join("rows"), &languages)?,
            chapter_base_commit_sha: git_output(&repo_path, &["rev-parse", "--verify", "HEAD"])
                .ok(),
        });
    }

    lifecycle_object.insert("state".to_string(), Value::String(next_state.to_string()));
    let updated_row_file: StoredRowFile =
        serde_json::from_value(row_value.clone()).map_err(|error| {
            format!(
                "Could not decode updated row '{}': {error}",
                row_json_path.display()
            )
        })?;
    let existing_word_counts = load_word_counts(&chapter_path.join("rows"), &languages)?;
    let word_counts = apply_word_count_delta(
        &existing_word_counts,
        &original_row_file,
        &updated_row_file,
        &languages,
    );
    let updated_row_json = serde_json::to_string_pretty(&row_value).map_err(|error| {
        format!(
            "Could not serialize row file '{}': {error}",
            row_json_path.display()
        )
    })?;
    let updated_row_text = format!("{updated_row_json}\n");
    let commit_message = if next_state == "deleted" {
        format!("Delete row {}", input.row_id)
    } else {
        format!("Restore row {}", input.row_id)
    };
    write_row_files_and_commit(
        app,
        &repo_path,
        &commit_message,
        CommitMetadata {
            operation: Some(if next_state == "deleted" {
                "delete"
            } else {
                "restore"
            }),
            migration: None,
            status_note: None,
            ai_model: None,
        },
        &[PreparedRowFileWrite {
            path: row_json_path,
            relative_path: relative_row_json,
            original_text: Some(original_row_text),
            updated_text: updated_row_text,
        }],
    )?;

    Ok(UpdateEditorRowLifecycleResponse {
        row_id: input.row_id,
        lifecycle_state: next_state.to_string(),
        word_counts,
        chapter_base_commit_sha: git_output(&repo_path, &["rev-parse", "--verify", "HEAD"]).ok(),
    })
}

pub(crate) fn permanently_delete_gtms_editor_row_sync(
    app: &AppHandle,
    input: UpdateEditorRowLifecycleInput,
) -> Result<UpdateEditorRowLifecycleResponse, String> {
    let repo_path = resolve_project_git_repo_path(
        app,
        input.installation_id,
        input.project_id.as_deref(),
        Some(&input.repo_name),
    )?;
    ensure_repo_exists(&repo_path, "The local project repo is not available yet.")?;
    ensure_valid_git_repo(&repo_path, "The local project repo is missing or invalid.")?;
    let repo_lock = crate::repo_sync_shared::repo_sync_lock(&repo_path);
    let _repo_lock_guard = crate::repo_sync_shared::acquire_repo_sync_lock(&repo_lock);

    git_conflicts::ensure_row_not_in_review(&repo_path, &input.chapter_id, &input.row_id)?;
    let chapter_path =
        find_chapter_path_by_id(app, &repo_path.join("chapters"), &input.chapter_id)?;
    let chapter_file: StoredChapterFile =
        read_json_file(&chapter_path.join("chapter.json"), "chapter.json")?;
    let languages = sanitize_chapter_languages(&chapter_file.languages);
    let row_json_path = validated_row_json_path(&chapter_path, &input.row_id)?;
    let relative_row_json = repo_relative_path(&repo_path, &row_json_path)?;
    let row_file: StoredRowFile = read_json_file(&row_json_path, "row file")?;
    if row_file.lifecycle.state != "deleted" {
        return Err("Only soft-deleted rows can be permanently deleted.".to_string());
    }

    let existing_word_counts = load_word_counts(&chapter_path.join("rows"), &languages)?;
    let word_counts = apply_word_count_delta(
        &existing_word_counts,
        &row_file,
        &empty_deleted_row_stub(&row_file),
        &languages,
    );
    let uploaded_image_paths = unreferenced_uploaded_paths_after_row_updates(
        &repo_path,
        &row_uploaded_image_relative_paths(&row_file),
        &BTreeMap::from([(relative_row_json.clone(), None)]),
    )?;
    // Fail the expected commit-gate failures (write access, signed-out session) before
    // any file is removed, so they cannot strand a dirty working tree.
    crate::git_commit::ensure_local_commit_preconditions(app, &repo_path)?;

    let mut commit_paths = vec![relative_row_json.clone()];
    commit_paths.extend(uploaded_image_paths.iter().cloned());
    let delete_and_commit = || -> Result<(), String> {
        fs::remove_file(&row_json_path).map_err(|error| {
            format!(
                "Could not remove the deleted row from disk at '{}': {error}",
                row_json_path.display()
            )
        })?;
        for relative_path in &uploaded_image_paths {
            remove_uploaded_asset_from_disk(&repo_path, relative_path)?;
            git_output(
                &repo_path,
                &["rm", "--cached", "--ignore-unmatch", relative_path],
            )?;
        }

        git_output(
            &repo_path,
            &["rm", "--cached", "--ignore-unmatch", &relative_row_json],
        )?;
        let commit_path_refs: Vec<&str> = commit_paths.iter().map(String::as_str).collect();
        git_commit_as_signed_in_user_with_metadata(
            app,
            &repo_path,
            &format!("Delete row {} permanently", input.row_id),
            &commit_path_refs,
            CommitMetadata {
                operation: Some("permanent-delete"),
                migration: None,
                status_note: None,
                ai_model: None,
            },
        )?;
        Ok(())
    };
    if let Err(error) = delete_and_commit() {
        // Row files and uploaded images are always committed, so HEAD still has the
        // content: unstage the deletions and restore the working tree from the index.
        let mut reset_args = vec!["reset", "-q", "--"];
        reset_args.extend(commit_paths.iter().map(String::as_str));
        let _ = git_output(&repo_path, &reset_args);
        let mut checkout_args = vec!["checkout", "-q", "--"];
        checkout_args.extend(commit_paths.iter().map(String::as_str));
        let _ = git_output(&repo_path, &checkout_args);
        return Err(error);
    }

    Ok(UpdateEditorRowLifecycleResponse {
        row_id: input.row_id,
        lifecycle_state: "deleted".to_string(),
        word_counts,
        chapter_base_commit_sha: git_output(&repo_path, &["rev-parse", "--verify", "HEAD"]).ok(),
    })
}

fn allocate_order_key_between(
    previous: Option<&str>,
    next: Option<&str>,
) -> Result<String, String> {
    let previous_value = previous.map(parse_order_key_hex).transpose()?;
    let next_value = next.map(parse_order_key_hex).transpose()?;
    let allocated = match (previous_value, next_value) {
        (Some(previous_key), Some(next_key)) => {
            if previous_key >= next_key {
                return Err("The surrounding rows are out of order.".to_string());
            }
            let gap = next_key - previous_key;
            if gap <= 1 {
                return Err(
                    "There is no space left to insert here. Insert nearby instead.".to_string(),
                );
            }
            previous_key + (gap / 2)
        }
        (Some(previous_key), None) => {
            previous_key.checked_add(ORDER_KEY_SPACING).ok_or_else(|| {
                "There is no space left to insert here. Insert nearby instead.".to_string()
            })?
        }
        (None, Some(next_key)) => next_key.checked_sub(ORDER_KEY_SPACING).ok_or_else(|| {
            "There is no space left to insert here. Insert nearby instead.".to_string()
        })?,
        (None, None) => ORDER_KEY_SPACING,
    };

    Ok(format!("{allocated:032x}"))
}

fn parse_order_key_hex(value: &str) -> Result<u128, String> {
    let normalized = value.trim();
    if normalized.len() != 32 {
        return Err("The row order key is invalid.".to_string());
    }

    u128::from_str_radix(normalized, 16).map_err(|_| "The row order key is invalid.".to_string())
}

/// Effective timing of a row on the chapter timeline: the source language's
/// override when present, else the row's imported/created base timing.
fn row_effective_srt_timing(
    row: &StoredRowFile,
    source_language_code: Option<&str>,
) -> Option<StoredSrtTiming> {
    source_language_code
        .and_then(|code| row.fields.get(code))
        .and_then(|field| field.timing)
        .or(row.format_metadata.srt)
}

const INSERTED_ROW_MIN_DURATION_MS: u64 = 250;
const INSERTED_LAST_ROW_DURATION_MS: u64 = 10_000;

/// Fit a new row's timing into the gap between its neighbors: start just after
/// the previous row ends (0 at the top), end just before the next row starts
/// (10 s duration when appending at the bottom). A too-tight gap keeps the
/// fitted end and shows as a too-short error; no gap at all falls back to a
/// minimum-duration cue that overlaps the next row and shows as an overlap.
fn inserted_row_srt_timing(
    previous: Option<StoredSrtTiming>,
    next: Option<StoredSrtTiming>,
) -> StoredSrtTiming {
    let start_ms = previous.map(|timing| timing.end_ms + 1).unwrap_or(0);
    let end_ms = match next {
        Some(next) if next.start_ms > start_ms + 1 => next.start_ms - 1,
        Some(_) => start_ms + INSERTED_ROW_MIN_DURATION_MS,
        None => start_ms + INSERTED_LAST_ROW_DURATION_MS,
    };
    StoredSrtTiming { start_ms, end_ms }
}

pub(crate) fn create_inserted_row_file(
    row_id: &str,
    order_key: &str,
    chapter_file: &StoredChapterFile,
    languages: &[ChapterLanguage],
    srt_timing: Option<StoredSrtTiming>,
) -> Value {
    let fields = languages
        .iter()
        .map(|language| {
            (
                language.code.clone(),
                json!({
                  "value_kind": "text",
                  "plain_text": "",
                  "footnote": "",
                  "image_caption": "",
                  "rich_text": Value::Null,
                  "notes_html": "",
                  "attachments": [],
                  "passthrough_value": Value::Null,
                  "editor_flags": {
                    "reviewed": false,
                    "please_check": false,
                  }
                }),
            )
        })
        .collect::<serde_json::Map<String, Value>>();
    let source_path_hint = chapter_file
        .source_files
        .first()
        .map(|source_file| source_file.path_hint.clone())
        .unwrap_or_default();

    json!({
      "row_id": row_id,
      "unit_type": "string",
      "guidance": {
        "description": Value::Null,
        "context": Value::Null,
        "comments": [],
        "source_references": [],
      },
      "lifecycle": {
        "state": "active",
      },
      "status": {
        "review_state": "unreviewed",
        "reviewed_at": Value::Null,
        "reviewed_by": Value::Null,
        "flags": [],
      },
      "structure": {
        "source_file": source_path_hint,
        "container_path": {},
        "order_key": order_key,
        "group_context": Value::Null,
      },
      "origin": {
        "source_format": "manual",
        "source_sheet": "",
        "source_row_number": 0,
      },
      "format_state": {
        "translatable": true,
        "character_limit": Value::Null,
        "tags": [],
        "source_state": Value::Null,
        "custom_attributes": {},
      },
      "placeholders": [],
      "variants": [],
      "editor_comments_revision": 0,
      "editor_comments": [],
      "text_style": DEFAULT_EDITOR_TEXT_STYLE,
      "fields": fields,
      "format_metadata": match srt_timing {
        Some(timing) => json!({
          "srt": {
            "start_ms": timing.start_ms,
            "end_ms": timing.end_ms,
          }
        }),
        None => json!({}),
      },
    })
}

#[cfg(test)]
pub(super) fn create_inserted_editor_row(
    row_id: &str,
    order_key: &str,
    languages: &[ChapterLanguage],
) -> Result<EditorRow, String> {
    let fields = languages
        .iter()
        .map(|language| (language.code.clone(), String::new()))
        .collect();
    let footnotes = languages
        .iter()
        .map(|language| (language.code.clone(), String::new()))
        .collect();
    let image_captions = languages
        .iter()
        .map(|language| (language.code.clone(), String::new()))
        .collect();
    let field_states = languages
        .iter()
        .map(|language| {
            (
                language.code.clone(),
                EditorFieldState {
                    reviewed: false,
                    please_check: false,
                },
            )
        })
        .collect();

    Ok(EditorRow {
        row_id: row_id.to_string(),
        revision_token: row_revision_token(
            &serde_json::from_value::<StoredRowFile>(create_inserted_row_file(
                row_id,
                order_key,
                &StoredChapterFile {
                    chapter_id: String::new(),
                    title: String::new(),
                    lifecycle: active_lifecycle_state(),
                    source_files: Vec::new(),
                    languages: languages.to_vec(),
                    settings: None,
                    source_word_count: None,
                },
                languages,
                None,
            ))
            .map_err(|error| format!("Could not build the inserted row token: {error}"))?,
        )?,
        external_id: None,
        description: None,
        context: None,
        comment_count: 0,
        comments_revision: 0,
        ai_clarity_fingerprints: BTreeMap::new(),
        source_row_number: 0,
        review_state: "unreviewed".to_string(),
        lifecycle_state: "active".to_string(),
        order_key: order_key.to_string(),
        text_style: DEFAULT_EDITOR_TEXT_STYLE.to_string(),
        fields,
        footnotes,
        image_captions,
        attributions: languages
            .iter()
            .map(|language| (language.code.clone(), String::new()))
            .collect(),
        images: BTreeMap::new(),
        field_states,
        timings: BTreeMap::new(),
        srt_timing: None,
        imported_conflict: None,
        last_update: None,
    })
}

pub(super) fn empty_deleted_row_stub(row: &StoredRowFile) -> StoredRowFile {
    let mut stub = row.clone();
    stub.fields.clear();
    stub
}

#[cfg(test)]
mod srt_timing_tests {
    use super::*;

    fn timing(start_ms: u64, end_ms: u64) -> StoredSrtTiming {
        StoredSrtTiming { start_ms, end_ms }
    }

    #[test]
    fn first_row_starts_at_zero_and_ends_before_the_next_row() {
        let inserted = inserted_row_srt_timing(None, Some(timing(2000, 3000)));
        assert_eq!(inserted, timing(0, 1999));
    }

    #[test]
    fn middle_row_fills_the_gap_between_neighbors() {
        let inserted = inserted_row_srt_timing(Some(timing(1000, 2000)), Some(timing(5000, 6000)));
        assert_eq!(inserted, timing(2001, 4999));
    }

    #[test]
    fn appended_last_row_lasts_ten_seconds() {
        let inserted = inserted_row_srt_timing(Some(timing(1000, 2000)), None);
        assert_eq!(inserted, timing(2001, 12_001));
    }

    #[test]
    fn empty_chapter_row_starts_at_zero_for_ten_seconds() {
        let inserted = inserted_row_srt_timing(None, None);
        assert_eq!(inserted, timing(0, 10_000));
    }

    #[test]
    fn tight_gap_keeps_the_fitted_end_so_the_too_short_error_shows() {
        let inserted = inserted_row_srt_timing(Some(timing(1000, 2000)), Some(timing(2100, 3000)));
        assert_eq!(inserted, timing(2001, 2099));
    }

    #[test]
    fn no_gap_falls_back_to_a_minimum_duration_overlapping_cue() {
        let inserted = inserted_row_srt_timing(Some(timing(1000, 2000)), Some(timing(1500, 3000)));
        assert_eq!(inserted, timing(2001, 2251));
    }
}
