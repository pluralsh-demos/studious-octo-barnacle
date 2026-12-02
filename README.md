# Neon Mesa Grand Prix

A pseudo-3D night-time street racer set in **Neon Mesa**, a fictional desert gambling city.
Race 3 laps of **the Glitter Strip** against 7 rivals, past neon casino signs (Golden Cactus,
Lucky Lizard, Cosmic Coin...), hotel towers, palm-lined boulevards and the desert edge of town.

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

Tips: staying on the asphalt matters (off-road kills your speed, and signs and palms stop you
dead), corners push you outward, and the nitro meter refills slowly, so save it for straights.

## Project layout

```
game/                        static game (index.html, style.css, game.js)
nginx/default.conf           nginx site config (port 8080, /healthz, security headers)
Dockerfile                   nginx-unprivileged image
docker-compose.yml           local container run
helm/neon-mesa-racer/        Helm chart (Deployment, Service, Ingress, HPA, PDB, SA, test)
.github/workflows/ci.yml     build, smoke test, helm lint
Makefile                     shortcuts for all of the above
```

## Run it

**Without Docker**

```sh
make serve            # http://localhost:8000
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

Enable an ingress:

```sh
helm upgrade --install neon-mesa-racer helm/neon-mesa-racer -n neon-mesa \
  --set ingress.enabled=true --set ingress.className=nginx \
  --set ingress.hosts[0].host=racer.example.com \
  --set ingress.hosts[0].paths[0].path=/ --set ingress.hosts[0].paths[0].pathType=Prefix
```

### Chart values

| Key | Default | Notes |
| --- | --- | --- |
| `replicaCount` | `2` | ignored when `autoscaling.enabled` |
| `image.repository` / `image.tag` | `neon-mesa-racer` / appVersion | |
| `service.type` / `service.port` | `ClusterIP` / `80` | targets container port 8080 |
| `ingress.enabled` | `false` | standard `networking.k8s.io/v1` ingress |
| `autoscaling.enabled` | `false` | CPU-based HPA, 2 to 6 replicas |
| `podDisruptionBudget.enabled` | `true` | `minAvailable: 1`; disable if you run a single replica |
| `resources` | 10m / 16Mi requests | nginx serving static files needs very little |

Pods run as non-root (UID 101) with a read-only root filesystem, all capabilities dropped and
the `RuntimeDefault` seccomp profile; `/tmp` is an `emptyDir` for nginx's pid and temp files.
