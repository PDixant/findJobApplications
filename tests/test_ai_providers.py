"""Active AI provider routes Convert/fit tool calls to Anthropic, Gemini, OpenAI, or Ollama."""
from __future__ import annotations

import pytest

from jobwatcher import ai
from jobwatcher import keys as keystore


@pytest.fixture
def cfg(tmp_path, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "anthropic-key")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    return {
        "postings_db": str(tmp_path / "postings.db"),
        "ai": {"monthly_limit": 0, "active_ai": "anthropic", "model": "claude-sonnet-5-5",
               "score_new_matches": True, "ollama_base": "http://127.0.0.1:11434/v1"},
    }


def _payload():
    return {
        "model": "ignored",
        "max_tokens": 1000,
        "system": "Edit the resume.",
        "tools": [ai.tool_def("save_resume", "Save it.", {
            "type": "object",
            "required": ["tex", "verdict", "numbers_to_find"],
            "properties": {
                "tex": {"type": "string"},
                "verdict": {"type": "string", "enum": ["APPLY", "STRETCH", "SKIP"]},
                "numbers_to_find": {"type": "array", "items": {"type": "string"}},
            },
        })],
        "tool_choice": {"type": "auto"},
        "messages": [{"role": "user", "content": [{"type": "text", "text": "Base resume (.tex):\n\\begin{document}x\\end{document}"}]}],
    }


class _Resp:
    def __init__(self, status, body):
        self.status_code = status
        self._body = body

    def json(self):
        return self._body


def test_model_for_picks_provider_defaults(cfg):
    assert ai.model_for(cfg) == "claude-sonnet-5-5"
    cfg["ai"]["model"] = "claude-sonnet-4-5"  # retired → current Sonnet
    assert ai.model_for(cfg) == "claude-sonnet-5-5"
    cfg["ai"]["model"] = "claude-haiku-5-5"
    assert ai.model_for(cfg) == "claude-haiku-5-5"
    cfg["ai"]["active_ai"] = "gemini"
    cfg["ai"]["model"] = "claude-sonnet-5-5"
    assert ai.model_for(cfg) == "gemini-3.6-flash"
    cfg["ai"]["model"] = "gemini-2.0-flash"  # retired → current default
    assert ai.model_for(cfg) == "gemini-3.6-flash"
    cfg["ai"]["model"] = "gemini-3.5-flash-lite"
    assert ai.model_for(cfg) == "gemini-3.5-flash-lite"
    cfg["ai"]["active_ai"] = "openai"
    cfg["ai"]["model"] = "claude-sonnet-5-5"  # wrong family → OpenAI default
    assert ai.model_for(cfg) == "gpt-4o-mini"
    cfg["ai"]["active_ai"] = "ollama"
    assert ai.model_for(cfg) == "qwen2.5"
    cfg["ai"]["model"] = "qwen2.5:14b"
    assert ai.model_for(cfg) == "qwen2.5:14b"


def test_ollama_needs_no_api_key(cfg):
    cfg["ai"]["active_ai"] = "ollama"
    assert keystore.ai_key_set(cfg) is True
    assert ai._key(cfg) == "ollama"


def test_gemini_tool_call_reads_function_args(cfg, monkeypatch):
    cfg["ai"]["active_ai"] = "gemini"
    ai.give_consent(cfg)
    captured = {}

    def post(url, json=None, timeout=0, headers=None):
        captured["url"] = url
        captured["json"] = json
        captured["headers"] = headers
        return _Resp(200, {
            "candidates": [{"content": {"parts": [{"functionCall": {
                "name": "save_resume",
                "args": {"tex": "\\begin{document}Hi\\end{document}", "verdict": "APPLY", "numbers_to_find": []},
            }}]}}],
        })

    monkeypatch.setattr(ai.requests, "post", post)
    out = ai.request_tool(cfg, _payload())
    assert "gemini-3.6-flash:generateContent" in captured["url"]
    assert captured["headers"]["x-goog-api-key"] == "gemini-key"
    assert captured["json"]["toolConfig"]["functionCallingConfig"]["mode"] == "ANY"
    assert out["tex"].startswith("\\begin{document}")
    assert out["verdict"] == "APPLY"


