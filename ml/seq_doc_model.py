"""True document-level sequential sentence classifier with explicit [SEP] boundaries.

Architecture (inspired by Cohan et al., 2019, upgraded for modern backbones):
1. Each abstract is tokenized as ``[CLS] s_0 [SEP] s_1 [SEP] ... s_{m-1} [SEP]``
   so self-attention sees the full discourse context with explicit sentence
   delimiters (works cleanly for SciBERT, RoBERTa, DeBERTa-v3, ModernBERT).
2. A learned weighted sum of the last 4 encoder layers feeds three sentence
   views per sentence: mean-pool over sentence tokens, learned attention-pool
   over sentence tokens, and the trailing ``[SEP]`` boundary token, concatenated
   with 5 document-position features.
3. A 2-layer bidirectional GRU with residual connection + LayerNorm models
   inter-sentence rhetorical transitions across the abstract.
4. Multi-sample dropout (5 masks) produces well-calibrated logits over the 5
   canonical rhetorical roles.
5. Optional annotator-confidence weighting (``conf_power``) down-weights noisy
   crowdsourced labels in CSAbstruct train while keeping every sentence in the
   input context window (zero test leakage).
"""
from __future__ import annotations

import json
import math
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset

from data_loader import ROLES, DatasetBundle, DatasetSplit

NUM_POS_FEATURES = 5


def grouped_document_indices(split: DatasetSplit) -> list[list[int]]:
    """Group sentence indices by document ID preserving original document order."""
    buckets: dict[str, list[int]] = {}
    order: list[str] = []
    paper_ids = split.paper_ids or [str(i) for i in range(len(split))]
    for idx, paper_id in enumerate(paper_ids):
        key = str(paper_id)
        if key not in buckets:
            buckets[key] = []
            order.append(key)
        buckets[key].append(idx)
    return [buckets[key] for key in order]


def _special_token_ids(tokenizer) -> tuple[int, int, int, int]:
    cls_id = tokenizer.cls_token_id
    if cls_id is None:
        cls_id = tokenizer.bos_token_id
    sep_id = tokenizer.sep_token_id
    if sep_id is None:
        sep_id = tokenizer.eos_token_id
    pad_id = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else 0
    unk_id = tokenizer.unk_token_id if tokenizer.unk_token_id is not None else sep_id
    if cls_id is None or sep_id is None:
        raise ValueError("Tokenizer must define cls/bos and sep/eos token IDs.")
    return int(cls_id), int(sep_id), int(pad_id), int(unk_id)


