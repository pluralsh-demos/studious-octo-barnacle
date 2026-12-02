# Neon Mesa Grand Prix - static HTML5 game served by unprivileged nginx
FROM nginxinc/nginx-unprivileged:1.27-alpine

ARG VERSION=0.1.0
LABEL org.opencontainers.image.title="neon-mesa-racer" \
      org.opencontainers.image.description="Neon Mesa Grand Prix - browser street racing game" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="MIT"

COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY game/ /usr/share/nginx/html/

# nginx-unprivileged runs as UID 101 and listens on 8080
USER 101
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
