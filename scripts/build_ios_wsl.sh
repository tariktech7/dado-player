#!/usr/bin/env bash
# Local iPhone package on Windows: run as the WSL user dado-build, who owns the
# Swift toolchain, Rust and the Apple SDK (docs/history/2026-11-14-local-ios-build-setup.md).
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
. "$HOME/.local/share/swiftly/env.sh"
. "$HOME/.cargo/env"
export CARGO_TARGET_DIR="$HOME/.cache/dadoplayer/target"
export CARGO_BUILD_JOBS=4
cd "$(dirname "$0")/.."
bash ios/build.sh --ipa
