"""Write data/experiments/arms.json for the deployed reference arms.

Run from the repo root with AWS credentials in the shell, after deploying the arms
and setting the web arm's run ID (deploy_arm.sh --run-id):

    python3 scripts/experiments/write_arms.py

Reads only, from AWS: each arm runtime's ARN (`agentcore status`), its container
image and that image's digest (AgentCore, then ECR), and the web arm's run ID (its
Lambda). Writes r-sg and r-web, plus r-web-blocked if the web Lambda is deployed
with blocking on. Run it again after redeploying a runtime or changing the run ID.
"""

import json
import os
import subprocess
import sys

ARMS_FILE = "scripts/evaluation/plan-generation/data/experiments/arms.json"
GRAPH_VERSION_FILE = "mcp-servers/service-graph/src/UPSTREAM.json"

# label -> (runtime in agentcore.json, its prompt, graph variant, web Lambda or None)
ARMS = {
    "r-sg": ("plannerBaselineGraph", "./system_prompt.md", ["baseline"], None),
    "r-web": (
        "plannerBaselineWeb",
        "./prompts/baseline-web.md",
        ["web-only"],
        "sg-exp-baseline-web",
    ),
}


def run(*args, cwd=None):
    out = subprocess.run(list(args), capture_output=True, text=True, cwd=cwd)
    if out.returncode:
        sys.exit(f"error: {' '.join(args[:4])}: {out.stderr.strip()}")
    return out.stdout.strip()


def runtime_arns():
    status = json.loads(run("agentcore", "status", "--json", cwd="agentcore"))
    return {
        r["name"]: r["arn"]
        for r in status["resources"]
        if r.get("resourceType") == "runtime" and r.get("arn")
    }


def image_digest(runtime_arn):
    runtime_id = runtime_arn.rsplit("/", 1)[1]
    uri = run(
        "aws", "bedrock-agentcore-control", "get-agent-runtime",
        "--agent-runtime-id", runtime_id,
        "--query", "agentRuntimeArtifact.containerConfiguration.containerUri",
        "--output", "text",
    )  # fmt: skip
    if "@sha256:" in uri:
        return uri.split("@", 1)[1]
    repo, tag = uri.split("/", 1)[1].rsplit(":", 1)
    digest = run(
        "aws", "ecr", "describe-images", "--repository-name", repo,
        "--image-ids", f"imageTag={tag}",
        "--query", "imageDetails[0].imageDigest", "--output", "text",
    )  # fmt: skip
    if not digest.startswith("sha256:"):
        sys.exit(f"error: no image digest for {repo}:{tag}, got {digest!r}")
    return digest


def web_settings(lambda_name):
    env = (
        json.loads(
            run(
                "aws",
                "lambda",
                "get-function-configuration",
                "--function-name",
                lambda_name,
                "--query",
                "Environment.Variables",
                "--output",
                "json",
            )  # fmt: skip
        )
        or {}
    )
    run_id = env.get("WEB_CACHE_RUN_ID")
    if not run_id:
        sys.exit(f"error: {lambda_name} has no WEB_CACHE_RUN_ID; deploy it with --run-id first")
    return run_id, env.get("GRAPH_BLOCK_STEP_BY_STEP") == "true"


def model_id(runtime):
    spec = json.load(open("agentcore/agentcore.json"))
    env = next(r for r in spec["runtimes"] if r["name"] == runtime).get("envVars", [])
    return next(v["value"] for v in env if v["name"] == "ANTHROPIC_MODEL")


def main():
    with open(GRAPH_VERSION_FILE) as f:
        graph_version = f"sha256:{json.load(f)['graph_data_sha256']}"
    arns = runtime_arns()
    arms = {}
    for label, (runtime, prompt, variant, web_lambda) in ARMS.items():
        if runtime not in arns:
            sys.exit(f"error: runtime {runtime} isn't deployed (agentcore status)")
        arm = {
            "runtime_arn": arns[runtime],
            "variant": variant,
            "blocked": False,
            "prompt_path": prompt,
            "image_digest": image_digest(arns[runtime]),
            "model_id": model_id(runtime),
            "graph_version": graph_version,
        }
        if web_lambda:
            run_id, blocked = web_settings(web_lambda)
            arm["web_cache_run_id"] = run_id
            if blocked:  # blocked and unblocked runs share the runtime and Lambda
                label = f"{label}-blocked"
                arm["blocked"] = True
        arms[label] = arm

    # Keep an arm this run didn't write (e.g. r-web while the Lambda is blocked).
    if os.path.exists(ARMS_FILE):
        with open(ARMS_FILE) as f:
            arms = {**json.load(f), **arms}
    os.makedirs(os.path.dirname(ARMS_FILE), exist_ok=True)
    with open(ARMS_FILE, "w") as f:
        json.dump(arms, f, indent=2)
        f.write("\n")
    print(f"wrote {ARMS_FILE}")
    for label, arm in arms.items():
        run_id = f", run id {arm['web_cache_run_id']}" if "web_cache_run_id" in arm else ""
        print(f"  {label}: {arm['image_digest']}{run_id}")


if __name__ == "__main__":
    main()
