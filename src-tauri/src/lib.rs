mod ai;
mod ai_secret_storage;
mod broker;
mod broker_auth;
mod broker_auth_storage;
mod callbacks;
mod constants;
mod git_commit;
mod github;
mod glossary_repo_sync;
mod glossary_research_dle;
mod glossary_research_language_data;
mod glossary_research_storage;
mod glossary_research_studio;
mod glossary_storage;
mod insecure_github_app_config;
mod installation_access;
mod local_repo_sync_state;
mod project_import;
mod project_repo_paths;
mod project_repo_sync;
mod project_search;
mod qa_list_repo_sync;
mod qa_list_storage;
mod repo_app_version;
mod repo_layout_metadata;
mod repo_migrations;
mod repo_resource_storage;
mod repo_resource_sync;
mod repo_sync_shared;
mod short_path_names;
mod state;
mod storage_paths;
mod store;
mod team_ai;
mod team_metadata_local;
mod team_repo_migrations;
mod updater;
mod util;
mod vellum_clipboard;
mod window;
#[cfg(windows)]
mod windows_crash;
mod wordpress;

#[cfg(target_os = "macos")]
use crate::constants::MAIN_WINDOW_BACKGROUND;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::sync::Mutex;
use std::time::Duration;
#[cfg(target_os = "macos")]
use tauri::menu::SubmenuBuilder;
use tauri::menu::{Menu, MenuItemBuilder, PredefinedMenuItem, Submenu};
use tauri::{Emitter, Manager};

