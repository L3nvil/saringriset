"""Export a fine-tuned SciBERT checkpoint to INT8-quantized ONNX.

Usage:
    python ml/export_onnx.py \
        --model-dir ml/artifacts/scibert_pubmed \
        --output ml/artifacts/scibert_int8.onnx

The exporter writes an inference bundle next to the ONNX file:

    scibert_int8.onnx
    tokenizer.json
    config.json
    label_map.json
    export_metadata.json

``backend/app/inference.py`` loads that bundle as tier 1.  Dynamic INT8
quantization is applied with ONNX Runtime; it is CPU-friendly and does not
require calibration data.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROLES = ["BACKGROUND", "OBJECTIVE", "METHODS", "RESULTS", "CONCLUSIONS"]


def _log(message: str) -> None:
    print(f"[export] {message}", flush=True)


def _save_tokenizer(tokenizer: Any, destination: Path) -> Path:
    destination.mkdir(parents=True, exist_ok=True)
    tokenizer.save_pretrained(str(destination))
    tokenizer_json = destination / "tokenizer.json"
    if not tokenizer_json.exists():
        # Slow tokenizers do not always write tokenizer.json; force the fast
        # backend representation when possible.
        try:
            from tokenizers import Tokenizer

            backend = getattr(tokenizer, "backend_tokenizer", None)
            if backend is not None:
                (destination / "tokenizer.json").write_text(backend.to_str())
            else:
                Tokenizer.from_file(str(destination / "vocab.txt"))
        except Exception as exc:  # pragma: no cover - unusual tokenizer
            raise RuntimeError(
                "Tokenizer tidak menghasilkan tokenizer.json. Gunakan AutoTokenizer(..., use_fast=True)."
            ) from exc
    return tokenizer_json


def _label_map(model_dir: Path, model: Any) -> list[str]:
    label_path = model_dir / "label_map.json"
    if label_path.exists():
        payload = json.loads(label_path.read_text())
        labels = payload.get("labels", payload) if isinstance(payload, dict) else payload
        if isinstance(labels, list) and len(labels) == len(ROLES):
            return [str(label).upper() if str(label).upper() in ROLES else label for label in labels]
    config_map = getattr(model.config, "id2label", {}) or {}
    if len(config_map) == len(ROLES):
        ordered = [config_map[index] for index in sorted(config_map)]
        return [str(label).upper() for label in ordered]
    return list(ROLES)


def _export_float_onnx(
    torch,
    model,
    inputs: tuple,
    destination: Path,
    input_names: list[str],
    dynamic_axes: dict,
    opset: int,
) -> str:
    """Export with the legacy exporter, falling back to the TorchDynamo path."""
    try:
        torch.onnx.export(
            model,
            inputs,
            str(destination),
            input_names=input_names,
            output_names=["logits"],
            dynamic_axes=dynamic_axes,
            opset_version=opset,
            do_constant_folding=True,
            dynamo=False,
        )
        return "legacy"
    except Exception as legacy_error:
        destination.unlink(missing_ok=True)
        try:
            import onnxscript  # noqa: F401
        except Exception as exc:
            raise RuntimeError(
                "Legacy ONNX exporter failed and onnxscript is missing for the Dynamo "
                f"fallback. Legacy error: {legacy_error}"
            ) from exc
        try:
            torch.onnx.export(
                model,
                inputs,
                str(destination),
                input_names=input_names,
                output_names=["logits"],
                dynamic_axes=dynamic_axes,
                opset_version=opset,
                dynamo=True,
            )
            return "dynamo"
        except Exception as dynamo_error:
            raise RuntimeError(
                f"Both ONNX exporters failed. Legacy: {legacy_error}; Dynamo: {dynamo_error}"
            ) from dynamo_error


def export(
    model_dir: Path,
    output: Path,
    *,
    max_length: int = 128,
    opset: int = 17,
    quantize: bool = True,
    keep_float: bool = False,
) -> dict[str, Any]:
    try:
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer
    except Exception as exc:  # pragma: no cover
        raise RuntimeError("Butuh torch + transformers: pip install -r ml/requirements-ml.txt") from exc

    if not (model_dir / "config.json").exists():
        raise FileNotFoundError(
            f"Checkpoint tidak ditemukan di {model_dir}. Jalankan training SciBERT terlebih dahulu "
            "(lihat README bagian Colab) atau arahkan --model-dir ke checkpoint yang benar."
        )

    output = output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    _log(f"loading checkpoint {model_dir}")
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir), use_fast=True)
    model = AutoModelForSequenceClassification.from_pretrained(str(model_dir))
    model.eval()
    labels = _label_map(model_dir, model)
    _log(f"labels: {labels}")

    sample_texts = [
        "This study aimed to evaluate the effect of the intervention among older adults.",
        "Results showed a significant reduction in symptoms (p < 0.001).",
    ]
    encoded = tokenizer(
        sample_texts,
        padding="max_length",
        truncation=True,
        max_length=max_length,
        return_tensors="pt",
    )
    input_names = ["input_ids", "attention_mask"]
    inputs = [encoded["input_ids"], encoded["attention_mask"]]
    if "token_type_ids" in encoded:
        input_names.append("token_type_ids")
        inputs.append(encoded["token_type_ids"])

    float_path = output.with_name(output.stem.replace("_int8", "_fp32") + ".onnx")
    _log(f"exporting float ONNX to {float_path}")
    dynamic_axes = {
        **{name: {0: "batch", 1: "sequence"} for name in input_names},
        "logits": {0: "batch"},
    }
    with torch.inference_mode():
        exporter_mode = _export_float_onnx(
            torch,
            model,
            tuple(inputs),
            float_path,
            input_names,
            dynamic_axes,
            opset,
        )
    _log(f"float export used {exporter_mode} exporter")

    quantized_path = output if quantize else float_path
    if quantize:
        try:
            from onnxruntime.quantization import QuantType, quantize_dynamic
        except Exception as exc:  # pragma: no cover
            raise RuntimeError("Butuh onnxruntime + onnx untuk kuantisasi INT8.") from exc
        _log("quantizing weights to INT8 (dynamic)")
        quantize_dynamic(
            model_input=str(float_path),
            model_output=str(output),
            weight_type=QuantType.QUInt8,
            per_channel=False,
            reduce_range=False,
        )
    if not keep_float and float_path != quantized_path and float_path.exists():
        float_path.unlink()

    # Copy the inference bundle next to the ONNX file.
    bundle_dir = output.parent
    _save_tokenizer(tokenizer, bundle_dir)
    model.config.save_pretrained(str(bundle_dir))
    (bundle_dir / "label_map.json").write_text(json.dumps({"labels": labels}, indent=2))

    # Validate ONNX Runtime against PyTorch top-1 predictions.
    try:
        import numpy as np
        import onnxruntime as ort

        _log("validating ONNX Runtime output")
        session = ort.InferenceSession(str(quantized_path), providers=["CPUExecutionProvider"])
        encoder = tokenizer(
            sample_texts,
            padding=True,
            truncation=True,
            max_length=max_length,
            return_tensors="np",
        )
        feeds = {
            "input_ids": encoder["input_ids"].astype(np.int64),
            "attention_mask": encoder["attention_mask"].astype(np.int64),
        }
        if "token_type_ids" in encoder and "token_type_ids" in {item.name for item in session.get_inputs()}:
            feeds["token_type_ids"] = encoder["token_type_ids"].astype(np.int64)
        onnx_logits = session.run(None, feeds)[0]
        with torch.inference_mode():
            torch_logits = model(**encoded).logits.cpu().numpy()
        agreement = float(np.mean(np.argmax(onnx_logits, axis=-1) == np.argmax(torch_logits, axis=-1)))
        max_abs_diff = float(np.max(np.abs(onnx_logits - torch_logits)))
        validation = {
            "top1_agreement": agreement,
            "max_abs_diff": max_abs_diff,
            "sample_predictions": [labels[int(index)] for index in np.argmax(onnx_logits, axis=-1)],
        }
        _log(f"validation: top-1 agreement={agreement:.3f}, max |diff|={max_abs_diff:.4f}")
    except Exception as exc:  # pragma: no cover - validation is best effort
        _log(f"warning: validation skipped ({exc})")
        validation = {"error": str(exc)}

    size_mb = quantized_path.stat().st_size / (1024 * 1024)
    metadata = {
        "exported_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "source_checkpoint": str(model_dir),
        "onnx_file": quantized_path.name,
        "quantization": "dynamic-int8" if quantize else "none",
        "exporter": exporter_mode,
        "opset": opset,
        "max_length": max_length,
        "labels": labels,
        "size_mb": round(size_mb, 2),
        "validation": validation,
        "runtime": {
            "python": sys.version.split()[0],
            "torch": torch.__version__,
        },
    }
    (bundle_dir / "export_metadata.json").write_text(json.dumps(metadata, indent=2))
    _log(f"done: {quantized_path} ({size_mb:.1f} MB)")
    _log(f"bundle: {bundle_dir}")
    return metadata


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Export SciBERT to INT8 ONNX for CPU inference.")
    parser.add_argument("--model-dir", default="ml/artifacts/scibert_pubmed")
    parser.add_argument("--output", default="ml/artifacts/scibert_int8.onnx")
    parser.add_argument("--max-length", type=int, default=128)
    parser.add_argument("--opset", type=int, default=17)
    parser.add_argument("--no-quantize", action="store_true")
    parser.add_argument("--keep-float", action="store_true")
    args = parser.parse_args(argv)
    started = time.perf_counter()
    try:
        export(
            Path(args.model_dir),
            Path(args.output),
            max_length=args.max_length,
            opset=args.opset,
            quantize=not args.no_quantize,
            keep_float=args.keep_float,
        )
    except Exception as exc:
        print(f"[export] ERROR: {exc}", file=sys.stderr)
        return 1
    print(f"[export] completed in {time.perf_counter() - started:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
