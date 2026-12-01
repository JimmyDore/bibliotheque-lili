# Image de la bibliothèque de Lili (modèle renfo-du-jour, variante SERVER).
# node:sqlite est intégré à Node : aucun module natif à compiler. Ni Chrome ni
# Poppler : ils ne servent qu'à `npm run carte`, lancé sur le Mac.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p node_modules

FROM node:24-alpine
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
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8787/health"]
CMD ["node", "--disable-warning=ExperimentalWarning", "serveur/index.mjs"]
