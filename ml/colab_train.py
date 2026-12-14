"""One-command SciBERT training/export for a Google Colab GPU runtime.

This script is designed for the official Colab CLI
(https://github.com/googlecolab/google-colab-cli):

    uv tool install google-colab-cli
    colab new -s saringriset --gpu A100
    colab exec -s saringriset -f ml/colab_train.py
    colab download -s saringriset /content/saringriset_artifacts.zip ./artifacts.zip
    colab stop -s saringriset

Because ``colab exec -f`` only transfers the script itself, the script clones
the public repository into ``/content/saringriset`` when it is not already
inside a checkout.  It then runs the full benchmark, exports the trained
SciBERT checkpoints to INT8 ONNX, and zips the artifacts for download.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path


def run(command: list[str], cwd: Path | None = None, check: bool = True) -> int:
    print("+", " ".join(str(part) for part in command), flush=True)
    result = subprocess.run(command, cwd=str(cwd) if cwd else None, check=False)
    if check and result.returncode != 0:
        raise SystemExit(f"Command failed with exit code {result.returncode}: {' '.join(command)}")
    return result.returncode


def ensure_repo(workspace: Path, repo: str, ref: str) -> Path:
    try:
        local_root = Path(__file__).resolve().parent.parent
    except NameError:  # ``colab exec`` may not define __file__
        local_root = Path.cwd()
    if (local_root / "ml" / "train_benchmark.py").exists() and (local_root / ".git").exists():
        print(f"[colab] using existing checkout: {local_root}")
        return local_root
    if (workspace / "ml" / "train_benchmark.py").exists():
        print(f"[colab] using workspace: {workspace}")
        return workspace
    if workspace.exists():
        shutil.rmtree(workspace)
    run(["git", "clone", "--depth", "1", "--branch", ref, repo, str(workspace)])
    return workspace


def requirements(workspace: Path) -> None:
    del workspace
    checks = {
        "torch": "torch",
        "transformers": "transformers",
        "accelerate": "accelerate",
        "sklearn": "scikit-learn",
        "matplotlib": "matplotlib",
        "onnx": "onnx",
        "onnxruntime": "onnxruntime",
        "onnxscript": "onnxscript",
        "joblib": "joblib",
        "scipy": "scipy",
    }
    missing: list[str] = []
    for module, package in checks.items():
        try:
            __import__(module)
        except Exception:
            missing.append(package)
    try:
        import torch

        print(
            f"[colab] torch={torch.__version__} cuda={torch.cuda.is_available()} "
            f"device={torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'cpu'}"
        )
    except Exception:
        pass
    if missing:
        print(f"[colab] installing missing packages: {missing}")
        run([sys.executable, "-m", "pip", "install", "-q", *missing])


def package_artifacts(workspace: Path, output: Path) -> Path:
    artifacts = workspace / "ml" / "artifacts"
    output.parent.mkdir(parents=True, exist_ok=True)
    include: list[Path] = []
    for pattern in (
        "metrics*.json",
        "benchmark_table.md",
        "*.png",
        "*.joblib",
        "*_int8.onnx",
        "tokenizer.json",
        "vocab.txt",
        "label_map.json",
        "config.json",
        "export_metadata.json",
        "training_metrics.json",
        "**/training_metrics.json",
        "**/tokenizer.json",
        "**/config.json",
        "**/label_map.json",
    ):
        include.extend(artifacts.glob(pattern))
    unique = sorted({path.resolve() for path in include if path.is_file()})
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in unique:
            archive.write(path, path.relative_to(artifacts))
    size_mb = output.stat().st_size / (1024 * 1024)
    print(f"[colab] packaged {len(unique)} files -> {output} ({size_mb:.1f} MB)")
    return output


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Colab GPU benchmark + ONNX export.")
    parser.add_argument("--repo", default="https://github.com/chandakapu/saringriset.git")
    parser.add_argument("--ref", default="main")
    parser.add_argument("--workspace", default="/content/saringriset")
    parser.add_argument("--dataset", default="both", choices=["pubmed", "csabstruct", "both", "synthetic"])
    parser.add_argument("--models", default="scibert")
    parser.add_argument("--epochs", type=float, default=3.0)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--max-length", type=int, default=96)
    parser.add_argument("--learning-rate", type=float, default=2e-5)
    parser.add_argument("--limit", type=int, default=None, help="Optional per-split cap for a quick GPU check.")
    parser.add_argument("--skip-export", action="store_true")
    parser.add_argument("--zip", default="/content/saringriset_artifacts.zip")
    args = parser.parse_args(argv)

    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    os.environ.setdefault("HF_HOME", "/content/hf")

    try:
        import torch

        print(f"[colab] CUDA available: {torch.cuda.is_available()}")
        if torch.cuda.is_available():
            print(f"[colab] GPU: {torch.cuda.get_device_name(0)}")
    except Exception:
        pass

    workspace = ensure_repo(Path(args.workspace), args.repo, args.ref)
    requirements(workspace)
    artifacts = workspace / "ml" / "artifacts"
    command = [
        sys.executable,
        str(workspace / "ml" / "train_benchmark.py"),
        "--mode",
        "full",
        "--dataset",
        args.dataset,
        "--models",
        args.models,
        "--epochs",
        str(args.epochs),
        "--batch-size",
        str(args.batch_size),
        "--max-length",
        str(args.max_length),
        "--learning-rate",
        str(args.learning_rate),
        "--artifacts-dir",
        str(artifacts),
        "--data-dir",
        str(workspace / "ml" / "data"),
    ]
    if args.limit:
        command.extend(["--limit", str(args.limit)])
    run(command, cwd=workspace)

    if not args.skip_export:
        for dataset in ("pubmed", "csabstruct"):
            model_dir = artifacts / f"scibert_{dataset}"
            if not (model_dir / "config.json").exists():
                continue
            if dataset == "pubmed":
                # Tier 1 default: backend/app/config.py looks for this bundle.
                output = artifacts / "scibert_int8.onnx"
            else:
                output = artifacts / f"scibert_{dataset}_bundle" / "scibert_int8.onnx"
            run(
                [
                    sys.executable,
                    str(workspace / "ml" / "export_onnx.py"),
                    "--model-dir",
                    str(model_dir),
                    "--output",
                    str(output),
                    "--max-length",
                    "128",
                ],
                cwd=workspace,
                check=False,
            )

    package_artifacts(workspace, Path(args.zip))
    print("\n[colab] Download the artifacts with:")
    print(f"    colab download -s <session> {args.zip} ./saringriset_artifacts.zip")
    print("[colab] Then run `colab stop -s <session>` to release the GPU.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
