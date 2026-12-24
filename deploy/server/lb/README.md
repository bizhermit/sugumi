# ロードバランサー

HTTPSを受信して、アプリサーバーへ振り分ける。

アプリはCookieに`Secure`を付与するため、HTTPSを受信するロードバランサーを経由しない場合はログイン不可。

## 初回セットアップ方法

[アプリサーバー](../app/README.md)を用意した後に実行する。

1. サーバーに配置先のディレクトリ（例: `/opt/myapp-lb`）を作成する。

2. 作成したディレクトリに以下のファイルを配置する。

   - [compose.yaml](compose.yaml)
   - [.env.example](.env.example)
   - [deploy](../deploy)
   - [switch-image](../switch-image)
   - [remove-image](../remove-image)

3. 同ディレクトリに振り分け先のアプリサーバーを`upstream/servers.conf`として作成する（例: [servers.conf.example](servers.conf.example)）。

   ```nginx
   server 10.0.1.11:3000 max_fails=3 fail_timeout=10s;
   server 10.0.1.12:3000 max_fails=3 fail_timeout=10s;
   ```

   - アドレスはアプリサーバーの`APP_LISTEN_ADDRESS`にする。
   - アプリが同じサーバーにあり、`127.0.0.1`で待ち受けている場合は`server 127.0.0.1:3000;`にする。

4. 同ディレクトリにHTTPSの証明書を配置する。

   証明書は`NGINX_SERVER_NAME`のホスト名を全て含むものにする。

   ```bash
   install -d -m 700 certs
   install -m 644 fullchain.pem certs/fullchain.pem
   install -m 600 privkey.pem certs/privkey.pem
   ```

5. 同ディレクトリに環境変数ファイル（`.env`）を`.env.example`から作成する。

   ```bash
   cp .env.example .env
   chmod 600 .env
   ```

6. 環境変数ファイルの値を適宜設定する。

   | キー                               |            必須             | 説明                                                                                |
   | ---------------------------------- | :-------------------------: | ----------------------------------------------------------------------------------- |
   | `IMAGE_PREFIX`                     |                             | レジストリを使用する場合に、レジストリを含むイメージ名。既定は`myapp`。             |
   | `IMAGE_TAG`                        | ○（`deploy`実行で自動変更） | イメージのタグ                                                                      |
   | `NGINX_SERVER_NAME`                |              ○              | 許可するホスト名。空白で区切って複数指定可能（例: `example.com www.example.com`）。 |
   | `NGINX_KEEP_ALIVE_TIMEOUT_SECONDS` |                             | 待機中のアプリとの接続をnginxが切断するまでの秒数。既定は60。                       |
   | `NGINX_MAX_BODY_BYTES`             |                             | リクエストボディの上限のバイト数。既定は1048576。決定方法は[制限](#制限)を参照。    |
   | `NGINX_PROXY_READ_TIMEOUT_SECONDS` |                             | アプリの応答をnginxが待機する秒数。既定は60。決定方法は[制限](#制限)を参照。        |

7. [デプロイ方法](../README.md#デプロイ方法)の手順で起動する。

   ポート80と443で待ち受ける。

## 確認方法

- ブラウザでHTTPSのURLの`/login`にアクセスした場合は、ログイン画面が表示される。
- HTTPのURLはHTTPSへ転送される。
- `NGINX_SERVER_NAME`以外のホスト名やIPアドレスのURLは、応答せずに接続が切断される。

## 振り分け先・証明書の変更方法

`upstream/servers.conf`または`certs/`のファイルを変更してから、設定を確認して再読み込みする。再読み込みした場合も、処理中のリクエストは中断されない。

```bash
cd /opt/myapp-lb
docker compose exec lb nginx -t
docker compose exec lb nginx -s reload
```

## 制限

[nginx.conf.template](../../lb/nginx.conf.template)で次の制限を適用している。

| 対象                         | 制限                               | 超過した場合 |
| ---------------------------- | ---------------------------------- | ------------ |
| リクエストボディ             | 1MBまで（既定）                    | 413          |
| アプリの応答の待機時間       | 60秒まで（既定）                   | 504          |
| 接続元ごとの同時接続数       | 20まで                             | 429          |
| 接続元ごとのリクエストの頻度 | 20回/秒（一時的に100回まで超過可） | 429          |
| 接続元ごとの`POST /login`    | 30回/分（一時的に30回まで超過可）  | 429          |

次の2つは環境変数で変更する。

- リクエストボディの上限（`NGINX_MAX_BODY_BYTES`）は、アプリのルートで`body.maxBytes`を既定（1MB）より大きくした場合にその最大の値以上にする。小さい場合はアプリが受信するはずのリクエストに413で応答する。
- アプリの応答の待機時間（`NGINX_PROXY_READ_TIMEOUT_SECONDS`）は、アプリがDBの応答を待機する時間（接続の待機5秒とクエリの上限30秒の合計）より長くする。短い場合はアプリが応答する前に504で応答する。

他の値を変更する場合は、テンプレートを変更してイメージを再ビルドする。NATの裏の利用者は同じ接続元としてカウントするため、利用者の数に応じて余裕を確保する。
