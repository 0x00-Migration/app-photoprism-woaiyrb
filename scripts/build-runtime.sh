#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME_DIR="${ROOT}/runtime"

rm -rf "${RUNTIME_DIR}"
mkdir -p "${RUNTIME_DIR}"

docker run --rm --platform linux/amd64 --pull=always \
  -v "${ROOT}/upstream:/go/src/github.com/photoprism/photoprism" \
  -v "${RUNTIME_DIR}:/out" \
  photoprism/develop:jammy \
  bash -lc '
    set -euo pipefail
    cd /go/src/github.com/photoprism/photoprism
    rm -rf /out/photoprism
    make all
    make install DESTDIR=/out/photoprism
    cp -a /out/photoprism/. /out/
    rm -rf /out/photoprism

    mkdir -p /out/bin /out/lib/perl
    ./scripts/dist/install-ffmpeg.sh /out/ffmpeg
    cp -a /out/ffmpeg/bin/. /out/bin/
    rm -rf /out/ffmpeg

    cp -a /usr/share/perl5/Image /out/lib/perl/
    cp /usr/bin/exiftool /out/bin/exiftool
    chmod 755 /out/bin/*
    echo "runtime ready: $(du -sh /out | cut -f1)"
  '

ls "${RUNTIME_DIR}/bin" | head