def build_document_windows(
    tokenizer,
    split: DatasetSplit,
    max_length: int = 512,
    conf_power: float = 0.0,
    class_norm_conf: bool = False,
) -> list[dict[str, Any]]:
    """Build [CLS] s_0 [SEP] s_1 [SEP] ... windows for every document in ``split``.

    Every sentence in ``split`` appears with a valid ``global_idx >= 0`` in
    exactly one window, guaranteeing 1-to-1 alignment with ``split.sentences``.
    Long documents (> max_length tokens) split across windows with a 1-sentence
    masked context overlap (``global_idx = -1, label = -100``).
    """
    cls_id, sep_id, _, unk_id = _special_token_ids(tokenizer)
    max_sent_tokens = min(140, max(16, max_length - 4))
    confs = split.confidences
    class_mean_w = np.ones(len(ROLES), dtype=np.float64)
    if class_norm_conf and confs is not None and conf_power > 0.0:
        labels_arr = np.asarray(split.labels, dtype=int)
        raw_w = np.asarray(confs, dtype=np.float64) ** conf_power
        for cls_idx in range(len(ROLES)):
            cls_mask = labels_arr == cls_idx
            if cls_mask.any():
                class_mean_w[cls_idx] = max(float(raw_w[cls_mask].mean()), 1e-4)
    windows: list[dict[str, Any]] = []

    for doc_indices in grouped_document_indices(split):
        doc_len = len(doc_indices)
        tok_sents: list[list[int]] = []
        for idx in doc_indices:
            ids = tokenizer.encode(split.sentences[idx], add_special_tokens=False)
            if not ids:
                ids = [unk_id]
            elif len(ids) > max_sent_tokens:
                ids = ids[:max_sent_tokens]
            tok_sents.append(ids)

        cursor = 0
        while cursor < doc_len:
            # Optional 1-sentence left context when continuing a split document.
            context_start = max(0, cursor - 1) if cursor > 0 else 0
            input_ids: list[int] = [cls_id]
            spans: list[tuple[int, int, int]] = []
            pos_feats: list[list[float]] = []
            labels: list[int] = []
            weights: list[float] = []
            global_idxs: list[int] = []

            if context_start < cursor:
                ctx_ids = tok_sents[context_start]
                # Only include left context if the current target sentence still fits.
                if 1 + len(ctx_ids) + 1 + len(tok_sents[cursor]) + 1 <= max_length:
                    start = len(input_ids)
                    input_ids.extend(ctx_ids)
                    end = len(input_ids)
                    sep_pos = end
                    input_ids.append(sep_id)
                    spans.append((start, end, sep_pos))
                    pos_feats.append(
                        [
                            context_start / max(doc_len - 1, 1),
                            1.0 if context_start == 0 else 0.0,
                            1.0 if context_start == doc_len - 1 else 0.0,
                            min(len(ctx_ids), 80) / 80.0,
                            min(doc_len, 20) / 20.0,
                        ]
                    )
                    labels.append(-100)
                    weights.append(0.0)
                    global_idxs.append(-1)

            added = 0
            while cursor < doc_len:
                sent_ids = tok_sents[cursor]
                if added > 0 and len(input_ids) + len(sent_ids) + 1 > max_length:
                    break
                if len(input_ids) + len(sent_ids) + 1 > max_length:
                    budget = max(1, max_length - len(input_ids) - 1)
                    sent_ids = sent_ids[:budget]
                start = len(input_ids)
                input_ids.extend(sent_ids)
                end = len(input_ids)
                sep_pos = end
                input_ids.append(sep_id)

                g_idx = doc_indices[cursor]
                conf = float(confs[g_idx]) if confs is not None else 1.0
                lbl = int(split.labels[g_idx])
                weight = float(conf ** conf_power) if conf_power > 0.0 else 1.0
                if class_norm_conf and conf_power > 0.0:
                    weight = float(weight / class_mean_w[lbl])

                spans.append((start, end, sep_pos))
                pos_feats.append(
                    [
                        cursor / max(doc_len - 1, 1),
                        1.0 if cursor == 0 else 0.0,
                        1.0 if cursor == doc_len - 1 else 0.0,
                        min(len(sent_ids), 80) / 80.0,
                        min(doc_len, 20) / 20.0,
                    ]
                )
                labels.append(int(split.labels[g_idx]))
                weights.append(weight)
                global_idxs.append(int(g_idx))
                cursor += 1
                added += 1

            windows.append(
                {
                    "input_ids": input_ids,
                    "spans": spans,
                    "pos_feats": pos_feats,
                    "labels": labels,
                    "weights": weights,
                    "global_idxs": global_idxs,
                }
            )
    return windows


class DocumentWindowDataset(Dataset):
    def __init__(self, windows: list[dict[str, Any]]) -> None:
        self.windows = windows

    def __len__(self) -> int:
        return len(self.windows)

    def __getitem__(self, index: int) -> dict[str, Any]:
        return self.windows[index]


def make_collate_fn(pad_token_id: int):
    def collate(batch: list[dict[str, Any]]) -> dict[str, Any]:
        max_tok = max(len(item["input_ids"]) for item in batch)
        max_sent = max(len(item["spans"]) for item in batch)
        bsz = len(batch)

        input_ids = torch.full((bsz, max_tok), pad_token_id, dtype=torch.long)
        attention_mask = torch.zeros((bsz, max_tok), dtype=torch.long)
        pos_feats = torch.zeros((bsz, max_sent, NUM_POS_FEATURES), dtype=torch.float32)
        labels = torch.full((bsz, max_sent), -100, dtype=torch.long)
        weights = torch.zeros((bsz, max_sent), dtype=torch.float32)
        sent_lengths = torch.zeros(bsz, dtype=torch.long)

        spans_list: list[list[tuple[int, int, int]]] = []
        global_idxs_list: list[list[int]] = []

        for b, item in enumerate(batch):
            t_len = len(item["input_ids"])
            s_len = len(item["spans"])
            input_ids[b, :t_len] = torch.tensor(item["input_ids"], dtype=torch.long)
            attention_mask[b, :t_len] = 1
            pos_feats[b, :s_len] = torch.tensor(item["pos_feats"], dtype=torch.float32)
            labels[b, :s_len] = torch.tensor(item["labels"], dtype=torch.long)
            weights[b, :s_len] = torch.tensor(item["weights"], dtype=torch.float32)
            sent_lengths[b] = s_len
            spans_list.append(item["spans"])
            global_idxs_list.append(item["global_idxs"])

        return {
            "input_ids": input_ids,
            "attention_mask": attention_mask,
            "spans": spans_list,
            "pos_feats": pos_feats,
            "sent_lengths": sent_lengths,
            "labels": labels,
            "weights": weights,
            "global_idxs": global_idxs_list,
        }

    return collate


