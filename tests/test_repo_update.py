"""Regression coverage for preserving old notes and retrying interrupted repo updates."""

import os
from pathlib import Path
import sqlite3
import sys

import pytest

from solomon import cli, config, repo_digest, repo_update


def test_repo_update_keeps_history_and_resumes_index(tmp_path, monkeypatch, capsys):
    vault = tmp_path / "vault"
    repo = tmp_path / "source"
    repo.mkdir()
    page = vault / "entities" / "演示项目.md"
    page.parent.mkdir(parents=True)
    original = "# 演示项目\n\n这里是手写经历与 [[原有链接]]。\n"
    page.write_text(original, encoding="utf-8")
    readme = repo / "README.md"
    guide = repo / "DEPLOY.md"
    readme.write_text("# 说明\n已在 WSL 完成部署。\n", encoding="utf-8")
    guide.write_text("# 验证\n启动后完成问答验证。\n", encoding="utf-8")

    monkeypatch.setattr(config, "VAULT", vault)
    monkeypatch.setattr(config, "PYTHON", sys.executable)
    monkeypatch.setenv("SOLOMON_FTS_DB", str(vault / ".kb"))
    monkeypatch.delenv("SOLOMON_PROJECTS_FILE", raising=False)
    monkeypatch.setenv("SOLOMON_REPO_LLM_BACKEND", "hermes-codex")
    monkeypatch.setenv("INGEST_LLM_BACKEND", "another-backend")
    answers = iter([
        {
            "events": [{
                "title": "完成 WSL 部署", "date": "2026-10-01", "status": "已验证",
                "body": "部署后完成问答验证。", "sources": ["README.md", "DEPLOY.md"],
            }],
            "current": {"部署": {
                "text": "服务运行在 WSL。", "source": "README.md", "quote": "已在 WSL 完成部署。",
            }},
        },
        {
            "events": [{
                "title": "评估云部署", "date": "", "status": "方案评估",
                "body": "准备测试云端。", "sources": ["DEPLOY.md"],
            }],
            "current": {},
        },
    ])
    model_calls = []

    def fake_llm(_system, user, *_args, **_kwargs):
        assert os.environ["INGEST_LLM_BACKEND"] == "hermes-codex"
        model_calls.append(user)
        return next(answers)

    monkeypatch.setattr(repo_digest, "llm_json", fake_llm)
    assert cli.main([
        "repo-register", "演示项目", "--page", "entities/演示项目.md",
        "--repo", str(repo), "--doc", "README.md", "--doc", "DEPLOY.md",
    ]) == 0
    assert cli.main(["repo-update", "演示项目"]) == 0
    modified = page.read_text(encoding="utf-8")
    assert "这里是手写经历与 [[原有链接]]。" in modified
    assert "服务运行在 WSL。" in modified
    history = list(vault.glob("entities/projects/*/history/*.md"))
    assert len(history) == 1
    assert "README.md" in history[0].read_text(encoding="utf-8")
    assert "DEPLOY.md" in history[0].read_text(encoding="utf-8")
    assert cli.main(["repo-update", "演示项目"]) == 0
    assert len(model_calls) == 1
    assert os.environ["INGEST_LLM_BACKEND"] == "another-backend"

    guide.write_text("# 验证\n启动后完成问答验证。\n开始评估云部署。\n", encoding="utf-8")
    index = repo_update._check_index

    def fail_index(*_args):
        raise RuntimeError("模拟索引中断")

    monkeypatch.setattr(repo_update, "_check_index", fail_index)
    assert cli.main(["repo-update", "演示项目"]) == 1
    assert "模拟索引中断" in capsys.readouterr().err
    updated_history = list(vault.glob("entities/projects/*/history/*.md"))
    assert len(updated_history) == 2
    with page.open("a", encoding="utf-8") as f:
        f.write("\n手工补充。")
    monkeypatch.setattr(repo_update, "_check_index", index)
    assert cli.main(["repo-update", "演示项目"]) == 0
    assert len(model_calls) == 2
    assert page.read_text(encoding="utf-8").endswith("手工补充。")
    assert set(vault.glob("entities/projects/*/history/*.md")) == set(updated_history)
    with sqlite3.connect(vault / ".kb" / "kb_fts.db") as conn:
        indexed = {Path(row[0]) for row in conn.execute("SELECT path FROM kb_pages")}
    assert indexed == {path.relative_to(vault) for path in [page, *updated_history]}


def test_repo_update_compares_complete_long_existing_page(monkeypatch):
    import json
    page = "# 项目经历\n" + "这里是需要保留的原始项目经历。\n" * 5000
    seen = []
    def fake_model(_system, user, *_args, **_kwargs):
        seen.append(json.loads(user)["project_page"])
        return {"events": [], "current": {}}
    monkeypatch.setattr(repo_digest, "llm_json", fake_model)
    result = repo_digest.summarize("long-project", page, {}, {"README.md": "新版说明"}, [])
    assert seen == [page]
    assert result == {"events": [], "current": {}}
