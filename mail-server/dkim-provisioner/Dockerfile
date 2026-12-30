FROM rspamd/rspamd:4.3.5

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /worker
COPY server.js /worker/server.js

RUN chown -R 11333:11333 /worker
USER 11333:11333

ENV PORT=3001
EXPOSE 3001
CMD ["node", "/worker/server.js"]
