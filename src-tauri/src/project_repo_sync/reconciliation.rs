//! Reconcile two complete tips. The disposable worktree starts on the server
//! commit, so Git stages 2 and 3 are the server and local versions respectively.
use super::*;
use crate::project_import::prepare_imported_editor_conflicts;

pub(super) fn integrate(
    repo: &Path,
    remote: &str,
) -> Result<Vec<ImportedEditorConflictRef>, String> {
    integrate_with(repo, remote, prepare_imported_editor_conflicts)
}

fn integrate_with(
    repo: &Path,
    remote: &str,
    prepare: impl FnOnce(
        &Path,
        &Path,
        Vec<PendingImportedEditorConflictEntry>,
        &str,
    ) -> Result<Vec<ImportedEditorConflictRef>, String>,
) -> Result<Vec<ImportedEditorConflictRef>, String> {
    let pending = list_imported_editor_conflict_refs(repo)?;
    if !pending.is_empty() {
        return Ok(pending);
    }
    let local = git_output(repo, &["rev-parse", "HEAD"], None)?;
    if local == remote {
        return Ok(Vec::new());
    }
    let base = git_output(repo, &["merge-base", &local, remote], None)?;
    if base == remote {
        return Ok(Vec::new());
    }
    if base == local {
        fast_forward(repo, remote)?;
        return Ok(Vec::new());
    }
    // One immutable local recovery ref per tip, even across repeated retries.
    git_output(
        repo,
        &[
            "update-ref",
            &format!("refs/gnosis/pre-merge/{local}"),
            &local,
        ],
        None,
    )?;
    let work = std::env::temp_dir().join(format!("gtms-{}", uuid::Uuid::now_v7().simple()));
    let path = work.to_str().ok_or("Invalid temporary project path.")?;
    git_output(
        repo,
        &[
            "-c",
            "core.longpaths=true",
            "worktree",
            "add",
            "--detach",
            "--quiet",
            path,
            remote,
        ],
        None,
    )?;
    let result: Result<_, String> = (|| {
        let (target, entries) = merge_tips(&work, &base, remote, &local)?;
        if git_output(repo, &["rev-parse", "HEAD"], None)? != local
            || !git_output(repo, &["status", "--porcelain"], None)?.is_empty()
        {
            return Err("Local project changed during sync. Refresh to retry.".into());
        }
        // Readers only see this journal once HEAD contains the new merge.
        // A failed write, failed fast-forward or crash leaves the old tip usable.
        let conflicts = prepare(repo, &work, entries, &target)?;
        fast_forward(repo, &target)?;
        Ok(conflicts)
    })();
    // Only this private, disposable checkout can be removed.
    let cleanup = git_output(repo, &["worktree", "remove", "--force", path], None);
    let conflicts = result?;
    cleanup?;
    Ok(conflicts)
}

fn fast_forward(repo: &Path, target: &str) -> Result<(), String> {
    git_output(
        repo,
        &[
            "-c",
            "core.longpaths=true",
            "merge",
            "--ff-only",
            "--no-overwrite-ignore",
            target,
        ],
        None,
    )?;
    Ok(())
}

