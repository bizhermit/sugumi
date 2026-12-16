# サーバー

## 構成

| サーバー         |   数   | 起動するもの                | 手順                           | 配置先の例       |
| ---------------- | :----: | --------------------------- | ------------------------------ | ---------------- |
| DB               |   1    | `db`, `db-proxy`, `migrate` | [db/README.md](db/README.md)   | `/opt/myapp-db`  |
| アプリ           | 1 以上 | `app`                       | [app/README.md](app/README.md) | `/opt/myapp-app` |
| ロードバランサー |   1    | `lb`                        | [lb/README.md](lb/README.md)   | `/opt/myapp-lb`  |

- 3つを1台のサーバーにまとめてもよい。その場合も、配置先のディレクトリは分ける。
- アプリサーバーを複数にするときは、どのサーバーも同じ値の`.env`で用意する。

## 前提条件

- 各サーバーにDockerがインストール済みであること（`docker compose`が実行可能であること）
- 各サーバーに`scp`などでファイルを配置できること、またはサーバーからレジストリのイメージを取得できること

## イメージの作成方法

開発コンテナのターミナルで以下のコマンドを実行する。

```bash
npm run build:image
```

| 尋ねられる値 | 説明                                                                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| タグ         | 任意の値（例：`v1.2.0`）。gitのタグとして作成およびpushされる。未入力の場合はコミットハッシュがタグになる（gitのタグは作成されない）                                                                     |
| イメージ名   | レジストリに登録するときに、レジストリを含めた名前（例：`registry.example.com/myapp`）を入力する。未入力の場合はファイルに保存する                                                                       |
| CPU          | サーバーのCPU（`linux/amd64`または`linux/arm64`）。未入力の場合は開発コンテナと同じ。異なるCPUを指定するには、Dockerを動かすマシンに[QEMU](https://docs.docker.com/build/building/multi-platform/)が必要 |

- ファイルに保存した場合は、サーバーごとのイメージファイルが作成される。
  - `dist/server-images/myapp-db-<タグ>.tar.gz`
  - `dist/server-images/myapp-app-<タグ>.tar.gz`
  - `dist/server-images/myapp-lb-<タグ>.tar.gz`
- レジストリに登録する場合は、事前に`docker login`を実行する。各サーバーの`.env`の`IMAGE_PREFIX`には、入力したイメージ名を設定する。

## 初回セットアップ方法

次の順に、各サーバーの手順を行う。

1. [DBサーバー](db/README.md)
2. [アプリサーバー](app/README.md)（サーバーの数だけ繰り返す）
3. [ロードバランサー](lb/README.md)

## デプロイ方法

DBサーバー、アプリサーバー、ロードバランサーの順に、各サーバーで行う。

1. イメージを用意して、コンテナを起動する

   - イメージファイルを使用する場合：サーバーの配置先にイメージファイルを配置して、デプロイ用スクリプトを実行する

     ```bash
     scp dist/server-images/myapp-db-<タグ>.tar.gz <サーバー>:/opt/myapp-db/
     ```

     ```bash
     cd /opt/myapp-db
     ./deploy
     ```

   - レジストリを使用する場合：タグを指定してデプロイ用スクリプトを実行する

     ```bash
     cd /opt/myapp-db
     ./deploy <タグ>
     ```

   ※ 実行権限がない場合は、`chmod +x deploy`を実行する。

2. DBサーバーでは、続けてマイグレーションを実行する

   ```bash
   docker compose run --rm migrate
   ```

## 切り戻し方法

読み込み済みのタグに切り替える。

```bash
cd /opt/myapp-app
./switch-image
```

※ 実行権限がない場合は、`chmod +x switch-image`を実行する。

## イメージの削除方法

起動や切り戻しに使用しないタグのイメージを削除する。

```bash
cd /opt/myapp-app
./remove-image
```

※ 実行権限がない場合は、`chmod +x remove-image`を実行する。