use crate::{
    ai::{
        load_ai_provider_models as load_ai_provider_models_task,
        prepare_ai_translated_glossary as prepare_ai_translated_glossary_task,
        prepare_ai_translated_glossary_batch as prepare_ai_translated_glossary_batch_task,
        probe_ai_model as probe_ai_model_task, run_ai_assistant_turn as run_ai_assistant_turn_task,
        run_ai_review as run_ai_review_task, run_ai_review_batch as run_ai_review_batch_task,
        run_ai_translation as run_ai_translation_task,
        run_ai_translation_batch as run_ai_translation_batch_task,
        types::{
            AiAssistantTurnRequest, AiAssistantTurnResponse, AiModelProbeRequest, AiProviderId,
            AiProviderModel, AiReviewBatchRequest, AiReviewBatchResponse, AiReviewRequest,
            AiReviewResponse, AiTranslatedGlossaryBatchPreparationRequest,
            AiTranslatedGlossaryPreparationRequest, AiTranslatedGlossaryPreparationResponse,
            AiTranslationBatchRequest, AiTranslationBatchResponse, AiTranslationRequest,
            AiTranslationResponse,
        },
        validate_ai_provider_secret as validate_ai_provider_secret_task,
    },
    ai_secret_storage::{
        clear_ai_provider_secret as clear_ai_provider_secret_value,
        load_ai_provider_secret as load_ai_provider_secret_value,
        save_ai_provider_secret as save_ai_provider_secret_value,
    },
    broker_auth::{begin_broker_auth, inspect_broker_auth_session, refresh_broker_auth_session},
    broker_auth_storage::{
        clear_broker_auth_session, load_broker_auth_session, save_broker_auth_session,
    },
    callbacks::spawn_callback_server,
    github::{
        add_organization_admin_for_installation, begin_github_app_install,
        create_gnosis_glossary_repo, create_gnosis_project_repo, create_gnosis_qa_list_repo,
        delete_organization_for_installation, ensure_gnosis_repo_properties_schema,
        inspect_github_app_installation, inspect_team_metadata_repo_for_installation,
        invite_user_to_organization_for_installation, leave_organization_for_installation,
        list_accessible_github_app_installations, list_gnosis_glossaries_for_installation,
        list_gnosis_projects_for_installation, list_gnosis_qa_lists_for_installation,
        list_gnosis_resources_for_installation, list_organization_members_for_installation,
        mark_gnosis_project_repo_deleted, promote_organization_owner_for_installation,
        purge_local_installation_data, remove_organization_member_for_installation,
        rename_gnosis_project_repo, restore_gnosis_project_repo,
        revoke_organization_admin_for_installation, rollback_created_gnosis_glossary_repo,
        rollback_created_gnosis_project_repo, rollback_created_gnosis_qa_list_repo,
        search_github_users_for_installation, set_organization_member_role_for_installation,
        setup_organization_for_installation, update_organization_description_for_installation,
        update_organization_name_for_installation,
    },
    glossary_repo_sync::{
        discard_old_layout_gtms_glossary_repos, sync_gtms_glossary_editor_repo,
        sync_gtms_glossary_repos,
    },
    glossary_storage::{
        delete_gtms_glossary_term, export_gtms_glossary_to_tmx, import_tmx_to_gtms_glossary_repo,
        initialize_gtms_glossary_repo, inspect_tmx_glossary_import, link_gtms_glossary_terms,
        list_local_gtms_glossaries, load_gtms_glossary_editor_data, load_gtms_glossary_term,
        prepare_local_gtms_glossary_repo, purge_local_gtms_glossary_repo, rename_gtms_glossary,
        restore_gtms_glossary, rollback_gtms_glossary_term_upsert, soft_delete_gtms_glossary,
        upsert_gtms_glossary_term,
    },
    project_import::{
        acknowledge_gtms_project_transfer_status, add_srt_translation_to_gtms_chapter,
        allow_gtms_editor_image_reuse, apply_aligned_translation_to_gtms_chapter,
        apply_gtms_editor_ai_review_result, apply_gtms_editor_ai_review_results_batch,
        approve_gtms_chapter_pdf_fonts, book_redundancy_cache, cancel_aligned_translation,
        cancel_book_redundancy, cancel_gtms_chapter_pdf_export, cancel_project_import_batch,
        clear_deleted_gtms_chapters, clear_gtms_editor_imported_conflict,
        clear_gtms_editor_reviewed_markers, copy_gtms_chapter_to_team,
        delete_gtms_editor_row_comment, duplicate_gtms_editor_language_image,
        export_gtms_chapter_file, extract_project_translation_text,
        fetch_editor_video_thumbnail_url, find_gtms_editor_image_reuse,
        forget_gtms_pdf_font_approval, get_gtms_project_transfer_status, import_docx_to_gtms,
        import_html_to_gtms, import_project_book_image, import_project_files_to_gtms,
        import_srt_to_gtms, import_txt_to_gtms, import_xlsx_to_gtms, initialize_export_image_cache,
        initialize_gtms_project_repo, insert_gtms_editor_row_after, insert_gtms_editor_row_before,
        inspect_gtms_chapter_pdf_fonts, list_gtms_project_transfer_statuses,
        list_local_gtms_project_files, load_gtms_chapter_editor_data,
        load_gtms_editor_changed_after_my_edit, load_gtms_editor_field_history,
        load_gtms_editor_row, load_gtms_editor_row_comments, load_project_export_settings,
        load_project_replace_rows, merge_gtms_editor_rows, permanently_delete_gtms_chapter,
        permanently_delete_gtms_editor_row, preflight_aligned_translation_to_gtms_chapter,
        purge_local_gtms_project_repo, remove_gtms_editor_language_image, rename_gtms_chapter,
        resolve_project_import_link, restore_gtms_chapter, restore_gtms_editor_field_from_history,
        restore_gtms_editor_row, reverse_gtms_editor_batch_replace_commit,
        save_gtms_editor_language_image_url, save_gtms_editor_row_comment,
        save_project_import_sample, soft_delete_gtms_chapter, soft_delete_gtms_editor_row,
        start_book_redundancy, start_gtms_chapter_pdf_export, start_project_book_page_preview,
        start_project_book_preview_fonts, start_project_export_settings_sync,
        transfer_gtms_project_to_team, update_gtms_chapter_glossary_links,
        update_gtms_chapter_language_selection, update_gtms_chapter_languages,
        update_gtms_chapter_workflow_status, update_gtms_editor_row_field_flag,
        update_gtms_editor_row_fields, update_gtms_editor_row_fields_batch,
        update_gtms_editor_row_text_style, upload_gtms_editor_language_image,
    },
    project_repo_sync::{
        discard_old_layout_gtms_project_repos, list_project_repo_sync_states,
        overwrite_conflicted_gtms_project_repos, reconcile_project_repo_sync_states,
        sync_gtms_project_editor_repo,
    },
    project_search::{refresh_project_search_index, search_projects},
    qa_list_repo_sync::{
        discard_old_layout_gtms_qa_list_repos, sync_gtms_qa_list_editor_repo,
        sync_gtms_qa_list_repos,
    },
    qa_list_storage::{
        delete_gtms_qa_list_term, export_gtms_qa_list_to_tmx, import_tmx_to_gtms_qa_list_repo,
        initialize_gtms_qa_list_repo, inspect_tmx_qa_list_import, list_local_gtms_qa_lists,
        load_gtms_qa_list_editor_data, load_gtms_qa_list_term, match_gtms_qa_list_terms,
        prepare_local_gtms_qa_list_repo, purge_local_gtms_qa_list_repo, rename_gtms_qa_list,
        restore_gtms_qa_list, rollback_gtms_qa_list_term_upsert, soft_delete_gtms_qa_list,
        upsert_gtms_qa_list_term, validate_gtms_qa_regular_expression,
    },
    repo_sync_shared::initialize_git_runtime,
    state::{AuthState, ProjectImportBatchCancelStore, ProjectRepoSyncStore},
    team_ai::{
        clear_team_ai_provider_cache, issue_team_ai_provider_secret,
        load_team_ai_broker_public_key, load_team_ai_member_keypair, load_team_ai_provider_cache,
        load_team_ai_secrets_metadata, load_team_ai_settings, save_team_ai_member_keypair,
        save_team_ai_provider_cache, save_team_ai_provider_secret, save_team_ai_settings,
    },
    team_metadata_local::{
        delete_local_gnosis_glossary_metadata_record, delete_local_gnosis_project_metadata_record,
        delete_local_gnosis_qa_list_metadata_record, ensure_local_team_metadata_repo,
        inspect_and_migrate_local_repo_bindings, list_local_gnosis_glossary_metadata_records,
        list_local_gnosis_project_metadata_records, list_local_gnosis_qa_list_metadata_records,
        load_local_team_ai_metadata_snapshot, lookup_local_team_metadata_tombstone,
        push_local_team_metadata_repo, repair_local_repo_binding, sync_local_team_metadata_repo,
        upsert_local_gnosis_glossary_metadata_record, upsert_local_gnosis_project_metadata_record,
        upsert_local_gnosis_qa_list_metadata_record,
    },
    team_repo_migrations::{
        list_pending_team_repo_layout_migrations, team_repo_migration_target_version,
    },
    updater::{
        check_for_app_update, download_app_update, install_app_update, PendingUpdate,
        UpdateInstallation,
    },
    window::{exit_app_after_close_wait, read_local_dropped_file},
};