def test_openai_tool_call_reads_tool_arguments(cfg, monkeypatch):
    cfg["ai"]["active_ai"] = "openai"
    ai.give_consent(cfg)
    captured = {}

    def post(url, json=None, timeout=0, headers=None):  # noqa: A002 — matches requests.post
        captured["url"] = url
        captured["body"] = json
        args = {"tex": "\\begin{document}Hi\\end{document}", "verdict": "STRETCH", "numbers_to_find": ["headcount"]}
        return _Resp(200, {
            "choices": [{"message": {"tool_calls": [{"function": {
                "name": "save_resume", "arguments": __import__("json").dumps(args),
            }}]}}],
        })

    monkeypatch.setattr(ai.requests, "post", post)
    out = ai.request_tool(cfg, _payload())
    assert captured["url"].endswith("/v1/chat/completions")
    assert captured["body"]["model"] == "gpt-4o-mini"
    assert out["verdict"] == "STRETCH" and out["numbers_to_find"] == ["headcount"]


def test_ollama_tool_call_uses_local_base(cfg, monkeypatch):
    cfg["ai"]["active_ai"] = "ollama"
    cfg["ai"]["model"] = "qwen2.5"
    cfg["ai"]["ollama_base"] = "http://127.0.0.1:11434/v1"
    ai.give_consent(cfg)
    captured = {}

    def post(url, json=None, timeout=0, headers=None):  # noqa: A002
        captured["url"] = url
        captured["body"] = json
        args = {"tex": "\\begin{document}Local\\end{document}", "verdict": "APPLY", "numbers_to_find": []}
        return _Resp(200, {
            "message": {"tool_calls": [{"function": {
                "name": "save_resume", "arguments": args,
            }}]},
        })

    monkeypatch.setattr(ai.requests, "post", post)
    out = ai.request_tool(cfg, _payload())
    assert captured["url"] == "http://127.0.0.1:11434/api/chat"
    assert captured["body"]["model"] == "qwen2.5"
    assert captured["body"]["options"]["num_ctx"] >= 16384
    assert out["verdict"] == "APPLY" and "Local" in out["tex"]


def test_test_ollama_picks_installed_when_configured_missing(cfg, monkeypatch):
    cfg["ai"]["active_ai"] = "ollama"
    cfg["ai"]["model"] = "qwen2.5"

    def get(url, timeout=0):
        assert url.endswith("/v1/models")
        return _Resp(200, {"data": [{"id": "mimo-cline:latest"}, {"id": "llama3.1:latest"}]})

    monkeypatch.setattr(ai.requests, "get", get)
    ok, message, model, ids = ai.test_ollama(cfg)
    assert ok is True
    assert model == "llama3.1:latest"  # prefer llama3.1 over mimo when qwen missing
    assert "llama3.1:latest" in ids
    assert "qwen2.5" in message and "llama3.1:latest" in message


def test_prefer_ollama_keeps_installed_preferred(cfg):
    ids = ["mimo-cline:latest", "llama3.1:latest", "mimo-v2.6:9b-q4_K_M"]
    assert ai.prefer_ollama_model(ids, "mimo-cline:latest") == "mimo-cline:latest"
    assert ai.prefer_ollama_model(ids, "claude-sonnet-5-5") == "llama3.1:latest"
    assert ai.resolve_model_for_provider(
        {**cfg, "ai": {**cfg["ai"], "active_ai": "ollama", "model": "claude-sonnet-5-5"}},
        "ollama", ollama_ids=ids,
    ) == "llama3.1:latest"
    assert ai.resolve_model_for_provider(
        {**cfg, "ai": {**cfg["ai"], "active_ai": "anthropic", "model": "mimo-cline:latest"}},
        "anthropic",
    ) == "claude-sonnet-5-5"


def test_ollama_recovers_unescaped_latex_tool_arguments(cfg, monkeypatch):
    """Local models often emit \\begin/\\end with one backslash, which json.loads rejects."""
    cfg["ai"]["active_ai"] = "ollama"
    cfg["ai"]["model"] = "qwen2.5"
    ai.give_consent(cfg)
    raw = '{"tex": "\\documentclass{article}\\begin{document}Local\\end{document}", "verdict": "APPLY", "numbers_to_find": []}'

    def post(url, json=None, timeout=0, headers=None):  # noqa: A002
        return _Resp(200, {
            "message": {"tool_calls": [{"function": {
                "name": "save_resume", "arguments": raw,
            }}]},
        })

    monkeypatch.setattr(ai.requests, "post", post)
    out = ai.request_tool(cfg, _payload())
    assert "\\begin{document}" in out["tex"]
    assert "Local" in out["tex"]
    assert out["verdict"] == "APPLY"


