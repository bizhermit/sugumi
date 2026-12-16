# DBサーバー

PostgreSQLを動かす。すべてのアプリサーバーからTLSで接続する。

- DBのコンテナ（`db`）は、外へ通信できないネットワークだけに置く。アプリサーバーからの接続は`db-proxy`が受け、DBへそのまま流す。
- 外から接続できるDBユーザーは`app`だけ。マイグレーション（`migrator`）と管理作業（`admin`）は、このサーバーの中からだけ接続できる。

## 証明書の作成方法

DBサーバーを用意するときと、証明書の期限が切れる前に行う。サーバーではなく、管理者の端末で作成する。

```bash
umask 077
mkdir -p ~/myapp-db-ca && cd ~/myapp-db-ca
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj "/CN=myapp-db-ca" -keyout ca.key -out ca.crt
openssl req -newkey rsa:3072 -nodes -subj "/CN=db.example.internal" -keyout server.key -out server.csr
openssl x509 -req -days 825 -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -extfile <(printf "subjectAltName=DNS:db.example.internal") -out server.crt
```

- `db.example.internal`は、アプリサーバーの`DB_HOST`に設定する名前にする。IPアドレスで接続する場合は`subjectAltName=IP:10.0.1.21`のようにする。
- `server.crt`と`server.key`はDBサーバーに、`ca.crt`はすべてのアプリサーバーに配置する。
- `ca.key`はどのサーバーにも配置しない。漏れると、偽のDBサーバーを作成できる。

## 初回セットアップ方法

1. DBのポート（5432）に、アプリサーバーからだけ届くようにする

   Dockerが公開したポートへの通信は、`ufw`や`firewalld`の設定では止まらない。クラウドのセキュリティグループなどで絞る。

2. サーバーに配置先のディレクトリ（例：`/opt/myapp-db`）を作成する

3. 作成したディレクトリに以下のファイルを配置する

   - [compose.yaml](compose.yaml)
   - [.env.example](.env.example)
   - [deploy](../deploy)
   - [switch-image](../switch-image)
   - [remove-image](../remove-image)

4. 同ディレクトリに証明書を配置する

   鍵は、DBのコンテナのPostgreSQL（グループID 999）だけが読めるようにする。

   ```bash
   install -d certs
   install -m 644 server.crt certs/server.crt
   sudo install -o root -g 999 -m 640 server.key certs/server.key
   ```

5. 同ディレクトリに環境変数ファイル（`.env`）を`.env.example`から作成する

   ```bash
   cp .env.example .env
   chmod 600 .env
   ```

6. 環境変数ファイルの値を適宜設定する

   | キー                |             必須              | 説明                                                                                                  |
   | ------------------- | :---------------------------: | ----------------------------------------------------------------------------------------------------- |
   | `IMAGE_PREFIX`      |                               | レジストリを使用する場合に、レジストリを含めたイメージ名（既定は`myapp`）                             |
   | `IMAGE_TAG`         | ○（deploy実行で自動書き換え） | イメージのタグ                                                                                        |
   | `DB_LISTEN_ADDRESS` |               ○               | アプリサーバーから届く、このサーバーのアドレス。アプリサーバーと同じサーバーでも`127.0.0.1`にはしない |
   | `DB_ADMIN_PASSWORD` |               ○               | 管理者（`admin`）のパスワード。初回の起動時にだけ使用される                                           |
   | `DB_APP_PASSWORD`   |               ○               | アプリ（`app`）のパスワード。初回の起動時にだけ使用される。アプリサーバーにも同じ値を設定する         |

7. [デプロイ方法](../README.md#デプロイ方法)の手順で起動し、マイグレーションを実行する

## マイグレーションの実行方法

まだ適用していないマイグレーションを適用する。何度実行しても、適用済みのものは適用しない。

```bash
cd /opt/myapp-db
docker compose run --rm migrate
```

## DBへの接続方法

管理作業は、DBのコンテナの中から行う。

```bash
cd /opt/myapp-db
docker compose exec db psql -U admin -d app
```

## パスワードの変更方法

`.env`のパスワードは、データのボリュームが空のとき（初回の起動時）にだけ使用される。後から変更するときは、次のようにする。

1. DBのパスワードを変更する（新しいパスワードの入力を求められる）

   ```bash
   docker compose exec db psql -U admin -d app -c '\password app'
   ```

2. DBサーバーとすべてのアプリサーバーの`.env`の`DB_APP_PASSWORD`を書き換える

3. すべてのアプリサーバーでアプリを作り直す

   ```bash
   docker compose up -d --force-recreate
   ```
