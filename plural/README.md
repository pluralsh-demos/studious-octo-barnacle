# Deploying with Plural CD to `ekslab`

These are Plural deployment-operator resources (`deployments.plural.sh/v1alpha1`). They go on the
**Plural management cluster**, not on `ekslab`; the Plural agent on `ekslab` then installs the game.

| File | What it does | Needed? |
| --- | --- | --- |
| `services/neon-mesa-racer.yaml` | `GitRepository` for this repo + `ServiceDeployment` of `helm/neon-mesa-racer` to `ekslab`, namespace `neon-mesa`, host `racegamemm.lab.pocs.plural.sh`, Traefik + cert-manager TLS | Yes |
| `services/optional/traefik.yaml` | Traefik 43.0.0 (official chart) behind an internet-facing NLB | Only if `ekslab` has no Traefik |
| `services/optional/cluster-issuer.yaml` | Syncs `deploy/eks/cluster-issuer/` (ClusterIssuer `letsencrypt-prod`) | Only if `ekslab` has no issuer |

## Before you apply

Against `ekslab`:

```sh
kubectl get ingressclass                     # want: traefik     -> otherwise also apply optional/traefik.yaml
kubectl get crd middlewares.traefik.io       # Traefik CRDs, used for the http -> https redirect
kubectl get clusterissuer                    # want: letsencrypt-prod -> otherwise apply optional/cluster-issuer.yaml,
                                             #   or put your issuer's name in cert-manager.io/cluster-issuer
```

In Plural: the cluster's handle must be exactly `ekslab` (Console → Clusters, or `plural cd clusters list`).

DNS: `racegamemm.lab.pocs.plural.sh` must point at Traefik's load balancer. If external-dns runs on
`ekslab` it creates the record from the Ingress; otherwise add a CNAME to the address from
`kubectl -n traefik get svc traefik -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'`.

## Apply

Either commit the files into your Plural infra repo (e.g. under `bootstrap/`, which the management
cluster already syncs), or apply them directly to the management cluster:

```sh
kubectl apply -f plural/services/neon-mesa-racer.yaml
# kubectl apply -f plural/services/optional/traefik.yaml         # if needed
# kubectl apply -f plural/services/optional/cluster-issuer.yaml  # if needed (cert-manager must be installed)
```

Then watch it in Console (Services → `neon-mesa-racer`) or:

```sh
kubectl -n infra get servicedeployment
kubectl -n neon-mesa get pods,ingress,certificate      # on ekslab
```

## Shipping a new build

The service pins the image to `sha-<commit>` so every rollout is a reviewed git change. After a push
to `main`, CI publishes `ghcr.io/pluralsh-demos/studious-octo-barnacle:sha-<7-char commit>`; update
`image.tag` in `services/neon-mesa-racer.yaml` and re-apply / commit it. Chart changes on `main` are
picked up automatically because the service tracks `ref: main`.