def test_ollama_reads_latex_from_message_when_tool_args_empty(cfg, monkeypatch):
    cfg["ai"]["active_ai"] = "ollama"
    cfg["ai"]["model"] = "qwen2.5"
    ai.give_consent(cfg)

    def post(url, json=None, timeout=0, headers=None):  # noqa: A002
        return _Resp(200, {
            "message": {
                "content": "```latex\n\\documentclass{article}\\begin{document}From text\\end{document}\n```",
                "tool_calls": [{"function": {"name": "save_resume", "arguments": "{}"}}],
            },
        })

    monkeypatch.setattr(ai.requests, "post", post)
    out = ai.request_tool(cfg, _payload())
    assert "From text" in out["tex"]
    assert "\\begin{document}" in out["tex"]


def test_repair_resume_tex_restores_json_backspace_begin():
    broken = "\x08egin{document}Hi\\end{document}"
    assert "\\begin{document}" in ai.repair_resume_tex(broken)


def test_convert_rules_keep_page_count_and_bullets():
    rules = ai.DEFAULT_RESUME_RULES + "\n" + ai.CONVERT_LAYOUT_RULES
    assert "2-page resume stays 2 pages" in rules
    assert "Do not rewrite" in rules or "Do not rewrite bullet text" in rules
    assert "One page." not in ai.DEFAULT_RESUME_RULES


def test_stamp_and_read_convert_meta():
    tex = "\\documentclass{article}\n\\begin{document}Hi\\end{document}\n"
    stamped = ai.stamp_convert_meta(tex, provider="ollama", model="qwen2.5:7b", pages=2)
    assert stamped.startswith("% Pathfinder convert: provider=ollama model=qwen2.5:7b pages=2")
    meta = ai.read_convert_meta(stamped)
    assert meta["provider"] == "ollama" and meta["model"] == "qwen2.5:7b" and meta["pages"] == "2"
    again = ai.stamp_convert_meta(stamped, provider="ollama", model="qwen2.5:14b", pages=2)
    assert again.count("% Pathfinder convert:") == 1
    assert "qwen2.5:14b" in again


def test_apply_convert_replacements_retargets_headline_only():
    base = "HEADLINE FULL-STACK SOFTWARE ENGINEER\nSoftware\n\\item Built React apps.\n"
    tex, applied, skipped = ai.apply_convert_replacements(base, [
        {"find": "full-stack software engineer", "replace": "SOFTWARE ENGINEER"},
        {"find": "\\item Built React apps.", "replace": "\\item Built IAM."},
        {"find": "FULL-STACK SOFTWARE ENGINEER", "replace": "IDENTITY ACCESS ENGINEER"},
    ])
    assert tex.startswith("HEADLINE SOFTWARE ENGINEER") and "Built React apps." in tex
    assert "IDENTITY" not in tex and "ACCESS ENGINEER" not in tex
    assert applied == ["full-stack software engineer"]
    assert skipped


def test_layout_drift_flags_dropped_sections_and_bullets():
    base = "\\section{Summary}\n\\section{Experience}\n\\item one\n\\item two\n"
    short = "\\section{Experience}\n\\item one\n"
    issues = ai.layout_drift(base, short)
    assert any("Summary" in i for i in issues)
    assert any("bullets" in i for i in issues)
    assert ai.layout_drift(base, base) == []
    rewritten = "\\section{Summary}\n\\section{Experience}\n\\item changed one\n\\item two\n"
    assert any("rewrote" in i for i in ai.layout_drift(base, rewritten))


def test_ollama_convert_asks_for_large_context(cfg, monkeypatch):
    cfg["ai"]["active_ai"] = "ollama"
    cfg["ai"]["model"] = "qwen2.5"
    ai.give_consent(cfg)
    captured = {}

    def post(url, json=None, timeout=0, headers=None):  # noqa: A002
        captured["url"] = url
        captured["body"] = json
        args = {"tex": "\\begin{document}Local\\end{document}", "verdict": "APPLY", "numbers_to_find": []}
        return _Resp(200, {
            "message": {"tool_calls": [{"function": {
                "name": "save_resume", "arguments": args,
            }}]},
        })

    monkeypatch.setattr(ai.requests, "post", post)
    ai.request_tool(cfg, _payload())
    assert captured["url"].endswith("/api/chat")
    assert captured["body"]["options"]["num_ctx"] >= 16384
    assert captured["body"]["options"]["num_predict"] >= 1000