#[tauri::command]
async fn check_internet_connection() -> bool {
    tauri::async_runtime::spawn_blocking(check_internet_connection_sync)
        .await
        .unwrap_or(false)
}

fn check_internet_connection_sync() -> bool {
    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
    {
        Ok(client) => client,
        Err(_) => return false,
    };

    // HEAD: we only need reachability, not the GitHub homepage body (~200 KB).
    client
        .head("https://github.com")
        .header("User-Agent", "gnosis-tms")
        .send()
        .map(|response| response.status().is_success() || response.status().is_redirection())
        .unwrap_or(false)
}

#[tauri::command]
async fn load_ai_provider_secret(
    app: tauri::AppHandle,
    provider_id: AiProviderId,
    installation_id: Option<i64>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        load_ai_provider_secret_value(&app, provider_id, installation_id)
    })
    .await
    .map_err(|error| format!("The AI key load worker failed: {error}"))?
}

#[tauri::command]
async fn save_ai_provider_secret(
    app: tauri::AppHandle,
    provider_id: AiProviderId,
    api_key: String,
    installation_id: Option<i64>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        save_ai_provider_secret_value(&app, provider_id, &api_key, installation_id)
    })
    .await
    .map_err(|error| format!("The AI key save worker failed: {error}"))?
}

#[tauri::command]
async fn list_ai_provider_models(
    app: tauri::AppHandle,
    provider_id: AiProviderId,
    installation_id: Option<i64>,
    notice_known_ids: Option<Vec<String>>,
) -> Result<Vec<AiProviderModel>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut models = load_ai_provider_models_task(&app, provider_id, installation_id)?;
        if let Some(known) = notice_known_ids {
            let known: std::collections::HashSet<_> = known.into_iter().collect();
            models.retain(|model| !known.contains(&model.id));
        }
        Ok(models)
    })
    .await
    .map_err(|error| format!("The AI models worker failed: {error}"))?
}

