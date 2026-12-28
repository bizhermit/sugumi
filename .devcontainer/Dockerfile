# 更新する場合はダイジェストを取得して置換する。
# > docker buildx imagetools inspect ubuntu:26.04
FROM ubuntu:26.04@sha256:f144425ff09be612d6d9ad965196e9cdc23dae1f42110a8a11a3e9a8198759f7

# --- OSの設定とパッケージ ---
ENV DEBIAN_FRONTEND=noninteractive \
    TZ=Asia/Tokyo \
    LANG=C.UTF-8

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    git \
    openssh-client \
    less \
    procps \
    xz-utils \
    libatomic1 \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

# --- Node.js ---
ARG NODE_VERSION=26.13.0
RUN case "$(dpkg --print-architecture)" in \
        amd64) target=linux-x64 ;; \
        arm64) target=linux-arm64 ;; \
        *) echo "未対応のアーキテクチャです: $(dpkg --print-architecture)" >&2; exit 1 ;; \
    esac \
    && cd /tmp \
    && file="node-v${NODE_VERSION}-${target}.tar.xz" \
    && curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${file}" -o "${file}" \
    && curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" -o SHASUMS256.txt \
    && grep " ${file}\$" SHASUMS256.txt | sha256sum --check \
    && tar -xJf "${file}" -C /usr/local --strip-components=1 --no-same-owner \
    && rm -f "${file}" SHASUMS256.txt /usr/local/CHANGELOG.md /usr/local/LICENSE /usr/local/README.md

# `npm install -g`の先を開発用ユーザーのホームにする。`/usr/local`はroot所有であるため。
ENV NPM_CONFIG_PREFIX=/home/dev/.local

# --- 開発用ユーザー ---
# `ubuntu`ユーザーは`sudo`グループに所属しているため、削除して最小限の権限で再作成する。
ARG UID=1000
ARG GID=1000
RUN userdel -r ubuntu \
    && if getent group ubuntu > /dev/null; then groupdel ubuntu; fi \
    && groupadd -g "${GID}" dev \
    && useradd -m -s /bin/bash -u "${UID}" -g "${GID}" dev

# --- 名前付きボリュームのマウント先 ---
# 初回マウントでマウント先がroot所有で作成されることを回避するため、`dev`所有で事前に作成する。
# `compose.yaml`で`dev`に名前付きボリュームを追加する場合はここにも追加する。
ARG VOLUME_DIRS="\
    /home/dev/.claude \
    /home/dev/.config/gh \
    /workspace/node_modules \
    /workspace/proto"
# 空白で区切って複数の引数として指定するため、`${VOLUME_DIRS}`は引用符で囲まない。
RUN mkdir -p ${VOLUME_DIRS} \
    # `mkdir -p`は途中のディレクトリ（`/home/dev/.config`等）をroot所有で作成するため、ホームは全体を`dev`所有に変更する。
    && chown -R "${UID}:${GID}" /home/dev ${VOLUME_DIRS}

# --- ログインシェルの`PATH` ---
# VSCodeのoxc拡張機能は、ログインシェルの環境変数を取り込んで言語サーバーを起動する。
# Ubuntu 26.04の`/etc/profile`は`PATH`を`export`しないため、そのままの場合はoxlint・oxfmtが`node`を検出不可。
RUN echo 'export PATH' > /etc/profile.d/export-path.sh

USER dev

# --- Claude Code ---
RUN curl -fsSL https://claude.ai/install.sh | bash
ENV PATH="/home/dev/.local/bin:${PATH}"

WORKDIR /workspace
