# DBサーバー

PostgreSQLを稼働させる。全てのアプリサーバーからTLSで接続する。

- DBのコンテナー（`db`）は外へ通信不可のネットワークのみに配置する。アプリサーバーからの接続は、`db-proxy`がDBへそのまま転送する。
- 外から接続可能なDBユーザーは`app`のみ。マイグレーション（`migrator`）と管理作業（`admin`）は、このサーバーの中からのみ接続する。

## 証明書の作成方法

DBサーバーを用意するときと証明書の有効期限の前に実行する。サーバーではなく管理者の端末で作成する。

```bash
umask 077
mkdir -p ~/myapp-db-ca && cd ~/myapp-db-ca
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj "/CN=myapp-db-ca" -keyout ca.key -out ca.crt
openssl req -newkey rsa:3072 -nodes -subj "/CN=db.example.internal" -keyout server.key -out server.csr
openssl x509 -req -days 825 -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -extfile <(printf "subjectAltName=DNS:db.example.internal") -out server.crt
```

- `db.example.internal`はアプリサーバーの`DB_HOST`に設定する名前にする。IPアドレスで接続する場合は、`subjectAltName=IP:10.0.1.21`のようにする。
- 漏洩した場合にDBサーバーを偽装可能なため、`ca.key`はどのサーバーにも配置しない。

## 初回セットアップ方法

1. DBのポート（5432）にアプリサーバーからのみ到達可能にする。

   Dockerが公開したポートへの通信は、`ufw`や`firewalld`の設定では遮断されない。クラウドのセキュリティグループ等で制限する。

2. サーバーに配置先のディレクトリ（例: `/opt/myapp-db`）を作成する。

3. 作成したディレクトリに以下のファイルを配置する。

   - [compose.yaml](compose.yaml)
   - [.env.example](.env.example)
   - [deploy](../deploy)
   - [switch-image](../switch-image)
   - [remove-image](../remove-image)

4. 同ディレクトリに証明書を配置する。

   鍵はDBのコンテナーのPostgreSQL（グループID 999）のみが読み取り可能にする。

   ```bash
   install -d certs
   install -m 644 server.crt certs/server.crt
   sudo install -o root -g 999 -m 640 server.key certs/server.key
   ```

5. 同ディレクトリに環境変数ファイル（`.env`）を`.env.example`から作成する。

   ```bash
   cp .env.example .env
   chmod 600 .env
   ```

6. 環境変数ファイルの値を適宜設定する。

   | キー                |            必須             | 説明                                                                                                                          |
   | ------------------- | :-------------------------: | ----------------------------------------------------------------------------------------------------------------------------- |
   | `IMAGE_PREFIX`      |                             | レジストリを使用する場合に、レジストリを含むイメージ名。既定は`myapp`。                                                       |
   | `IMAGE_TAG`         | ○（`deploy`実行で自動変更） | イメージのタグ                                                                                                                |
   | `DB_LISTEN_ADDRESS` |              ○              | このサーバーのアドレス。アプリサーバーから到達可能なものにする。アプリサーバーと同じサーバーの場合も、`127.0.0.1`にはしない。 |
   | `DB_ADMIN_PASSWORD` |              ○              | 管理者（`admin`）のパスワード。初回の起動時にのみ使用される。                                                                 |
   | `DB_APP_PASSWORD`   |              ○              | アプリ（`app`）のパスワード。初回の起動時にのみ使用される。アプリサーバーにも同じ値を設定する。                               |

7. [デプロイ方法](../README.md#デプロイ方法)の手順で起動して、マイグレーションを実行する。

## マイグレーションの実行方法

未適用のマイグレーションを適用する。何度実行しても適用済みのものは適用しない。

```bash
cd /opt/myapp-db
docker compose run --rm migrate
```

## DBへの接続方法

管理作業はDBのコンテナーの中から実行する。

```bash
cd /opt/myapp-db
docker compose exec db psql -U admin -d app
```

## パスワードの変更方法

`.env`のパスワードはデータのボリュームが空のとき（初回の起動時）にのみ使用される。後から変更する場合は次のようにする。

1. DBのパスワードを変更する。

   ```bash
   docker compose exec db psql -U admin -d app -c '\password app'
   ```

2. DBサーバーと全てのアプリサーバーの`.env`の`DB_APP_PASSWORD`を変更する。

3. 全てのアプリサーバーでアプリを再作成する。

   ```bash
   docker compose up -d --force-recreate
   ```
