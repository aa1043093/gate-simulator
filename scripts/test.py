"""Run simulator regression suites against the compiled viewers."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import os
import subprocess

from common import ROOT

MODELS = ("eg40", "eg7000", "eg30")
SUITES = ("traffic", "control-errors", "log", "replay", "reflective", "spatial-audio",
          "station-party", "audit", "station", "concourse", "detection-monitor", "gate-regressions", "gate-flow")


def test_model(model):
    for suite in args.suite or SUITES:
        print(f"[{model}] {suite}", flush=True)
        result = subprocess.run(
            ["node", "tests/check_simulation.cjs", "--" + suite],
            cwd=ROOT, env={**os.environ, "GATE_MODEL": model},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )
        if result.returncode:
            raise RuntimeError(f"{model} / {suite} failed\n{result.stdout[-8000:]}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=MODELS)
    parser.add_argument("--suite", choices=SUITES, action="append")
    args = parser.parse_args()
    models = [args.model] if args.model else MODELS
    subprocess.run(["node", "tests/check_error_lifetime.cjs"], cwd=ROOT, check=True)
    with ThreadPoolExecutor(max_workers=len(models)) as pool:
        list(pool.map(test_model, models))
    print(f"Passed {len(models) * len(args.suite or SUITES)} model suites + error lifetime")
