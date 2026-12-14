SHELL := /bin/bash
.DEFAULT_GOAL := help

PYTHON ?= .venv/bin/python
UV ?= uv
NPM ?= npm
COMPOSE ?= docker compose

.PHONY: help install venv frontend-install dev dev-backend dev-frontend test test-backend \
	smoke-ml benchmark-full benchmark-pubmed benchmark-csabstruct benchmark-csabstruct-doc \
	benchmark-csabstruct-ensemble export-onnx \
	build up down logs ps clean

help: ## Show available commands
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'

venv: ## Create the Python 3.11 virtualenv and install backend test dependencies
	$(UV) venv --python 3.11 .venv
	$(UV) pip install --python $(PYTHON) -r backend/requirements.txt

install: venv frontend-install ## Install backend + frontend dependencies

frontend-install: ## Install frontend dependencies
	cd frontend && $(NPM) ci --no-audit --no-fund

dev: ## Run FastAPI (:8001) and Vite (:5173) together
	@echo "Backend http://localhost:8001/api/docs  |  Frontend http://localhost:5173"
	@trap 'kill 0' EXIT; \
		( cd backend && PYTHONPATH=. ../$(PYTHON) -m uvicorn app.main:app --reload --port 8001 ) & \
		( cd frontend && $(NPM) run dev ) & \
		wait

dev-backend: ## Run only the FastAPI dev server
	cd backend && PYTHONPATH=. ../$(PYTHON) -m uvicorn app.main:app --reload --port 8001

dev-frontend: ## Run only the Vite dev server
	cd frontend && $(NPM) run dev

test: test-backend ## Run all backend tests

test-backend: ## Run pytest (parser, inference, API, exports, credits, privacy)
	PYTHONPATH=backend $(PYTHON) -m pytest backend/tests -q

test-ml: ## Run ML pipeline unit tests if present
	$(PYTHON) -m pytest ml/tests -q

smoke-ml: ## Fast synthetic EN+ID benchmark (<30s, TF-IDF models, no GPU/download)
	$(PYTHON) ml/train_benchmark.py --mode smoke

benchmark-pubmed: ## PubMed CPU benchmark (TF-IDF + SVM/RandomForest)
	$(PYTHON) ml/train_benchmark.py --mode full --dataset pubmed --models tfidf-svm,tfidf-rf --source github

benchmark-csabstruct: ## CSAbstruct CPU benchmark (TF-IDF + SVM/RandomForest)
	$(PYTHON) ml/train_benchmark.py --mode full --dataset csabstruct --models tfidf-svm,tfidf-rf

benchmark-csabstruct-doc: ## Best CSAbstruct model: document-level SciBERT (GPU)
	$(PYTHON) ml/train_benchmark.py --mode full --dataset csabstruct --models scibert-doc --epochs 6 --batch-size 8 --max-length 512

benchmark-csabstruct-ensemble: ## CSAbstruct ensemble + transition-constrained decoding
	$(PYTHON) ml/ensemble_csabstruct.py --artifacts-dir ml/artifacts --data-dir ml/data

benchmark-full: ## Benchmark all models on both datasets (SciBERT needs GPU)
	$(PYTHON) ml/train_benchmark.py --mode full --dataset both --models tfidf-svm,tfidf-rf,scibert

export-onnx: ## Export the best SciBERT checkpoint to INT8 ONNX
	$(PYTHON) ml/export_onnx.py

build: ## Build both Docker images
	$(COMPOSE) build

up: ## Start the production stack (creates .env from .env.example if needed)
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example — change ADMIN_PASSWORD before public use.")
	$(COMPOSE) up --build -d
	@echo "SaringRiset AI: http://localhost:8080  |  API docs: http://localhost:8001/api/docs"

down: ## Stop the stack
	$(COMPOSE) down

logs: ## Tail container logs
	$(COMPOSE) logs -f --tail=100

ps: ## Show container status
	$(COMPOSE) ps

clean: ## Remove caches and build output (keeps .env and data volume)
	rm -rf .pytest_cache frontend/dist backend/**/__pycache__ backend/tests/__pycache__
	find . -type d -name __pycache__ -prune -exec rm -rf {} +
