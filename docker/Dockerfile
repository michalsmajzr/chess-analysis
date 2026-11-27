FROM ubuntu:24.04 AS download
ARG TARGETARCH

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

# Official Stockfish 18, generic x86-64 build (no AVX2 requirement).
RUN test "$TARGETARCH" = "amd64" \
    && curl -fL --retry 3 https://github.com/official-stockfish/Stockfish/releases/download/sf_18/stockfish-ubuntu-x86-64.tar -o /tmp/stockfish.tar \
    && echo "5c6f38b02a4da5f3ffe763f27da6c3e743eebefd92b50cb3661623b96696adff  /tmp/stockfish.tar" | sha256sum -c - \
    && mkdir /opt/stockfish \
    && tar -xf /tmp/stockfish.tar -C /opt/stockfish --strip-components=1

FROM ubuntu:24.04
RUN apt-get update \
    && apt-get install -y --no-install-recommends libstdc++6 socat \
    && rm -rf /var/lib/apt/lists/*
COPY --from=download /opt/stockfish /opt/stockfish
USER 1000:1000
EXPOSE 5000
ENTRYPOINT ["socat", "TCP-LISTEN:5000,reuseaddr,fork", "EXEC:/opt/stockfish/stockfish-ubuntu-x86-64"]
