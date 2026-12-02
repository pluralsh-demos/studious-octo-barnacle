# Neon Mesa Grand Prix

A pseudo-3D night-time street racer set in **Neon Mesa**, a fictional desert gambling city.
Race 3 laps of **the Glitter Strip** against 7 rivals, past neon casino signs (Golden Cactus,
Lucky Lizard, Cosmic Coin...), hotel towers, palm-lined boulevards and the desert edge of town.

The road is also littered with **conference swag**: t-shirts, socks, plushies, stickers, pens, mugs,
caps, tote bags, water bottles and lanyards. Every item you hit is shown on your car: stickers get
slapped onto the paintwork and everything else piles up on the roof, so by lap 3 you're driving a
swag mountain. Each grab also tops up your nitro, and the swag is restocked every lap.

The game is plain HTML5 canvas and JavaScript with no build step and no external assets: every
car, sign and skyline is drawn in code at startup. It's served by an unprivileged nginx container
and deployed with a Helm chart.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Gas | `↑` / `W` | hold anywhere |
| Brake | `↓` / `S` | - |
| Steer | `←` `→` / `A` `D` | hold left / right third |
| Nitro | `Space` / `Shift` | - |
| Pause / Mute | `P` / `M` | - |
| Start / restart | `Enter` | tap |

Tips: lines and diagonals of swag reward weaving across lanes; staying on the asphalt matters (off-road kills your speed, and signs and palms stop you
dead), corners push you outward, and the nitro meter refills slowly, so save it for straights.

## Project layout

```
game/                        static game (index.html, style.css, game.js)
nginx/default.conf           nginx site config (port 8080, /healthz, security headers)
Dockerfile                   nginx-unprivileged image
docker-compose.yml           local container run
helm/neon-mesa-racer/        Helm chart (Deployment, Service, Ingress, HPA, PDB, SA, test)
deploy/eks/                  EKS: game values (host, Traefik, TLS), Traefik values, ClusterIssuer
plural/                      Plural CD resources for the ekslab cluster
.github/workflows/ci.yml     build, smoke test, helm lint
Makefile                     shortcuts for all of the above
```

## Run it

**Locally (no install needed, uses the Python 3 that ships with macOS)**

```sh
./play.sh             # serves game/ on http://localhost:8080 and opens your browser
./play.sh --docker    # same, but builds and runs the nginx container (needs Docker)
PORT=9000 ./play.sh   # different port
# or: make play
```

**Docker**

```sh
make build            # docker build -t neon-mesa-racer:0.1.0 .
make run              # http://localhost:8080
# or
docker compose up --build
```

**Kubernetes (Helm)**

```sh
# Push the image somewhere your cluster can pull it from...
make build push IMAGE=ghcr.io/<you>/neon-mesa-racer TAG=0.1.0
make deploy     IMAGE=ghcr.io/<you>/neon-mesa-racer TAG=0.1.0

# ...or, on a local kind cluster:
make kind-load deploy

kubectl -n neon-mesa port-forward svc/neon-mesa-racer 8080:80   # http://localhost:8080
make helm-test
```

### Amazon EKS with Traefik and cert-manager

The EKS config ([deploy/eks/app-values.yaml](deploy/eks/app-values.yaml)) serves the game at
**https://racegamemm.lab.pocs.plural.sh** through a Traefik ingress, with a Let's Encrypt certificate
from cert-manager and http:// redirected to https://.

CI publishes a multi-arch image (amd64 and arm64, so Graviton nodes work too) to
`ghcr.io/pluralsh-demos/studious-octo-barnacle` on every push to `main` (tags `main` and
`sha-<commit>`) and on `v*` git tags (e.g. `v0.1.0` gives `0.1.0`).

Prerequisites: `kubectl` pointing at the cluster (`aws eks update-kubeconfig --name <cluster> --region <region>`),
`helm`, and [cert-manager](https://cert-manager.io/docs/installation/helm/). For the load balancer, the
[AWS Load Balancer Controller](https://docs.aws.amazon.com/eks/latest/userguide/aws-load-balancer-controller.html)
is recommended; without it, switch the annotation in `deploy/eks/traefik-values.yaml` as its comment says.

```sh
# 1. Traefik ingress controller + internet-facing NLB (skip if the cluster already has Traefik)
make traefik-install

# 2. A Let's Encrypt ClusterIssuer named letsencrypt-prod (skip if `kubectl get clusterissuer` shows one;
#    if yours has another name, change cert-manager.io/cluster-issuer in deploy/eks/app-values.yaml)
make cluster-issuer

# 3. DNS: point racegamemm.lab.pocs.plural.sh at Traefik's load balancer. external-dns does this
#    automatically from the Ingress if it runs in the cluster; otherwise add a CNAME to:
kubectl -n traefik get svc traefik -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'; echo

# 4. The game
make deploy-eks

# 5. Watch the certificate get issued (READY=True usually within a minute or two of DNS resolving)
kubectl -n neon-mesa get certificate
# then open https://racegamemm.lab.pocs.plural.sh
make helm-test
```

If the certificate stays not ready, `kubectl -n neon-mesa describe certificaterequest,order,challenge`
shows why; the usual causes are DNS not pointing at the load balancer yet or a wrong issuer name.

If pods show `ImagePullBackOff` with 401/403, the GHCR package is private: make it public under the
repo's **Packages** → package settings → *Change visibility*, or create a pull secret and set
`imagePullSecrets`.

### Plural CD (`ekslab` cluster)

[plural/](plural/) holds Plural deployment-operator resources that deploy the same setup to the
`ekslab` cluster through Plural Console: a `GitRepository` for this repo and a `ServiceDeployment` of
the Helm chart, plus optional services for Traefik and the ClusterIssuer. See
[plural/README.md](plural/README.md).

### Generic ingress

Enable an ingress:

```sh
helm upgrade --install neon-mesa-racer helm/neon-mesa-racer -n neon-mesa \
  --set ingress.enabled=true \
  --set ingress.hosts[0].host=racer.example.com \
  --set ingress.hosts[0].paths[0].path=/ --set ingress.hosts[0].paths[0].pathType=Prefix
```

### Chart values

| Key | Default | Notes |
| --- | --- | --- |
| `replicaCount` | `2` | ignored when `autoscaling.enabled` |
| `image.repository` / `image.tag` | `ghcr.io/pluralsh-demos/studious-octo-barnacle` / appVersion | |
| `service.type` / `service.port` | `ClusterIP` / `80` | targets container port 8080 |
| `ingress.enabled` / `ingress.className` | `false` / `traefik` | `networking.k8s.io/v1` ingress with Traefik entrypoint annotations; empty `host` matches any hostname |
| `ingress.httpsRedirect` | `false` | Traefik Middleware + HTTP ingress redirecting to https (on in the EKS config) |
| `topologySpreadConstraints` | zone + node, best effort | spreads replicas across EKS availability zones |
| `autoscaling.enabled` | `false` | CPU-based HPA, 2 to 6 replicas |
| `podDisruptionBudget.enabled` | `true` | `minAvailable: 1`; disable if you run a single replica |
| `resources` | 10m / 16Mi requests | nginx serving static files needs very little |

Pods run as non-root (UID 101) with a read-only root filesystem, all capabilities dropped and
the `RuntimeDefault` seccomp profile; `/tmp` is an `emptyDir` for nginx's pid and temp files.
