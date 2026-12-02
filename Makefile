IMAGE      ?= neon-mesa-racer
TAG        ?= 0.1.0
RELEASE    ?= neon-mesa-racer
NAMESPACE  ?= neon-mesa
CHART      := helm/neon-mesa-racer

.PHONY: help play serve build run compose-up compose-down push kind-load helm-lint helm-template deploy undeploy helm-test traefik-install cluster-issuer deploy-eks

help: ## Show targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-14s %s\n", $$1, $$2}'

play: ## Play locally and open the browser (http://localhost:8080)
	./play.sh

serve: ## Serve without opening a browser (http://localhost:8080)
	./play.sh --no-open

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

traefik-install: ## Install Traefik ingress controller on EKS
	helm repo add traefik https://traefik.github.io/charts --force-update
	helm upgrade --install traefik traefik/traefik --namespace traefik --create-namespace \
		-f deploy/eks/traefik-values.yaml

cluster-issuer: ## Create the letsencrypt-prod ClusterIssuer (only if the cluster has none)
	kubectl apply -f deploy/eks/cluster-issuer/cluster-issuer.yaml

deploy-eks: ## Install/upgrade the game on EKS (https://racegamemm.lab.pocs.plural.sh)
	helm upgrade --install $(RELEASE) $(CHART) --namespace $(NAMESPACE) --create-namespace \
		-f deploy/eks/app-values.yaml

undeploy: ## Uninstall the chart
	helm uninstall $(RELEASE) --namespace $(NAMESPACE)