#[tauri::command]
async fn validate_ai_provider_secret(
    provider_id: AiProviderId,
    api_key: String,
) -> Result<Vec<AiProviderModel>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_ai_provider_secret_task(provider_id, &api_key)
    })
    .await
    .map_err(|error| format!("The AI key check worker failed: {error}"))?
}

#[tauri::command]
async fn clear_ai_provider_secret(
    app: tauri::AppHandle,
    provider_id: AiProviderId,
    installation_id: Option<i64>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        clear_ai_provider_secret_value(&app, provider_id, installation_id)
    })
    .await
    .map_err(|error| format!("The AI key clear worker failed: {error}"))?
}

#[tauri::command]
async fn run_ai_review(
    app: tauri::AppHandle,
    request: AiReviewRequest,
) -> Result<AiReviewResponse, String> {
    tauri::async_runtime::spawn_blocking(move || run_ai_review_task(&app, request))
        .await
        .map_err(|error| format!("The AI review worker failed: {error}"))?
}

#[tauri::command]
async fn run_ai_translation(
    app: tauri::AppHandle,
    request: AiTranslationRequest,
) -> Result<AiTranslationResponse, String> {
    tauri::async_runtime::spawn_blocking(move || run_ai_translation_task(&app, request))
        .await
        .map_err(|error| format!("The AI translation worker failed: {error}"))?
}

#[tauri::command]
async fn find_glossary_source_text(
    app: tauri::AppHandle,
    request: ai::research::GlossarySourceRequest,
) -> Result<Option<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ai::research::find_glossary_source_text(&app, request)
    })
    .await
    .map_err(|error| format!("The glossary source lookup worker failed: {error}"))?
}

#[tauri::command]
async fn run_glossary_research_request(
    app: tauri::AppHandle,
    request: ai::research::ResearchModelRequest,
) -> Result<ai::research::ResearchOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || ai::research::run_research_request(&app, request))
        .await
        .map_err(|error| format!("The glossary research worker failed: {error}"))?
}

#[tauri::command]
fn cancel_glossary_research_request(request_id: String) {
    ai::research::cancel_research_request(&request_id);
}

#[tauri::command]
async fn run_ai_translation_batch(
    app: tauri::AppHandle,
    request: AiTranslationBatchRequest,
) -> Result<AiTranslationBatchResponse, String> {
    tauri::async_runtime::spawn_blocking(move || run_ai_translation_batch_task(&app, request))
        .await
        .map_err(|error| format!("The AI translation batch worker failed: {error}"))?
}

#[tauri::command]
async fn run_ai_review_batch(
    app: tauri::AppHandle,
    request: AiReviewBatchRequest,
) -> Result<AiReviewBatchResponse, String> {
    tauri::async_runtime::spawn_blocking(move || run_ai_review_batch_task(&app, request))
        .await
        .map_err(|error| format!("The AI review batch worker failed: {error}"))?
}

#[tauri::command]
async fn run_ai_assistant_turn(
    app: tauri::AppHandle,
    request: AiAssistantTurnRequest,
) -> Result<AiAssistantTurnResponse, String> {
    tauri::async_runtime::spawn_blocking(move || run_ai_assistant_turn_task(&app, request))
        .await
        .map_err(|error| format!("The AI assistant worker failed: {error}"))?
}

#[tauri::command]
async fn prepare_editor_ai_translated_glossary(
    app: tauri::AppHandle,
    request: AiTranslatedGlossaryPreparationRequest,
) -> Result<AiTranslatedGlossaryPreparationResponse, String> {
    tauri::async_runtime::spawn_blocking(move || prepare_ai_translated_glossary_task(&app, request))
        .await
        .map_err(|error| format!("The translated glossary worker failed: {error}"))?
}

#[tauri::command]
async fn prepare_editor_ai_translated_glossary_batch(
    app: tauri::AppHandle,
    request: AiTranslatedGlossaryBatchPreparationRequest,
) -> Result<AiTranslatedGlossaryPreparationResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        prepare_ai_translated_glossary_batch_task(&app, request)
    })
    .await
    .map_err(|error| format!("The translated glossary batch worker failed: {error}"))?
}