class SequentialDocumentClassifier(nn.Module):
    """Transformer backbone + [mean, attn, SEP, pos] pooling + 2-layer BiGRU + MSD head."""

    def __init__(
        self,
        model_name: str,
        num_labels: int = len(ROLES),
        proj_dim: int = 512,
        dropout: float = 0.2,
        num_layers_mix: int = 4,
        backbone_config=None,
    ) -> None:
        super().__init__()
        from transformers import AutoModel

        self.model_name = model_name
        self.num_labels = num_labels
        self.proj_dim = proj_dim
        self.num_layers_mix = num_layers_mix

        if backbone_config is not None:
            self.encoder = AutoModel.from_config(backbone_config)
        else:
            self.encoder = AutoModel.from_pretrained(model_name, torch_dtype=torch.float32)
            self.encoder = self.encoder.float()

        hidden_size = int(self.encoder.config.hidden_size)
        self.layer_weights = nn.Parameter(torch.zeros(num_layers_mix))
        self.token_attn = nn.Linear(hidden_size, 1)

        in_dim = hidden_size * 3 + NUM_POS_FEATURES
        self.sent_proj = nn.Sequential(
            nn.Linear(in_dim, proj_dim),
            nn.LayerNorm(proj_dim),
            nn.GELU(),
            nn.Dropout(dropout),
        )
        self.seq_gru = nn.GRU(
            input_size=proj_dim,
            hidden_size=proj_dim // 2,
            num_layers=2,
            batch_first=True,
            bidirectional=True,
            dropout=dropout,
        )
        self.seq_drop = nn.Dropout(dropout)
        self.seq_norm = nn.LayerNorm(proj_dim)
        self.msd_dropouts = nn.ModuleList([nn.Dropout(p) for p in (0.1, 0.2, 0.3, 0.4, 0.5)])
        self.classifier = nn.Linear(proj_dim, num_labels)

    def forward(
        self,
        input_ids: torch.Tensor,
        attention_mask: torch.Tensor,
        spans: list[list[tuple[int, int, int]]],
        pos_feats: torch.Tensor,
        sent_lengths: torch.Tensor,
    ) -> torch.Tensor:
        outputs = self.encoder(
            input_ids=input_ids,
            attention_mask=attention_mask,
            output_hidden_states=True,
            return_dict=True,
        )
        all_hidden = outputs.hidden_states
        k = min(self.num_layers_mix, len(all_hidden))
        layer_w = torch.softmax(self.layer_weights[:k], dim=0)
        h = sum(layer_w[i] * all_hidden[-k + i].float() for i in range(k))  # (B, L, D)

        attn_scores = self.token_attn(h).squeeze(-1)  # (B, L)
        bsz = h.size(0)
        max_sent = pos_feats.size(1)
        hidden_size = h.size(2)

        pooled = h.new_zeros((bsz, max_sent, hidden_size * 3))
        for b in range(bsz):
            for s_idx, (start, end, sep_pos) in enumerate(spans[b]):
                tok_h = h[b, start:end]
                h_mean = tok_h.mean(dim=0)
                tok_w = torch.softmax(attn_scores[b, start:end], dim=0)
                h_attn = (tok_w.unsqueeze(-1) * tok_h).sum(dim=0)
                h_sep = h[b, sep_pos]
                pooled[b, s_idx] = torch.cat((h_mean, h_attn, h_sep), dim=-1)

        sent_in = torch.cat((pooled, pos_feats.float()), dim=-1)
        sent_emb = self.sent_proj(sent_in)

        packed = nn.utils.rnn.pack_padded_sequence(
            sent_emb, sent_lengths.cpu(), batch_first=True, enforce_sorted=False
        )
        gru_out, _ = self.seq_gru(packed)
        gru_out, _ = nn.utils.rnn.pad_packed_sequence(
            gru_out, batch_first=True, total_length=max_sent
        )
        seq_out = self.seq_norm(sent_emb + self.seq_drop(gru_out))

        logits = sum(self.classifier(drop(seq_out)) for drop in self.msd_dropouts) / len(
            self.msd_dropouts
        )
        return logits


