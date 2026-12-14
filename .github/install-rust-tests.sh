#!/usr/bin/env bash
set -euo pipefail
cd "$RUNNER_TEMP"
curl -fsSL --retry 3 https://github.com/nextest-rs/nextest/releases/download/cargo-nextest-0.9.152/cargo-nextest-0.9.152-x86_64-unknown-linux-gnu.tar.gz -o nextest.tgz
echo 'd039b43c3e0958441b6ad0a39c8884d018b3d2e8fb9928f209074b1100b5e17a  nextest.tgz' | sha256sum -c -
mkdir -p "$HOME/.cargo/bin"
tar -xzf nextest.tgz -C "$HOME/.cargo/bin" cargo-nextest
curl -fsSL --retry 3 https://github.com/sourcefrog/cargo-mutants/releases/download/v27.1.0/cargo-mutants-x86_64-unknown-linux-gnu.tar.gz -o mutants.tgz
echo 'dfe6dc37d0342c891d2829b5a695aa57c2d0edecef7e7d0399a30cc6e206411e  mutants.tgz' | sha256sum -c -
tar -xzf mutants.tgz -C "$HOME/.cargo/bin" cargo-mutants
