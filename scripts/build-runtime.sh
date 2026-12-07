#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME_DIR="${ROOT}/runtime"

rm -rf "${RUNTIME_DIR}"
mkdir -p "${RUNTIME_DIR}"

docker run --rm --platform linux/amd64 --pull=always \
  -v "${ROOT}:/go/src/github.com/photoprism" \
  -v "${RUNTIME_DIR}:/out" \
  photoprism/develop:jammy \
  bash -lc '
    set -euo pipefail
    cd /go/src/github.com/photoprism/upstream
    git config --global --add safe.directory /go/src/github.com/photoprism/upstream
    git describe --always
    rm -rf /out/photoprism
    make all
    make install DESTDIR=/out/photoprism
    cp -a /out/photoprism/. /out/
    rm -rf /out/photoprism

    mkdir -p /out/bin
    # Pin a published static archive; avoid the upstream latest-asset API lookup.
    curl -fL --retry 3 --connect-timeout 30 \
      https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-12-06-12-40/ffmpeg-n9.1-12-g79619c55e3-linux64-gpl-9.1.tar.xz \
      -o /tmp/photoprism-ffmpeg.tar.xz
    echo "4e6bd1dd17359d4be6e3cc862e7f8a46b767bb06c90b31e698d4d24de1e1c20b  /tmp/photoprism-ffmpeg.tar.xz" | sha256sum -c -
    mkdir -p /out/ffmpeg
    tar --strip-components=1 -xJf /tmp/photoprism-ffmpeg.tar.xz -C /out/ffmpeg
    cp -a /out/ffmpeg/bin/. /out/bin/
    mkdir -p /out/share/licenses/ffmpeg
    cp -a /out/ffmpeg/LICENSE* /out/share/licenses/ffmpeg/
    rm -rf /out/ffmpeg

    mkdir -p /out/share/perl5
    cp -a /usr/share/perl5/. /out/share/perl5/
    cp /usr/bin/exiftool /out/bin/exiftool
    chmod 755 /out/bin/*

    # Bundle the shared libraries PhotoPrism links against (libvips, glib, ...).
    collect_libs() {
      local target="$1"
      ldd "$target" 2>/dev/null | while read -r line; do
        case "$line" in
          *"=>"* ) ;;
          * ) continue ;;
        esac
        local lib
        lib="${line##*=> }"
        lib="${lib%% *}"
        [ -e "$lib" ] || continue
        local real
        real="$(readlink -f "$lib")"
        case "$real" in
          */libc.so.6|*/ld-linux*|*/libm.so.6|*/libpthread.so.0|*/libdl.so.2|*/librt.so.1|*/libresolv.so.2|*/libnss_*|*/libgcc_s.so.1|*/libstdc++.so.6|*/libgomp.so.1|*/libatomic.so.1) continue ;;
        esac
        if ! grep -qxF "$real" /tmp/pp-libs; then
          echo "$real" >> /tmp/pp-libs
          cp -a -P "$lib" /out/lib/ 2>/dev/null || true
          cp -a -P "$real" /out/lib/ 2>/dev/null || true
          collect_libs "$real"
        fi
      done
    }
    : > /tmp/pp-libs
    collect_libs /out/bin/photoprism
    echo "runtime ready: $(du -sh /out | cut -f1)"
  '

ls "${RUNTIME_DIR}/bin" | head
