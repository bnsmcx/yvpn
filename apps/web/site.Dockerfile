# Builds the static site App Platform serves: index.html and nothing else, so
# the proxy source, tests and design files under apps/web are never published.
# .do/app.yaml builds this from the repo root and publishes /site.
FROM alpine:3.20
COPY apps/web/index.html /site/index.html