fn merge_tips(
    repo: &Path,
    base: &str,
    remote: &str,
    local: &str,
) -> Result<(String, Vec<PendingImportedEditorConflictEntry>), String> {
    let merge = git_output(
        repo,
        &[
            "-c",
            "core.longpaths=true",
            "-c",
            "rerere.enabled=false",
            "merge",
            "--no-ff",
            "--no-commit",
            "--no-edit",
            "--no-overwrite-ignore",
            local,
        ],
        None,
    );
    let mut stages = load_unmerged_git_stage_sets(repo)?;
    if stages.is_empty() {
        merge?;
    }
    // Git can merge a deletion flag on one line and a translation on
    // another, or splice two subtitle times. Inspect shared rows even if
    // the line merge succeeded.
    let theirs = changed_rows(repo, base, remote)?;
    let ours = changed_rows(repo, base, local)?;
    for (path, (original, local_oid)) in ours {
        let Some((_, remote_oid)) = theirs.get(&path) else {
            continue;
        };
        if &local_oid == remote_oid || stages.contains_key(&path) {
            continue;
        }
        stages.insert(
            path,
            GitConflictStageSet {
                base_oid: original,
                remote_oid: remote_oid.clone(),
                local_oid,
            },
        );
    }
    let mut pending = BTreeMap::new();
    if !stages.is_empty() {
        let plan = plan_for_stages(repo, stages)?;
        apply_semantic_conflict_resolution_plan(repo, plan, &mut pending)?;
    }
    if !repo_has_git_state_path(repo, "MERGE_HEAD") {
        return Err("The project merge stopped before both versions could be preserved.".into());
    }
    git_output(
        repo,
        &[
            "commit",
            "--no-edit",
            "-m",
            "Merge local project changes with GitHub",
        ],
        None,
    )?;
    Ok((
        git_output(repo, &["rev-parse", "HEAD"], None)?,
        pending.into_values().collect(),
    ))
}

