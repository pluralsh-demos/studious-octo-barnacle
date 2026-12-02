IMAGE      ?= neon-mesa-racer
TAG        ?= 0.1.0
RELEASE    ?= neon-mesa-racer
NAMESPACE  ?= neon-mesa
CHART      := helm/neon-mesa-racer

.PHONY: help serve build run compose-up compose-down push kind-load helm-lint helm-template deploy undeploy helm-test

help: ## Show targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-14s %s\n", $$1, $$2}'

serve: ## Play locally without Docker (http://localhost:8000)
	cd game && python3 -m http.server 8000

build: ## Build the Docker image
	docker build --build-arg VERSION=$(TAG) -t $(IMAGE):$(TAG) .

run: build ## Run the image on http://localhost:8080
	docker run --rm -p 8080:8080 --read-only --tmpfs /tmp --cap-drop ALL $(IMAGE):$(TAG)

compose-up: ## Start with docker compose
	docker compose up --build -d

compose-down: ## Stop docker compose
	docker compose down

push: ## Push image (set IMAGE=registry/org/neon-mesa-racer)
	docker push $(IMAGE):$(TAG)

kind-load: build ## Load image into a local kind cluster
	kind load docker-image $(IMAGE):$(TAG)

helm-lint: ## Lint the Helm chart
	helm lint $(CHART)

helm-template: ## Render chart manifests
	helm template $(RELEASE) $(CHART) --namespace $(NAMESPACE)

deploy: ## Install/upgrade the chart
	helm upgrade --install $(RELEASE) $(CHART) --namespace $(NAMESPACE) --create-namespace \
		--set image.repository=$(IMAGE) --set image.tag=$(TAG)

helm-test: ## Run chart tests against the release
	helm test $(RELEASE) --namespace $(NAMESPACE)

undeploy: ## Uninstall the chart
	helm uninstall $(RELEASE) --namespace $(NAMESPACE)
