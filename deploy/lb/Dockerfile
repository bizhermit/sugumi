# 更新する場合はダイジェストを取得して置換する。
# > docker buildx imagetools inspect nginx:<タグ>
FROM nginx:1.30.6-alpine@sha256:0e52bd054126cdc040b1276c0af347aeb02a41b9cfe305d6094767ac30e97949

RUN rm /etc/nginx/conf.d/default.conf
# イメージの起動スクリプトが、テンプレートの`${変数名}`を環境変数の値に置換して`/etc/nginx/nginx.conf`を生成する。
ENV NGINX_ENVSUBST_OUTPUT_DIR=/etc/nginx
COPY nginx.conf.template /etc/nginx/templates/nginx.conf.template
# テンプレートを置換する起動スクリプト（`20-envsubst-on-templates.sh`）より前に実行させる。
COPY --chmod=755 check-env.sh /docker-entrypoint.d/15-check-env.sh
