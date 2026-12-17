IMAGE ?= wgpu-game:latest
COMPOSE ?= docker compose
PORT ?= 8080

.DEFAULT_GOAL := help

.PHONY: help install wasm dev run down lint typecheck test check build serve prod clean distclean

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install Node dependencies from package-lock.json
	npm ci

wasm: ## Build the Rust/wgpu crate into public/wasm
	bash scripts/build-wasm.sh

dev: wasm ## Build wasm and run the Next.js dev server locally
	npm run dev

run: ## Start the Docker Compose dev stack (foreground)
	$(COMPOSE) up --build

down: ## Stop the Docker Compose dev stack and remove its volumes
	$(COMPOSE) down -v

lint: ## Run ESLint
	npm run lint

typecheck: ## Type-check the TypeScript project
	npm run typecheck

test: ## Run the audio helper/unit tests
	npm test

check: ## Run lint, typecheck, unit tests and the production Next.js build
	npm run check

build: ## Build the production nginx runner image
	docker build --pull --target runner -t $(IMAGE) .

serve: build ## Run the production image on http://localhost:8080
	docker run --rm -p $(PORT):8080 $(IMAGE)

prod: serve ## Alias for serve

clean: ## Remove build artifacts (keeps node_modules)
	rm -rf out .next public/wasm wasm/target

distclean: clean ## Remove build artifacts and node_modules
	rm -rf node_modules