#[tauri::command]
async fn probe_ai_provider_model(
    app: tauri::AppHandle,
    request: AiModelProbeRequest,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || probe_ai_model_task(&app, request))
        .await
        .map_err(|error| format!("The AI model probe worker failed: {error}"))?
}

const SYNC_WITH_SERVER_MENU_ID: &str = "sync-with-server";
const SYNC_WITH_SERVER_EVENT: &str = "sync-with-server";
const ERROR_REPORTING_MENU_ID: &str = "error-reporting";
const ERROR_REPORTING_EVENT: &str = "open-error-reporting";
const CHECK_FOR_UPDATES_MENU_ID: &str = "check-for-updates";
const CHECK_FOR_UPDATES_EVENT: &str = "check-for-updates";
const EDITOR_SCROLL_DEBUG_LOG_FILE: &str = "editor-scroll-debug.jsonl";
const EDITOR_SCROLL_DEBUG_LOG_DIR: &str = "logs";
const EDITOR_SCROLL_DEBUG_LOG_MAX_BYTES: u64 = 512 * 1024;

fn append_editor_scroll_debug_log_blocking<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    lines: Vec<String>,
) -> Result<(), String> {
    if lines.is_empty() {
        return Ok(());
    }

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not resolve the app data directory: {error}"))?;
    let log_dir = app_data_dir.join(EDITOR_SCROLL_DEBUG_LOG_DIR);
    fs::create_dir_all(&log_dir)
        .map_err(|error| format!("Could not create the editor debug log directory: {error}"))?;

    let log_path = log_dir.join(EDITOR_SCROLL_DEBUG_LOG_FILE);
    let rotated_log_path = log_dir.join(format!("{EDITOR_SCROLL_DEBUG_LOG_FILE}.1"));
    if fs::metadata(&log_path)
        .map(|metadata| metadata.len() > EDITOR_SCROLL_DEBUG_LOG_MAX_BYTES)
        .unwrap_or(false)
    {
        let _ = fs::remove_file(&rotated_log_path);
        let _ = fs::rename(&log_path, &rotated_log_path);
    }

    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|error| format!("Could not open the editor debug log file: {error}"))?;

    for line in lines {
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            continue;
        }

        writeln!(file, "{trimmed}")
            .map_err(|error| format!("Could not append to the editor debug log file: {error}"))?;
    }

    Ok(())
}

#[tauri::command]
async fn append_editor_scroll_debug_log(
    app: tauri::AppHandle,
    lines: Vec<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        append_editor_scroll_debug_log_blocking(&app, lines)
    })
    .await
    .map_err(|error| format!("The editor debug log worker failed: {error}"))?
}