def _layer_index(param_name: str, num_layers: int) -> int:
    if "embeddings" in param_name or "tok_embeddings" in param_name:
        return 0
    match = re.search(r"\.(?:layer|layers)\.(\d+)\.", param_name)
    if match:
        return min(num_layers, int(match.group(1)) + 1)
    return num_layers + 1


def build_optimizer_param_groups(
    model: SequentialDocumentClassifier,
    backbone_lr: float,
    head_lr: float,
    weight_decay: float = 0.01,
    llrd: float = 0.92,
) -> list[dict[str, Any]]:
    num_layers = int(getattr(model.encoder.config, "num_hidden_layers", 12))
    no_decay = ("bias", "LayerNorm.weight", "layer_norm.weight", "norm.weight")
    groups: dict[tuple[float, float], list[nn.Parameter]] = {}

    for name, param in model.named_parameters():
        if not param.requires_grad:
            continue
        wd = 0.0 if any(nd in name for nd in no_decay) else weight_decay
        if name.startswith("encoder."):
            depth = _layer_index(name, num_layers)
            lr = backbone_lr * (llrd ** max(0, num_layers + 1 - depth))
        else:
            lr = head_lr
        key = (round(lr, 10), wd)
        groups.setdefault(key, []).append(param)

    return [{"params": params, "lr": lr, "weight_decay": wd} for (lr, wd), params in groups.items()]


def weighted_sequence_loss(
    logits: torch.Tensor,
    labels: torch.Tensor,
    weights: torch.Tensor,
    label_smoothing: float = 0.05,
) -> torch.Tensor:
    flat_logits = logits.reshape(-1, logits.size(-1))
    flat_labels = labels.reshape(-1)
    flat_weights = weights.reshape(-1)
    valid = flat_labels != -100
    if not valid.any():
        return flat_logits.sum() * 0.0
    per_item = F.cross_entropy(
        flat_logits[valid],
        flat_labels[valid],
        reduction="none",
        label_smoothing=label_smoothing,
    )
    w = flat_weights[valid]
    return (per_item * w).sum() / w.sum().clamp(min=1e-6)


@torch.inference_mode()
def predict_split_logits(
    model: SequentialDocumentClassifier,
    windows: list[dict[str, Any]],
    total_sentences: int,
    pad_token_id: int,
    device: torch.device,
    batch_size: int = 16,
    amp_dtype: torch.dtype | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    model.eval()
    loader = DataLoader(
        DocumentWindowDataset(windows),
        batch_size=batch_size,
        shuffle=False,
        collate_fn=make_collate_fn(pad_token_id),
    )
    all_logits = np.zeros((total_sentences, len(ROLES)), dtype=np.float32)
    seen = np.zeros(total_sentences, dtype=bool)

    for batch in loader:
        input_ids = batch["input_ids"].to(device)
        attention_mask = batch["attention_mask"].to(device)
        pos_feats = batch["pos_feats"].to(device)
        sent_lengths = batch["sent_lengths"].to(device)

        if amp_dtype is not None and device.type == "cuda":
            with torch.amp.autocast("cuda", dtype=amp_dtype):
                logits = model(input_ids, attention_mask, batch["spans"], pos_feats, sent_lengths)
        else:
            logits = model(input_ids, attention_mask, batch["spans"], pos_feats, sent_lengths)

        logits_np = logits.float().cpu().numpy()
        for b, g_idxs in enumerate(batch["global_idxs"]):
            for s_idx, g_idx in enumerate(g_idxs):
                if g_idx >= 0:
                    all_logits[g_idx] = logits_np[b, s_idx]
                    seen[g_idx] = True

    if not seen.all():
        missing = int((~seen).sum())
        raise RuntimeError(f"Window prediction missed {missing} sentence(s).")

    shifted = all_logits - all_logits.max(axis=1, keepdims=True)
    exp = np.exp(shifted)
    probs = exp / np.clip(exp.sum(axis=1, keepdims=True), 1e-12, None)
    return all_logits, probs


def save_seq_doc_checkpoint(
    model: SequentialDocumentClassifier,
    tokenizer,
    output_dir: Path,
    extra_config: dict[str, Any] | None = None,
) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), output_dir / "model.pt")
    tokenizer.save_pretrained(str(output_dir))
    model.encoder.config.save_pretrained(str(output_dir))
    cfg = {
        "architecture": "SequentialDocumentClassifier",
        "base_model": model.model_name,
        "num_labels": model.num_labels,
        "proj_dim": model.proj_dim,
        "num_layers_mix": model.num_layers_mix,
        "labels": list(ROLES),
        **(extra_config or {}),
    }
    (output_dir / "seq_doc_config.json").write_text(json.dumps(cfg, indent=2))
    (output_dir / "label_map.json").write_text(json.dumps({"labels": list(ROLES)}, indent=2))


