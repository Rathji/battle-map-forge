# Battle-Map-Forge server. Tables are kept in /data, so mount a volume there.
FROM node:22-alpine
WORKDIR /app
COPY index.html sw.js manifest.webmanifest ./
COPY css ./css
COPY js ./js
COPY icons ./icons
COPY server ./server
ENV BMF_HOST=0.0.0.0 BMF_DATA=/data
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8777
CMD ["node", "server/server.js"]