fn build_app_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<Menu<R>> {
    let sync_shortcut = if cfg!(target_os = "macos") {
        "Cmd+S"
    } else {
        "Ctrl+R"
    };
    let pkg_info = app.package_info();
    let about_metadata = tauri::menu::AboutMetadata {
        name: Some(pkg_info.name.clone()),
        version: Some(pkg_info.version.to_string()),
        ..Default::default()
    };
    let sync_item = MenuItemBuilder::with_id(SYNC_WITH_SERVER_MENU_ID, "Sync with Server")
        .accelerator(sync_shortcut)
        .build(app)?;
    let error_reporting_item =
        MenuItemBuilder::with_id(ERROR_REPORTING_MENU_ID, "Error reporting").build(app)?;
    let check_for_updates_item =
        MenuItemBuilder::with_id(CHECK_FOR_UPDATES_MENU_ID, "Check for Updates...").build(app)?;

    #[cfg(target_os = "macos")]
    let file_menu = SubmenuBuilder::new(app, "File")
        .item(&sync_item)
        .item(&error_reporting_item)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, None)?)
        .build()?;

    #[cfg(not(target_os = "macos"))]
    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &sync_item,
            &error_reporting_item,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            #[cfg(target_os = "macos")]
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = Submenu::with_items(
            app,
            pkg_info.name.clone(),
            true,
            &[
                &PredefinedMenuItem::about(app, None, Some(about_metadata))?,
                &PredefinedMenuItem::separator(app)?,
                &check_for_updates_item,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;

        let view_menu = Submenu::with_items(
            app,
            "View",
            true,
            &[&PredefinedMenuItem::fullscreen(app, None)?],
        )?;

        let help_menu = Submenu::with_items(app, "Help", true, &[])?;

        Menu::with_items(
            app,
            &[
                &app_menu,
                &file_menu,
                &edit_menu,
                &view_menu,
                &window_menu,
                &help_menu,
            ],
        )
    }

    #[cfg(not(target_os = "macos"))]
    {
        let help_menu = Submenu::with_items(
            app,
            "Help",
            true,
            &[
                &PredefinedMenuItem::about(app, Some("About Gnosis TMS"), Some(about_metadata))?,
                &PredefinedMenuItem::separator(app)?,
                &check_for_updates_item,
            ],
        )?;
        Menu::with_items(app, &[&file_menu, &edit_menu, &window_menu, &help_menu])
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = {
        let Some(reporter) = windows_crash::Reporter::start(&context.config().identifier) else {
            return; // The installed executable was invoked as the SDK's external reporter.
        };
        builder.manage(reporter)
    };
    builder
        .manage(AuthState {
            pending_github_app_install: Mutex::new(None),
            pending_broker_auth: Mutex::new(None),
            pending_wordpress_auth: Mutex::new(None),
        })
        .manage(ProjectRepoSyncStore::default())
        .manage(ProjectImportBatchCancelStore::default())
        .manage(PendingUpdate(Mutex::new(None)))
        .manage(UpdateInstallation::default())
        .plugin(store::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_updater::Builder::new()
                .pubkey(include_str!("../updater-public-key.txt").trim())
                .build(),
        )
        .on_menu_event(|app, event| {
            if event.id().0 == SYNC_WITH_SERVER_MENU_ID {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.emit(SYNC_WITH_SERVER_EVENT, ());
                }
            } else if event.id().0 == ERROR_REPORTING_MENU_ID {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.emit(ERROR_REPORTING_EVENT, ());
                }
            } else if event.id().0 == CHECK_FOR_UPDATES_MENU_ID {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.emit(CHECK_FOR_UPDATES_EVENT, ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            store::save_error_reporting_settings,
            glossary_research_studio::glossary_studio_storage,
            glossary_research_studio::start_glossary_studio_tool,
            glossary_research_studio::glossary_studio_job,
            glossary_research_studio::dle::glossary_studio_fetch_dle,
            check_internet_connection,
            read_local_dropped_file,
            exit_app_after_close_wait,
            append_editor_scroll_debug_log,
            check_for_app_update,
            download_app_update,
            install_app_update,
            begin_broker_auth,
            wordpress::auth::begin_wordpress_auth,
            wordpress::export::list_wordpress_connections,
            wordpress::export::inspect_wordpress_site,
            wordpress::export::save_self_hosted_wordpress_connection,
            wordpress::export::forget_wordpress_connection,
            wordpress::export::search_wordpress_posts,
            wordpress::export::export_chapter_to_wordpress,
            vellum_clipboard::copy_vellum_text_editor_content_to_clipboard,
            vellum_clipboard::prepare_vellum_image_resources,
            inspect_broker_auth_session,
            refresh_broker_auth_session,
            load_broker_auth_session,
            save_broker_auth_session,
            clear_broker_auth_session,
            load_ai_provider_secret,
            save_ai_provider_secret,
            list_ai_provider_models,
            validate_ai_provider_secret,
            clear_ai_provider_secret,
            load_team_ai_broker_public_key,
            load_team_ai_settings,
            save_team_ai_settings,
            load_team_ai_secrets_metadata,
            save_team_ai_provider_secret,
            issue_team_ai_provider_secret,
            load_team_ai_member_keypair,
            save_team_ai_member_keypair,
            load_team_ai_provider_cache,
            save_team_ai_provider_cache,
            clear_team_ai_provider_cache,
            run_ai_review,
            prepare_editor_ai_translated_glossary,
            prepare_editor_ai_translated_glossary_batch,
            run_ai_translation,
            run_ai_translation_batch,
            find_glossary_source_text,
            run_glossary_research_request,
            project_search::research_sample::glossary_research_project_passages,
            project_search::research_sample::glossary_research_list_projects,
            glossary_research_dle::glossary_research_fetch_dle,
            glossary_research_language_data::glossary_research_language_data,
            glossary_research_language_data::glossary_research_zipf,
            glossary_research_language_data::glossary_research_general_sentences,
            glossary_research_language_data::glossary_research_corpus_zipf,
            glossary_research_storage::save_glossary_research_stage,
            glossary_research_storage::load_glossary_research_run,
            glossary_research_storage::list_glossary_research_runs,
            glossary_research_storage::delete_glossary_research_run,
            cancel_glossary_research_request,
            run_ai_review_batch,
            run_ai_assistant_turn,
            probe_ai_provider_model,
            begin_github_app_install,
            create_gnosis_project_repo,
            rename_gnosis_project_repo,
            mark_gnosis_project_repo_deleted,
            restore_gnosis_project_repo,
            rollback_created_gnosis_project_repo,
            inspect_github_app_installation,
            inspect_team_metadata_repo_for_installation,
            ensure_local_team_metadata_repo,
            sync_local_team_metadata_repo,
            load_local_team_ai_metadata_snapshot,
            list_local_gnosis_project_metadata_records,
            list_local_gnosis_glossary_metadata_records,
            list_local_gnosis_qa_list_metadata_records,
            lookup_local_team_metadata_tombstone,
            inspect_and_migrate_local_repo_bindings,
            repair_local_repo_binding,
            upsert_local_gnosis_project_metadata_record,
            delete_local_gnosis_project_metadata_record,
            upsert_local_gnosis_glossary_metadata_record,
            delete_local_gnosis_glossary_metadata_record,
            upsert_local_gnosis_qa_list_metadata_record,
            delete_local_gnosis_qa_list_metadata_record,
            push_local_team_metadata_repo,
            list_accessible_github_app_installations,
            ensure_gnosis_repo_properties_schema,
            list_gnosis_projects_for_installation,
            list_gnosis_resources_for_installation,
            list_pending_team_repo_layout_migrations,
            team_repo_migration_target_version,
            reconcile_project_repo_sync_states,
            list_project_repo_sync_states,
            sync_gtms_project_editor_repo,
            overwrite_conflicted_gtms_project_repos,
            discard_old_layout_gtms_project_repos,
            initialize_gtms_project_repo,
            import_xlsx_to_gtms,
            save_project_import_sample,
            import_txt_to_gtms,
            import_srt_to_gtms,
            import_docx_to_gtms,
            import_html_to_gtms,
            import_project_files_to_gtms,
            cancel_project_import_batch,
            resolve_project_import_link,
            export_gtms_chapter_file,
            import_project_book_image,
            extract_project_translation_text,
            inspect_gtms_chapter_pdf_fonts,
            start_project_book_page_preview,
            start_project_book_preview_fonts,
            start_gtms_chapter_pdf_export,
            cancel_gtms_chapter_pdf_export,
            approve_gtms_chapter_pdf_fonts,
            forget_gtms_pdf_font_approval,
            copy_gtms_chapter_to_team,
            transfer_gtms_project_to_team,
            get_gtms_project_transfer_status,
            list_gtms_project_transfer_statuses,
            acknowledge_gtms_project_transfer_status,
            preflight_aligned_translation_to_gtms_chapter,
            apply_aligned_translation_to_gtms_chapter,
            cancel_aligned_translation,
            add_srt_translation_to_gtms_chapter,
            list_local_gtms_project_files,
            purge_local_gtms_project_repo,
            load_gtms_chapter_editor_data,
            load_project_export_settings,
            start_project_export_settings_sync,
            start_book_redundancy,
            cancel_book_redundancy,
            book_redundancy_cache,
            load_gtms_editor_row,
            load_project_replace_rows,
            clear_gtms_editor_imported_conflict,
            insert_gtms_editor_row_before,
            insert_gtms_editor_row_after,
            merge_gtms_editor_rows,
            load_gtms_editor_field_history,
            load_gtms_editor_changed_after_my_edit,
            load_gtms_editor_row_comments,
            refresh_project_search_index,
            search_projects,
            clear_deleted_gtms_chapters,
            rename_gtms_chapter,
            soft_delete_gtms_chapter,
            restore_gtms_chapter,
            restore_gtms_editor_field_from_history,
            reverse_gtms_editor_batch_replace_commit,
            permanently_delete_gtms_chapter,
            soft_delete_gtms_editor_row,
            restore_gtms_editor_row,
            permanently_delete_gtms_editor_row,
            update_gtms_chapter_glossary_links,
            update_gtms_chapter_language_selection,
            update_gtms_chapter_languages,
            update_gtms_chapter_workflow_status,
            save_gtms_editor_row_comment,
            delete_gtms_editor_row_comment,
            update_gtms_editor_row_field_flag,
            update_gtms_editor_row_text_style,
            save_gtms_editor_language_image_url,
            upload_gtms_editor_language_image,
            remove_gtms_editor_language_image,
            duplicate_gtms_editor_language_image,
            find_gtms_editor_image_reuse,
            fetch_editor_video_thumbnail_url,
            allow_gtms_editor_image_reuse,
            clear_gtms_editor_reviewed_markers,
            apply_gtms_editor_ai_review_result,
            apply_gtms_editor_ai_review_results_batch,
            update_gtms_editor_row_fields,
            update_gtms_editor_row_fields_batch,
            list_local_gtms_glossaries,
            list_gnosis_glossaries_for_installation,
            sync_gtms_glossary_repos,
            sync_gtms_glossary_editor_repo,
            discard_old_layout_gtms_glossary_repos,
            create_gnosis_glossary_repo,
            prepare_local_gtms_glossary_repo,
            initialize_gtms_glossary_repo,
            inspect_tmx_glossary_import,
            import_tmx_to_gtms_glossary_repo,
            export_gtms_glossary_to_tmx,
            rename_gtms_glossary,
            soft_delete_gtms_glossary,
            restore_gtms_glossary,
            purge_local_gtms_glossary_repo,
            load_gtms_glossary_editor_data,
            load_gtms_glossary_term,
            upsert_gtms_glossary_term,
            link_gtms_glossary_terms,
            rollback_gtms_glossary_term_upsert,
            delete_gtms_glossary_term,
            rollback_created_gnosis_glossary_repo,
            list_local_gtms_qa_lists,
            list_gnosis_qa_lists_for_installation,
            sync_gtms_qa_list_repos,
            sync_gtms_qa_list_editor_repo,
            discard_old_layout_gtms_qa_list_repos,
            create_gnosis_qa_list_repo,
            prepare_local_gtms_qa_list_repo,
            initialize_gtms_qa_list_repo,
            inspect_tmx_qa_list_import,
            import_tmx_to_gtms_qa_list_repo,
            export_gtms_qa_list_to_tmx,
            rename_gtms_qa_list,
            soft_delete_gtms_qa_list,
            restore_gtms_qa_list,
            purge_local_gtms_qa_list_repo,
            load_gtms_qa_list_editor_data,
            load_gtms_qa_list_term,
            match_gtms_qa_list_terms,
            validate_gtms_qa_regular_expression,
            upsert_gtms_qa_list_term,
            rollback_gtms_qa_list_term_upsert,
            delete_gtms_qa_list_term,
            rollback_created_gnosis_qa_list_repo,
            list_organization_members_for_installation,
            search_github_users_for_installation,
            invite_user_to_organization_for_installation,
            setup_organization_for_installation,
            add_organization_admin_for_installation,
            promote_organization_owner_for_installation,
            revoke_organization_admin_for_installation,
            set_organization_member_role_for_installation,
            remove_organization_member_for_installation,
            update_organization_name_for_installation,
            update_organization_description_for_installation,
            delete_organization_for_installation,
            purge_local_installation_data,
            leave_organization_for_installation
        ])
        .setup(|app| {
            let menu = build_app_menu(app.handle())?;
            let _ = app.set_menu(menu)?;
            initialize_git_runtime(app.handle());
            initialize_export_image_cache(app.handle());

            #[cfg(target_os = "macos")]
            for label in ["main"] {
                if let Some(window) = app.get_webview_window(label) {
                    let _ = window.set_background_color(Some(MAIN_WINDOW_BACKGROUND));
                }
            }

            let app_handle = app.handle().clone();
            std::thread::spawn(move || spawn_callback_server(app_handle));
            Ok(())
        })
        .run(context)
        .expect("error while running tauri application");
}
