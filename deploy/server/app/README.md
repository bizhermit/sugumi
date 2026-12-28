# アプリサーバー

アプリを稼働させる。何台でも配置可能。

## 初回セットアップ方法

[DBサーバー](../db/README.md)を用意した後に実行する。

1. アプリのポート（3000）にロードバランサーからのみ到達可能にする。

   ロードバランサーが同じサーバーにあり、`APP_LISTEN_ADDRESS`を設定しない場合は不要。設定しない場合は、アプリが`127.0.0.1`で待ち受ける。

   Dockerが公開したポートへの通信は、`ufw`や`firewalld`の設定では遮断されない。クラウドのセキュリティグループ等で制限する。

2. サーバーに配置先のディレクトリ（例: `/opt/myapp-app`）を作成する。

3. 作成したディレクトリに以下のファイルを配置する。

   - [compose.yaml](compose.yaml)
   - [.env.example](.env.example)
   - [deploy](../deploy)
   - [switch-image](../switch-image)
   - [remove-image](../remove-image)

4. 同ディレクトリにDBのCA証明書（[証明書の作成方法](../db/README.md#証明書の作成方法)の`ca.crt`）を配置する。

   アプリはroot以外のユーザーで稼働するため、誰でも読み取り可能にする。CA証明書は秘密ではない。

   ```bash
   install -d certs
   install -m 644 ca.crt certs/db-ca.crt
   ```

5. 同ディレクトリに環境変数ファイル（`.env`）を`.env.example`から作成する。

   ```bash
   cp .env.example .env
   chmod 600 .env
   ```

6. 環境変数ファイルの値を適宜設定する。

   | キー                             |            必須             | 説明                                                                                                 |
   | -------------------------------- | :-------------------------: | ---------------------------------------------------------------------------------------------------- |
   | `IMAGE_PREFIX`                   |                             | レジストリを使用する場合に、レジストリを含むイメージ名。既定は`myapp`。                              |
   | `IMAGE_TAG`                      | ○（`deploy`実行で自動変更） | イメージのタグ                                                                                       |
   | `APP_LISTEN_ADDRESS`             |                             | このサーバーのアドレス。ロードバランサーから到達可能なものにする。既定は`127.0.0.1`。                |
   | `APP_KEEP_ALIVE_TIMEOUT_SECONDS` |                             | 待機中の接続をアプリが切断するまでの秒数。既定は65。`NGINX_KEEP_ALIVE_TIMEOUT_SECONDS`より長くする。 |
   | `DB_HOST`                        |              ○              | DBサーバーの名前またはIPアドレス。DBの証明書に含まれるものにする。                                   |
   | `DB_APP_PASSWORD`                |              ○              | DBサーバーの`DB_APP_PASSWORD`と同じ値                                                                |

7. [デプロイ方法](../README.md#デプロイ方法)の手順で起動する。

## 確認方法

サーバーの中からヘルスチェックに応答することを確認する。`APP_LISTEN_ADDRESS`を設定した場合は、そのアドレスにする。

```bash
curl http://127.0.0.1:3000/healthz
```

応答しない場合はログを確認する。DBに接続不可の場合は、アプリが起動に失敗して再起動を繰り返す。

```bash
docker compose logs app
```
