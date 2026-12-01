# Image de la bibliothèque de Lili (modèle renfo-du-jour, variante SERVER).
# node:sqlite est intégré à Node : aucun module natif à compiler. Ni Chrome ni
# Poppler : ils ne servent qu'à `npm run carte`, lancé sur le Mac.
# Debian (slim) plutôt qu'Alpine : Claude Code s'installe par le dépôt apt signé
# d'Anthropic, comme dans l'image du hub.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p node_modules

FROM node:24-slim
# Claude Code (`claude -p`, pour Haiku sur l'abonnement), depuis le dépôt apt
# signé d'Anthropic, canal stable
# (https://code.claude.com/docs/en/setup#install-with-linux-package-managers).
# L'empreinte de la clé est vérifiée avant usage. Pas de mise à jour
# automatique : reconstruire l'image prend la dernière version.
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl gnupg; \
    install -d -m 0755 /etc/apt/keyrings; \
    curl -fsSL https://downloads.claude.ai/keys/claude-code.asc -o /etc/apt/keyrings/claude-code.asc; \
    gpg --show-keys --with-colons /etc/apt/keyrings/claude-code.asc \
      | grep -q '^fpr:::::::::31DDDE24DDFAB679F42D7BD2BAA929FF1A7ECACE:'; \
    echo "deb [signed-by=/etc/apt/keyrings/claude-code.asc] https://downloads.claude.ai/claude-code/apt/stable stable main" \
      > /etc/apt/sources.list.d/claude-code.list; \
    apt-get update; \
    apt-get install -y --no-install-recommends claude-code; \
    apt-get purge -y --auto-remove curl gnupg; \
    rm -rf /var/lib/apt/lists/*; \
    claude --version
WORKDIR /app
ENV NODE_ENV=production PORT=8787 HOST=0.0.0.0 DATA_DIR=/data
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY serveur ./serveur
COPY app ./app
# /data est monté depuis /root/library-data (uid 1000) ; le créer ici permet
# de lancer l'image seule en local.
RUN mkdir -p /data && chown node:node /data
EXPOSE 8787
USER node
# Pas de wget dans l'image slim : la sonde passe par le fetch de Node.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "serveur/index.mjs"]
