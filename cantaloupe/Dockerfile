# Cantaloupe IIIF Image server, built from the official release zip.
# The Cantaloupe project publishes no Docker image: this one pins the
# release (checked against its SHA-256) and the Java runtime, so a rebuild
# gives the same server. To upgrade, change the ARGs below.

ARG JRE_IMAGE=eclipse-temurin:25.0.4.1_1-jre-noble

FROM ${JRE_IMAGE} AS download
ARG CANTALOUPE_VERSION=5.0.8
ARG CANTALOUPE_SHA256=092df7bd53c3dc56af4610ef9c2d258e836438f7a00718b1ac3705ab29252291
ADD --checksum=sha256:${CANTALOUPE_SHA256} \
    https://github.com/cantaloupe-project/cantaloupe/releases/download/v${CANTALOUPE_VERSION}/cantaloupe-${CANTALOUPE_VERSION}.zip \
    /tmp/cantaloupe.zip
RUN apt-get update \
 && apt-get install -y --no-install-recommends unzip \
 && unzip -j /tmp/cantaloupe.zip "cantaloupe-*/cantaloupe-*.jar" -d /tmp/out \
 && mkdir /opt/cantaloupe \
 && mv /tmp/out/cantaloupe-*.jar /opt/cantaloupe/cantaloupe.jar

FROM ${JRE_IMAGE}
# libturbojpeg: fast JPEG decoding and encoding (TurboJpegProcessor).
# curl: healthcheck.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libturbojpeg curl \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 8182 cantaloupe \
 && useradd --system --uid 8182 --gid cantaloupe --home-dir /opt/cantaloupe --shell /usr/sbin/nologin cantaloupe \
 && mkdir -p /var/cache/cantaloupe /etc/cantaloupe \
 && chown cantaloupe:cantaloupe /var/cache/cantaloupe
COPY --from=download /opt/cantaloupe/cantaloupe.jar /opt/cantaloupe/cantaloupe.jar
COPY cantaloupe.properties logback.xml delegates.rb /etc/cantaloupe/

USER cantaloupe
EXPOSE 8182
# JVM options, heap size first: override in the environment.
ENV JAVA_OPTS="-Xms128m -Xmx1g"
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8182/health >/dev/null || exit 1
CMD ["sh", "-c", "exec java $JAVA_OPTS -Dcantaloupe.config=/etc/cantaloupe/cantaloupe.properties -Dlogback.configurationFile=/etc/cantaloupe/logback.xml -cp /opt/cantaloupe/cantaloupe.jar edu.illinois.library.cantaloupe.StandaloneEntry"]
