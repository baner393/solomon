#!/usr/bin/env python3
"""Run one isolated, tool-free inference using the solomon Hermes profile."""
import contextlib
import json
import os
import sys
from pathlib import Path

def inference_home():
    if os.environ.get("SOLOMON_LLM_PROFILE_HOME"):
        return Path(os.environ["SOLOMON_LLM_PROFILE_HOME"]).expanduser().resolve()
    home=Path(os.environ.get("SOLOMON_HERMES_ROOT") or os.environ.get("HERMES_HOME", "~/.hermes")).expanduser().resolve()
    root=home.parent.parent if home.parent.name=="profiles" else home
    return root/"profiles/solomon"


def main():
    # Internal extraction is tool-free, not an interactive learning turn.
    os.environ["SOLOMON_LEARNING_HOOKS"] = "0"
    os.environ["HERMES_HOME"] = str(inference_home())
    request = json.load(sys.stdin)
    from hermes_cli.config import load_config
    from hermes_cli.runtime_provider import resolve_runtime_provider
    from run_agent import AIAgent

    model_config = load_config().get("model", {})
    if not isinstance(model_config, dict) or model_config.get("provider") != "openai-codex":
        raise RuntimeError("solomon 主模型不是 openai-codex；请先检查 Hermes 模型配置")
    model = model_config.get("default")
    if not model:
        raise RuntimeError("solomon 未配置默认模型")
    runtime = resolve_runtime_provider(requested="openai-codex", target_model=model)
    agent = AIAgent(
        api_key=runtime.get("api_key"), base_url=runtime.get("base_url"),
        provider=runtime.get("provider"), requested_provider=runtime.get("requested_provider"),
        api_mode=runtime.get("api_mode"), credential_pool=runtime.get("credential_pool"),
        model=model, enabled_toolsets=[], quiet_mode=True, skip_context_files=True,
        skip_memory=True, skip_background_review=True, max_iterations=1,
        fallback_model=None, max_tokens=request.get("max_tokens"),
    )
    agent.tools = []
    agent.valid_tool_names = set()
    agent.suppress_status_output = True
    try:
        result = agent.run_conversation(request["user"], system_message=request.get("system"))
        if result.get("error") or result.get("partial") or not result.get("final_response"):
            raise RuntimeError(str(result.get("error") or "Hermes 返回空响应或未完成"))
        return result["final_response"]
    finally:
        agent.close()

if __name__ == "__main__":
    try:
        with contextlib.redirect_stdout(sys.stderr):
            response = main()
        print(json.dumps({"content": response}, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        sys.exit(1)