type RowChanges = BTreeMap<String, (Option<String>, Option<String>)>;
fn changed_rows(repo: &Path, base: &str, tip: &str) -> Result<RowChanges, String> {
    let raw = git_output(
        repo,
        &[
            "diff",
            "--raw",
            "--no-abbrev",
            "--no-renames",
            "-z",
            base,
            tip,
            "--",
            "chapters",
        ],
        None,
    )?;
    let mut parts = raw.split_terminator('\0');
    let mut rows = BTreeMap::new();
    let oid = |value: &str| (!value.bytes().all(|c| c == b'0')).then(|| value.to_string());
    while let Some(header) = parts.next() {
        let path = parts.next().ok_or("Incomplete project change record.")?;
        if !is_editor_row_conflict_path(path) {
            continue;
        }
        let fields: Vec<_> = header.split_ascii_whitespace().collect();
        if fields.len() != 5
            || !matches!(fields[0], ":100644" | ":100755" | ":000000")
            || !matches!(fields[1], "100644" | "100755" | "000000")
        {
            return Err("Unsupported project row file type.".into());
        }
        rows.insert(path.to_owned(), (oid(fields[2]), oid(fields[3])));
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    const ROW: &str = "chapters/a/rows/one.json";
    const JOURNAL: &str = ".git/gnosis-project-editor-imported-conflicts.json";

    fn row(en: &str, vi: &str) -> Value {
        json!({"row_id":"one","structure":{"order_key":"001"},"status":{"review_state":"unreviewed"},
            "origin":{"source_row_number":1},"lifecycle":{"state":"active"},
            "fields":{"en":{"plain_text":en},"vi":{"plain_text":vi}}})
    }

    struct Repo(std::path::PathBuf);
    impl Drop for Repo {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    impl Repo {
        fn git(&self, args: &[&str]) -> String {
            git_output(&self.0, args, None).unwrap()
        }
        fn read(&self, path: &str) -> Value {
            serde_json::from_slice(&fs::read(self.0.join(path)).unwrap()).unwrap()
        }
        fn commit(&self, value: Value) {
            if value.is_null() {
                fs::remove_file(self.0.join(ROW)).unwrap();
            } else {
                fs::write(
                    self.0.join(ROW),
                    serde_json::to_string_pretty(&value).unwrap() + "\n",
                )
                .unwrap();
            }
            self.git(&["add", "chapters"]);
            self.git(&["commit", "-qm", "change"]);
        }
        fn fork(base: Value, remote: Value, local: Value) -> Self {
            let repo = Self(
                std::env::temp_dir().join(format!("gtms-merge-test-{}", uuid::Uuid::now_v7())),
            );
            fs::create_dir_all(repo.0.join("chapters/a/rows")).unwrap();
            repo.git(&["init", "-q", "-b", "main"]);
            repo.git(&["config", "user.name", "Test"]);
            repo.git(&["config", "user.email", "review@example.invalid"]);
            repo.git(&["config", "commit.gpgsign", "false"]);
            fs::write(
                repo.0.join("chapters/a/chapter.json"),
                r#"{"chapter_id":"c","title":"Chapter"}"#,
            )
            .unwrap();
            repo.commit(base);
            repo.git(&["switch", "-qc", "server"]);
            repo.commit(remote);
            repo.git(&["switch", "-q", "main"]);
            repo.commit(local);
            repo
        }
        fn server(&self) -> String {
            self.git(&["rev-parse", "server"])
        }
    }

    #[test]
    fn preserve_final_versions_of_all_languages_across_repeated_commits() {
        let repo = Repo::fork(
            row("base", "base"),
            row("remote", "remote"),
            row("draft", "base"),
        );
        repo.commit(row("draft", "mine"));
        repo.commit(row("revised", "mine"));
        let local = repo.git(&["rev-parse", "HEAD"]);
        let server = repo.server();
        let pending =
            reconcile_project_content(&repo.0, &server, || panic!("migration must wait")).unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(repo.git(&["rev-parse", "HEAD^1"]), server);
        assert_eq!(repo.git(&["rev-parse", "HEAD^2"]), local);
        assert_eq!(
            repo.git(&["rev-parse", &format!("refs/gnosis/pre-merge/{local}")]),
            local
        );
        let entry = &repo.read(JOURNAL)["entries"][0];
        assert_eq!(entry["baseRow"]["fields"]["en"]["plain_text"], "base");
        assert_eq!(entry["localRow"]["fields"]["en"]["plain_text"], "revised");
        assert_eq!(entry["localRow"]["fields"]["vi"]["plain_text"], "mine");
        assert_eq!(repo.read(ROW)["fields"]["en"]["plain_text"], "remote");
        assert_eq!(repo.read(ROW)["fields"]["vi"]["plain_text"], "remote");
        assert!(integrate(&repo.0, &server).unwrap() == pending);
    }

    #[test]
    fn failed_journal_write_and_interrupted_activation_leave_the_original_tip_retryable() {
        let repo = Repo::fork(
            row("base", "base"),
            row("remote", "base"),
            row("mine", "base"),
        );
        let local = repo.git(&["rev-parse", "HEAD"]);
        let server = repo.server();
        for after_prepare in [false, true] {
            let result = integrate_with(&repo.0, &server, |source, work, entries, target| {
                assert_eq!(entries.len(), 1);
                if after_prepare {
                    prepare_imported_editor_conflicts(source, work, entries, target)?;
                    assert!(source.join(JOURNAL).is_file());
                }
                Err("interrupted".into())
            });
            assert!(matches!(result,Err(ref e) if e=="interrupted"));
            assert_eq!(repo.git(&["rev-parse", "HEAD"]), local);
            assert_eq!(repo.git(&["status", "--porcelain"]), "");
            assert_eq!(repo.read(ROW)["fields"]["en"]["plain_text"], "mine");
            assert!(!repo_has_imported_editor_conflicts(&repo.0).unwrap());
        }
        assert_eq!(integrate(&repo.0, &server).unwrap().len(), 1);
        assert!(repo_has_imported_editor_conflicts(&repo.0).unwrap());
        fs::write(repo.0.join(JOURNAL), "{").unwrap();
        assert!(matches!(integrate(&repo.0,&server),Err(e) if e.contains("journal_parse")));
        assert_eq!(fs::read_to_string(repo.0.join(JOURNAL)).unwrap(), "{");
    }

    #[test]
    fn editing_against_either_hard_or_soft_deletion_requires_review_in_both_directions() {
        for soft in [false, true] {
            for local_delete in [false, true] {
                let base = row("base", "base");
                let mut deleted = base.clone();
                deleted["lifecycle"]["state"] = json!("deleted");
                if !soft {
                    deleted = Value::Null;
                }
                let edited = row("base", "edited");
                let (remote, local) = if local_delete {
                    (edited, deleted)
                } else {
                    (deleted, edited)
                };
                let repo = Repo::fork(base, remote, local);
                let entries = integrate(&repo.0, &repo.server()).unwrap();
                assert_eq!(entries.len(), 1);
                assert_eq!(
                    entries[0].conflict_kind,
                    if local_delete {
                        "delete-local"
                    } else {
                        "delete-remote"
                    }
                );
                assert_eq!(repo.read(ROW)["fields"]["vi"]["plain_text"], "edited");
                assert_eq!(repo.read(ROW)["lifecycle"]["state"], "active");
            }
        }
    }

    #[test]
    fn interrupted_legacy_merges_recover_deletions_on_either_side() {
        for local_delete in [true, false] {
            let edit = row("base", "edited");
            let (remote, local) = if local_delete {
                (edit, Value::Null)
            } else {
                (Value::Null, edit)
            };
            let repo = Repo::fork(row("base", "base"), remote, local);
            let server = repo.server();
            assert!(git_output(&repo.0, &["merge", "server"], None).is_err());
            let prepared =
                Repo(std::env::temp_dir().join(format!("gtms-ready-{}", uuid::Uuid::now_v7())));
            repo.git(&[
                "clone",
                "-q",
                "--no-local",
                "-b",
                "server",
                ".",
                prepared.0.to_str().unwrap(),
            ]);
            prepared.git(&["config", "commit.gpgsign", "false"]);
            let entries =
                recovery::import_conflicted_rows(&repo.0, &prepared.0, &server, "main").unwrap();
            assert_eq!(entries.len(), 1);
            assert_eq!(
                entries[0].conflict_kind,
                if local_delete {
                    "delete-local"
                } else {
                    "delete-remote"
                }
            );
            assert_eq!(prepared.read(ROW)["fields"]["vi"]["plain_text"], "edited");
            assert_eq!(prepared.git(&["status", "--porcelain"]), "");
            assert!(!repo.git(&["ls-files", "-u"]).is_empty());
        }
    }

    #[test]
    fn line_clean_timing_edits_do_not_splice_different_intervals() {
        let mut base = row("base", "base");
        base["fields"]["en"]["timing"] = json!({"start_ms":100,"end_ms":1000});
        let mut local = base.clone();
        let mut remote = base.clone();
        local["fields"]["en"]["timing"]["start_ms"] = json!(200);
        remote["fields"]["en"]["timing"]["end_ms"] = json!(1100);
        let repo = Repo::fork(base, remote.clone(), local.clone());
        assert_eq!(integrate(&repo.0, &repo.server()).unwrap().len(), 1);
        assert_eq!(
            repo.read(ROW)["fields"]["en"]["timing"],
            remote["fields"]["en"]["timing"]
        );
        assert_eq!(
            repo.read(JOURNAL)["entries"][0]["localRow"]["fields"]["en"]["timing"],
            local["fields"]["en"]["timing"]
        );
    }

    #[test]
    fn independent_changes_publish_without_review_and_unsupported_edits_leave_checkout_untouched() {
        let repo = Repo::fork(
            row("base", "base"),
            row("remote", "base"),
            row("base", "mine"),
        );
        assert!(integrate(&repo.0, &repo.server()).unwrap().is_empty());
        assert_eq!(repo.read(ROW)["fields"]["en"]["plain_text"], "remote");
        assert_eq!(repo.read(ROW)["fields"]["vi"]["plain_text"], "mine");
        assert!(!repo.0.join(JOURNAL).exists());
        let mut local = row("base", "mine");
        local["secret-custom-field"] = json!("private text");
        let repo = Repo::fork(row("base", "base"), row("remote", "base"), local.clone());
        let before = repo.git(&["rev-parse", "HEAD"]);
        assert!(
            matches!(integrate(&repo.0,&repo.server()),Err(e) if e.contains("row_metadata:other") && !e.contains("private text"))
        );
        assert_eq!(repo.git(&["rev-parse", "HEAD"]), before);
        assert_eq!(repo.read(ROW), local);
        assert_eq!(
            repo.git(&["worktree", "list", "--porcelain"])
                .matches("worktree ")
                .count(),
            1
        );
    }
}