def load_seq_doc_checkpoint(model_dir: Path, device: torch.device):
    from transformers import AutoConfig, AutoTokenizer

    cfg = json.loads((model_dir / "seq_doc_config.json").read_text())
    backbone_config = AutoConfig.from_pretrained(str(model_dir))
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir), use_fast=True)
    model = SequentialDocumentClassifier(
        model_name=cfg["base_model"],
        num_labels=int(cfg.get("num_labels", len(ROLES))),
        proj_dim=int(cfg.get("proj_dim", 512)),
        num_layers_mix=int(cfg.get("num_layers_mix", 4)),
        backbone_config=backbone_config,
    )
    state = torch.load(model_dir / "model.pt", map_location="cpu", weights_only=True)
    model.load_state_dict(state)
    model.to(device)
    model.eval()
    return model, tokenizer, cfg


@dataclass
class SeqDocTrainConfig:
    base_model: str = "allenai/scibert_scivocab_uncased"
    epochs: int = 6
    batch_size: int = 8
    grad_accum: int = 1
    max_length: int = 512
    learning_rate: float = 3e-5
    head_lr: float | None = None
    weight_decay: float = 0.01
    llrd: float = 0.92
    warmup_ratio: float = 0.1
    label_smoothing: float = 0.05
    conf_power: float = 0.0
    class_norm_conf: bool = False
    dev_min_conf: float = 0.0
    top_k_epochs: int = 1
    proj_dim: int = 512
    dropout: float = 0.2
    seed: int = 42
    fp16: bool = True
    device: str = "auto"
    save_weights: bool = True
    init_from: str | None = None


def _select_precision(device: torch.device, model_name: str, allow_fp16: bool) -> tuple[torch.dtype | None, bool]:
    if device.type != "cuda":
        return None, False
    if torch.cuda.is_bf16_supported():
        return torch.bfloat16, False
    if allow_fp16 and "deberta" not in model_name.lower():
        return torch.float16, True
    return None, False


def train_sequential_document_model(
    bundle: DatasetBundle,
    output_dir: Path,
    cfg: SeqDocTrainConfig,
    compute_metrics_fn,
) -> dict[str, Any]:
    """Train SequentialDocumentClassifier, select best epoch on dev, evaluate test once."""
    from transformers import AutoTokenizer, get_cosine_schedule_with_warmup

    started = time.perf_counter()
    torch.manual_seed(cfg.seed)
    np.random.seed(cfg.seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(cfg.seed)
        torch.backends.cuda.matmul.allow_tf32 = True
        torch.backends.cudnn.allow_tf32 = True

    use_cuda = torch.cuda.is_available() and cfg.device != "cpu"
    device = torch.device("cuda" if use_cuda else "cpu")
    amp_dtype, use_scaler = _select_precision(device, cfg.base_model, cfg.fp16)

    tokenizer = AutoTokenizer.from_pretrained(cfg.base_model, use_fast=True)
    _, _, pad_id, _ = _special_token_ids(tokenizer)

    train_windows = build_document_windows(
        tokenizer,
        bundle.train,
        max_length=cfg.max_length,
        conf_power=cfg.conf_power,
        class_norm_conf=cfg.class_norm_conf,
    )
    dev_windows = build_document_windows(
        tokenizer, bundle.dev, max_length=cfg.max_length, conf_power=0.0
    )
    test_windows = build_document_windows(
        tokenizer, bundle.test, max_length=cfg.max_length, conf_power=0.0
    )

    print(
        f"[{bundle.name}/seq-doc] base={cfg.base_model} device={device} amp={amp_dtype} "
        f"windows=(train:{len(train_windows)}, dev:{len(dev_windows)}, test:{len(test_windows)}) "
        f"conf_power={cfg.conf_power} dev_min_conf={cfg.dev_min_conf} seed={cfg.seed}",
        flush=True,
    )

    model = SequentialDocumentClassifier(
        model_name=cfg.base_model,
        num_labels=len(ROLES),
        proj_dim=cfg.proj_dim,
        dropout=cfg.dropout,
    ).to(device)

    if cfg.init_from:
        ckpt_path = Path(cfg.init_from) / "model.pt"
        if not ckpt_path.exists():
            raise FileNotFoundError(f"init_from checkpoint not found: {ckpt_path}")
        state = torch.load(ckpt_path, map_location="cpu", weights_only=True)
        missing, unexpected = model.load_state_dict(state, strict=False)
        print(
            f"[{bundle.name}/seq-doc] warm-started from {ckpt_path} "
            f"(missing={len(missing)}, unexpected={len(unexpected)})",
            flush=True,
        )

    head_lr = cfg.head_lr if cfg.head_lr is not None else min(3e-4, cfg.learning_rate * 10.0)
    param_groups = build_optimizer_param_groups(
        model,
        backbone_lr=cfg.learning_rate,
        head_lr=head_lr,
        weight_decay=cfg.weight_decay,
        llrd=cfg.llrd,
    )
    optimizer = torch.optim.AdamW(param_groups)

    train_loader = DataLoader(
        DocumentWindowDataset(train_windows),
        batch_size=cfg.batch_size,
        shuffle=True,
        collate_fn=make_collate_fn(pad_id),
        generator=torch.Generator().manual_seed(cfg.seed),
    )

    steps_per_epoch = max(1, math.ceil(len(train_loader) / max(1, cfg.grad_accum)))
    total_steps = max(1, steps_per_epoch * cfg.epochs)
    warmup_steps = max(1, int(total_steps * cfg.warmup_ratio))
    scheduler = get_cosine_schedule_with_warmup(optimizer, warmup_steps, total_steps)
    scaler = torch.amp.GradScaler("cuda", enabled=use_scaler)

    dev_labels = np.asarray(bundle.dev.labels, dtype=int)
    test_labels = np.asarray(bundle.test.labels, dtype=int)
    if bundle.dev.confidences is not None and cfg.dev_min_conf > 0.0:
        dev_mask = np.asarray(bundle.dev.confidences, dtype=np.float64) >= (cfg.dev_min_conf - 1e-6)
    else:
        dev_mask = np.ones(len(dev_labels), dtype=bool)

    top_k = max(1, int(cfg.top_k_epochs))
    top_snapshots: list[tuple[tuple[float, float], int, dict[str, torch.Tensor], np.ndarray]] = []
    best_score = (-1e9, -1e9)
    best_state: dict[str, torch.Tensor] | None = None
    best_dev_logits: np.ndarray | None = None
    best_dev_probs: np.ndarray | None = None
    best_dev_metrics: dict[str, Any] = {}
    best_dev_filtered_metrics: dict[str, Any] = {}
    best_epoch: Any = 0

    def _run_eval(epoch_num: int, avg_loss: float) -> None:
        nonlocal best_score, best_epoch, best_state, best_dev_logits, best_dev_probs
        nonlocal best_dev_metrics, best_dev_filtered_metrics
        dev_logits, dev_probs = predict_split_logits(
            model,
            dev_windows,
            len(bundle.dev),
            pad_id,
            device,
            batch_size=max(8, cfg.batch_size * 2),
            amp_dtype=amp_dtype,
        )
        dev_pred = np.argmax(dev_probs, axis=-1)
        dev_full = compute_metrics_fn(dev_labels, dev_pred)
        dev_sel = compute_metrics_fn(dev_labels[dev_mask], dev_pred[dev_mask])
        sel_y = dev_labels[dev_mask]
        sel_p = dev_probs[dev_mask]
        dev_sel_nll = float(-np.mean(np.log(np.clip(sel_p[np.arange(len(sel_y)), sel_y], 1e-12, 1.0))))
        # Smooth, calibration-aware model selection avoids discrete spikes on small dev splits.
        composite = 0.5 * (float(dev_sel["accuracy"]) + float(dev_sel["macro_f1"])) - 0.15 * dev_sel_nll
        sel_score = (round(composite, 6), float(dev_sel["accuracy"]))
        print(
            f"  [ep {epoch_num}/{cfg.epochs} loss={avg_loss:.4f}] dev_sel(n={int(dev_mask.sum())}): "
            f"acc={dev_sel['accuracy']:.4f} mf1={dev_sel['macro_f1']:.4f} nll={dev_sel_nll:.4f} "
            f"| dev_all: acc={dev_full['accuracy']:.4f} mf1={dev_full['macro_f1']:.4f}",
            flush=True,
        )
        cpu_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        top_snapshots.append((sel_score, epoch_num, cpu_state, dev_logits))
        top_snapshots.sort(key=lambda item: item[0], reverse=True)
        if len(top_snapshots) > top_k:
            top_snapshots.pop()
        if sel_score > best_score:
            best_score = sel_score
            best_epoch = epoch_num
            best_state = cpu_state
            best_dev_logits = dev_logits
            best_dev_probs = dev_probs
            best_dev_metrics = dev_full
            best_dev_filtered_metrics = dev_sel

    for epoch in range(1, cfg.epochs + 1):
        model.train()
        optimizer.zero_grad(set_to_none=True)
        running_loss = 0.0
        n_steps = 0

        for step_idx, batch in enumerate(train_loader, start=1):
            input_ids = batch["input_ids"].to(device)
            attention_mask = batch["attention_mask"].to(device)
            pos_feats = batch["pos_feats"].to(device)
            sent_lengths = batch["sent_lengths"].to(device)
            labels = batch["labels"].to(device)
            weights = batch["weights"].to(device)

            if amp_dtype is not None and device.type == "cuda":
                with torch.amp.autocast("cuda", dtype=amp_dtype):
                    logits = model(input_ids, attention_mask, batch["spans"], pos_feats, sent_lengths)
                    loss = weighted_sequence_loss(logits, labels, weights, cfg.label_smoothing)
            else:
                logits = model(input_ids, attention_mask, batch["spans"], pos_feats, sent_lengths)
                loss = weighted_sequence_loss(logits, labels, weights, cfg.label_smoothing)

            scaled_loss = loss / max(1, cfg.grad_accum)
            if use_scaler:
                scaler.scale(scaled_loss).backward()
            else:
                scaled_loss.backward()

            running_loss += float(loss.detach().cpu())
            n_steps += 1

            if step_idx % cfg.grad_accum == 0 or step_idx == len(train_loader):
                if use_scaler:
                    scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                if use_scaler:
                    scaler.step(optimizer)
                    scaler.update()
                else:
                    optimizer.step()
                scheduler.step()
                optimizer.zero_grad(set_to_none=True)

        _run_eval(epoch, running_loss / max(n_steps, 1))

    assert best_state is not None and best_dev_logits is not None and best_dev_probs is not None
    if top_k > 1 and len(top_snapshots) > 1:
        # Snapshot ensemble across the top-k integer epochs selected strictly on dev_sel.
        best_dev_logits = np.mean([snap[3] for snap in top_snapshots], axis=0).astype(np.float32)
        shifted_d = best_dev_logits - best_dev_logits.max(axis=1, keepdims=True)
        exp_d = np.exp(shifted_d)
        best_dev_probs = (exp_d / np.clip(exp_d.sum(axis=1, keepdims=True), 1e-12, None)).astype(np.float32)
        dev_pred_ens = np.argmax(best_dev_probs, axis=-1)
        best_dev_metrics = compute_metrics_fn(dev_labels, dev_pred_ens)
        best_dev_filtered_metrics = compute_metrics_fn(dev_labels[dev_mask], dev_pred_ens[dev_mask])
        best_epoch = [snap[1] for snap in top_snapshots]

        test_logits_list = []
        for _, _, snap_state, _ in top_snapshots:
            model.load_state_dict({k: v.to(device) for k, v in snap_state.items()})
            tl, _ = predict_split_logits(
                model,
                test_windows,
                len(bundle.test),
                pad_id,
                device,
                batch_size=max(8, cfg.batch_size * 2),
                amp_dtype=amp_dtype,
            )
            test_logits_list.append(tl)
        test_logits = np.mean(test_logits_list, axis=0).astype(np.float32)
        shifted_t = test_logits - test_logits.max(axis=1, keepdims=True)
        exp_t = np.exp(shifted_t)
        test_probs = (exp_t / np.clip(exp_t.sum(axis=1, keepdims=True), 1e-12, None)).astype(np.float32)
        model.load_state_dict({k: v.to(device) for k, v in best_state.items()})
    else:
        model.load_state_dict({k: v.to(device) for k, v in best_state.items()})
        test_logits, test_probs = predict_split_logits(
            model,
            test_windows,
            len(bundle.test),
            pad_id,
            device,
            batch_size=max(8, cfg.batch_size * 2),
            amp_dtype=amp_dtype,
        )
    test_pred = np.argmax(test_probs, axis=-1)
    test_metrics = compute_metrics_fn(test_labels, test_pred)

    output_dir.mkdir(parents=True, exist_ok=True)
    if cfg.save_weights:
        save_seq_doc_checkpoint(
            model,
            tokenizer,
            output_dir,
            extra_config={
                "dataset": bundle.name,
                "max_length": cfg.max_length,
                "best_epoch": best_epoch,
                "seed": cfg.seed,
                "conf_power": cfg.conf_power,
                "dev_min_conf": cfg.dev_min_conf,
            },
        )
    else:
        tokenizer.save_pretrained(str(output_dir))
        model.encoder.config.save_pretrained(str(output_dir))
        (output_dir / "label_map.json").write_text(json.dumps({"labels": list(ROLES)}, indent=2))

    np.save(output_dir / "dev_logits.npy", best_dev_logits)
    np.save(output_dir / "dev_probs.npy", best_dev_probs)
    np.save(output_dir / "test_logits.npy", test_logits)
    np.save(output_dir / "test_probs.npy", test_probs)

    duration = round(time.perf_counter() - started, 2)
    training_summary = {
        "dataset": bundle.name,
        "architecture": "SequentialDocumentClassifier",
        "base_model": cfg.base_model,
        "epochs": cfg.epochs,
        "best_epoch": best_epoch,
        "max_length": cfg.max_length,
        "batch_size": cfg.batch_size,
        "grad_accum": cfg.grad_accum,
        "learning_rate": cfg.learning_rate,
        "head_lr": head_lr,
        "llrd": cfg.llrd,
        "conf_power": cfg.conf_power,
        "dev_min_conf": cfg.dev_min_conf,
        "seed": cfg.seed,
        "train_windows": len(train_windows),
        "dev_metrics": {
            "accuracy": best_dev_metrics["accuracy"],
            "macro_f1": best_dev_metrics["macro_f1"],
            "weighted_f1": best_dev_metrics["weighted_f1"],
        },
        "dev_selected_metrics": {
            "n": int(dev_mask.sum()),
            "min_conf": cfg.dev_min_conf,
            "accuracy": best_dev_filtered_metrics["accuracy"],
            "macro_f1": best_dev_filtered_metrics["macro_f1"],
            "weighted_f1": best_dev_filtered_metrics["weighted_f1"],
        },
        "test_metrics": test_metrics,
        "duration_seconds": duration,
    }
    (output_dir / "training_metrics.json").write_text(json.dumps(training_summary, indent=2))

    return {
        "best_epoch": best_epoch,
        "dev_metrics": training_summary["dev_metrics"],
        "dev_selected_metrics": training_summary["dev_selected_metrics"],
        "test_metrics": test_metrics,
        "test_pred": test_pred,
        "dev_probs": best_dev_probs,
        "test_probs": test_probs,
        "dev_logits": best_dev_logits,
        "test_logits": test_logits,
        "train_windows": len(train_windows),
        "duration_seconds": duration,
    }
